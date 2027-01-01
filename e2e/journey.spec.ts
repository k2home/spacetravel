import { expect, test, type Browser, type Page } from "@playwright/test";
import postgres, { type Sql } from "postgres";
import { addresses, databases, databaseUrl } from "./environment.js";

/** If a page treats this as HTML, it leaves a mark in the window. */
const attack = "<img src=x onerror=window.hacked=1>";
type Sector = { x: number; y: number; z: number };
const password = "E2e-Password-Of-No-Value-1!";

test.describe.configure({ mode: "serial" });

let sql: Sql;
let admin: Page;
let player: Page;
const problems: string[] = [];

/** Collects what a player would never see: broken scripts and blocked content. */
async function open(browser: Browser): Promise<Page> {
  const page = await (
    await browser.newContext({ locale: "de-DE", reducedMotion: "reduce" })
  ).newPage();
  page.on("pageerror", (error) => problems.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if (/Content Security Policy|violates|Uncaught/.test(text)) problems.push(text);
  });
  page.on("response", (response) => {
    if (response.status() >= 500) problems.push(response.status() + " " + response.url());
  });
  return page;
}
const visit = (page: Page, path: string) => page.goto("/#" + path);
/** The server decides by its own clock, so time passes in its database. */
const letTimePass = (table: string, column: string) =>
  sql`UPDATE ${sql(table)} SET ${sql(column)} = ${sql(column)} - interval '30 minutes'`;
/** Every session may only ask so often. This robot is faster than any player, so it signs in again. */
async function newSession(page: Page, email: string): Promise<void> {
  const response = await page.request.post("/api/auth/login", { data: { email, password } });
  expect(response.status()).toBe(200);
  await page.reload();
}

test.beforeAll(async ({ browser }) => {
  sql = postgres(databaseUrl(databases.browser), { max: 1 });
  admin = await open(browser);
  player = await open(browser);
});
test.afterAll(async () => {
  await sql.end();
});
test.afterEach(async () => {
  expect(problems.splice(0)).toEqual([]);
  for (const page of [admin, player]) {
    expect(await page.evaluate(() => "hacked" in window)).toBe(false);
  }
});

test("the first visit creates the administrator", async () => {
  await admin.goto("/setup");
  await admin.getByLabel("E-Mail").fill("admin@example.invalid");
  await admin.getByLabel("Anzeigename").fill("Leitstelle");
  await admin.locator("input[name=password]").fill(password);
  await admin.getByRole("button").click();
  await expect
    .poll(async () => (await admin.request.get("/api/setup/status")).json())
    .toMatchObject({ setupRequired: false });
  await visit(admin, "/login");
  await admin.getByLabel("E-Mail-Adresse").fill("admin@example.invalid");
  await admin.getByLabel("Passwort").fill(password);
  await admin.getByRole("button", { name: "Anmelden" }).click();
  await expect(admin.getByRole("link", { name: "Leitstelle" })).toBeVisible();
});

test("an invited player joins", async () => {
  await visit(admin, "/admin?tab=invites");
  await admin.getByLabel("E-Mail-Adresse").fill("player@example.invalid");
  await admin.getByRole("button", { name: "Einladung versenden" }).click();
  await expect(admin.getByText("player@example.invalid")).toBeVisible();

  const response = await fetch(addresses.mail + "/?to=player@example.invalid");
  const [mail] = (await response.json()) as Array<{ actionUrl: string }>;
  await player.goto(mail!.actionUrl);
  await player.getByLabel("E-Mail-Adresse").fill("player@example.invalid");
  await player.getByLabel("Spielername").fill("Pilotin");
  await player.getByLabel("Passwort (12–128 Zeichen)").fill(password);
  await player.getByLabel("Passwort wiederholen").fill(password);
  await player.getByRole("button", { name: "Konto erstellen" }).click();
  await expect(player.getByRole("link", { name: "Pilotin" })).toBeVisible();
});

test("anyone registers without an invitation or a mail", async ({ browser }) => {
  const guest = await open(browser);
  await visit(guest, "/login");
  await guest.getByRole("link", { name: "Jetzt registrieren" }).click();
  await expect(guest.getByRole("heading", { name: "Registrierung" })).toBeVisible();
  await guest.getByLabel("E-Mail-Adresse").fill("guest@example.invalid");
  await guest.getByLabel("Spielername").fill("Gast");
  await guest.getByLabel("Passwort (12–128 Zeichen)").fill(password);
  await guest.getByLabel("Passwort wiederholen").fill(password + "x");
  await guest.getByRole("button", { name: "Konto erstellen" }).click();
  await expect(guest.getByRole("alert")).toContainText("stimmen nicht überein");
  await guest.getByLabel("Passwort wiederholen").fill(password);
  await guest.getByRole("button", { name: "Konto erstellen" }).click();
  await expect(guest.getByRole("link", { name: "Gast" })).toBeVisible();
  await guest.context().close();
});

test("an administrator changes the rules of the game", async () => {
  await visit(admin, "/admin?tab=settings");
  await expect(admin.locator(".setting-category")).toHaveCount(15);
  await admin.getByRole("button", { name: /^.*Schiffe Klassen, Preise/ }).click();
  const price = admin.locator('[id="ship-prices"]').getByRole("spinbutton", { name: /Aufklärer/ });
  await price.fill("0");
  await expect(admin.getByRole("alert")).toContainText("Erlaubt");
  await price.fill("2500");
  await admin.getByLabel("Begründung").fill("Probe");
  await admin.getByRole("button", { name: "Speichern" }).click();
  await expect(admin.getByText("Gespeichert.")).toBeVisible();
  await visit(player, "/ships");
  const prices = async () => {
    const response = await player.request.get("/api/shipyard");
    return JSON.stringify(await response.json());
  };
  expect(await prices()).toContain("2500");
  await admin.getByRole("button", { name: /^Auf Standard setzen/ }).click();
  await admin.getByLabel("Begründung").fill("Zurück");
  await admin.getByRole("button", { name: "Speichern" }).click();
  await expect.poll(prices).not.toContain("2500");
  await admin.getByRole("searchbox").fill("rezept metallplatte dauer");
  await expect(admin.locator(".setting-field").first()).toBeVisible();
});

test("a scan puts the discoverer on both maps", async () => {
  await visit(player, "/galaxy");
  // The first view of the map puts the ship into its home system.
  await expect(player.locator(".ship-locations")).toBeVisible();
  const [ship] = await sql<Array<{ location: { systemId: string; sector: Sector } }>>`
    SELECT location FROM ship_positions LIMIT 1`;
  const { systemId, sector } = ship!.location;
  // It opens at the ship, so its system lies in the middle of the map.
  const offCentre = () =>
    player.evaluate(() => {
      const middle = (selector: string) => {
        const box = document.querySelector(selector)!.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      };
      const map = middle(".galaxy-map");
      const own = middle(".own-location circle");
      return Math.hypot(map.x - own.x, map.y - own.y);
    });
  await expect(player.locator(".own-location")).toHaveCount(1);
  expect(await offCentre()).toBeLessThan(25);
  await player.getByRole("button", { name: "Ganzer Sektor" }).click();
  await player.getByRole("button", { name: "Mein Standort" }).click();
  await expect.poll(offCentre).toBeLessThan(25);
  const query = new URLSearchParams({
    x: String(sector.x),
    y: String(sector.y),
    z: String(sector.z),
    systemId,
  });
  await visit(player, "/system?" + query);
  const note = player.locator(".discovery-status").first();
  await expect(note).toContainText("Noch keine öffentliche Entdeckung");
  await player.getByRole("button", { name: "System scannen" }).click();
  await expect(note).toContainText("von Pilotin");
  await visit(player, "/galaxy?" + query);
  await expect(player.locator(".discovery-status").first()).toContainText("von Pilotin");
});

test("a player mines and sells", async () => {
  await visit(player, "/ships");
  await player.getByRole("tab", { name: "Abbau" }).click();
  const panel = player.locator(".mining-panel");
  await panel
    .getByRole("button", { name: /Bergbaulaser/ })
    .first()
    .click();
  await panel.getByRole("button", { name: "Abbauen", exact: true }).first().click();
  await expect(player.locator(".mining-operation")).toBeVisible();
  await letTimePass("mining_operations", "settled_at");
  await panel.getByRole("button", { name: "Abbau beenden" }).click();
  await expect(panel.getByText("Abbau beendet.")).toBeVisible();

  await visit(player, "/market");
  const goods = player.locator(".market-station li", {
    has: player.getByRole("button", { name: "Verkaufen" }),
  });
  await expect(goods.first()).toBeVisible();
  await goods.first().locator("input[type=number]").first().fill("5");
  await goods.first().getByRole("button", { name: "Verkaufen" }).click();
  await expect(player.locator(".form-success")).toBeVisible();
});

test("a player opens the trade book and looks for transports", async () => {
  await visit(player, "/market");
  await player.getByText("Handelsbuch").click();
  await expect(player.getByText(/Verkauft: \d+ ×/).first()).toBeVisible();
  await expect(player.getByRole("heading", { name: "Preise an besuchten" })).toBeVisible();
  await player.getByText("Preisverlauf").first().click();
  await visit(player, "/missions");
  await expect(player.getByText("Zurzeit sucht niemand einen Boten.")).toBeVisible();
  await player.getByText("Ware verschicken").click();
  await expect(player.getByText(/Besuche zuerst eine weitere Station|muss Ware an/)).toBeVisible();
});

test("the overview pays for the first steps and leads to the next one", async () => {
  await visit(player, "/");
  const claim = player.getByRole("button", { name: "Belohnung abholen" });
  // Scanned, mined and sold in the tests before.
  await expect(claim).toHaveCount(3);
  await claim.first().click();
  await expect(claim).toHaveCount(2);
  await player.getByRole("link", { name: /Los geht/ }).click();
  await expect(player.getByRole("tab", { name: "Ausrüstung" })).toHaveAttribute(
    "aria-selected",
    "true",
  );
});

test("a player paints the ship and saves its equipment", async () => {
  await newSession(player, "player@example.invalid");
  await visit(player, "/ships");
  await player.getByRole("tab", { name: "Status" }).click();
  await player.getByText("Lackierung", { exact: true }).click();
  await player.getByRole("radio", { name: "Karmesin" }).check();
  await player.getByLabel("Muster").selectOption("bands");
  await player.getByRole("button", { name: "Lackierung übernehmen" }).click();
  await expect(player.getByRole("button", { name: "Lackierung übernehmen" })).toBeDisabled();
  await player.getByRole("tab", { name: "Ausrüstung" }).click();
  await player.getByLabel("Name des Sets").fill("Abbau " + attack);
  await player.getByRole("button", { name: "Ausrüstung speichern" }).click();
  const sets = player.locator(".ship-loadouts li");
  await expect(sets).toHaveCount(1);
  await sets.getByRole("button", { name: "Einbauen" }).click();
  await player.reload();
  await player.getByRole("tab", { name: "Ausrüstung" }).click();
  await expect(player.locator(".ship-pattern rect").first()).toBeAttached();
  await sets.getByRole("button", { name: /^Löschen/ }).click();
  await expect(sets).toHaveCount(0);
});

test("a player travels and keeps the flight after a reload", async () => {
  await visit(player, "/galaxy");
  const target = player.locator(".system-marker circle[role=button]").nth(5);
  await target.focus();
  await player.keyboard.press("Enter");
  await player.locator(".travel-panel input[type=radio]").nth(1).check();
  await player.getByRole("button", { name: "Reise starten" }).click();
  await expect(player.getByRole("progressbar", { name: "Reisefortschritt" })).toBeVisible();
  await player.reload();
  await expect(player.getByRole("progressbar", { name: "Reisefortschritt" })).toBeVisible();
  const [trips] = await sql`SELECT count(*)::int AS running FROM ship_trips
    WHERE status = 'running'`;
  expect(trips!.running).toBe(1);
});

test("a player decides on the way, names a system and remembers it", async () => {
  // The ship is still on its way, so a story can happen right now.
  await sql`INSERT INTO trip_events (id, trip_id, kind, status, happens_at)
    SELECT gen_random_uuid(), id, 'distress', 'planned', now() FROM ship_trips
    WHERE status = 'running'`;
  await visit(player, "/galaxy");
  await player.reload();
  await expect(player.getByText("Notruf eines Frachters", { exact: false }).first()).toBeVisible();
  await player.getByRole("button", { name: "Der Patrouille melden" }).click();
  await expect(player.getByText("Die Patrouille dankt für die Meldung.")).toBeVisible();

  const { sector } = (await (
    await player.request.get("/api/world/sectors/preview?x=1&y=0&z=0")
  ).json()) as { sector: { systems: Array<{ id: string; name: string; inhabited: boolean }> } };
  const wild = sector.systems.find((system) => !system.inhabited) ?? sector.systems[0]!;
  const address = "/system?x=1&y=0&z=0&systemId=" + wild.id;
  await sql`INSERT INTO system_names (system_id, location, founder_id, founded_at)
    SELECT ${wild.id}, jsonb_build_object('systemId', ${wild.id}::text, 'name', ${wild.name}::text,
      'sector', '{"x":1,"y":0,"z":0}'::jsonb), id::text, now()
    FROM accounts WHERE email = 'player@example.invalid'`;
  await visit(player, address);
  await player.getByRole("button", { name: "System merken" }).click();
  await player.getByLabel("Notiz").fill("Hier gibt es " + attack);
  await player.getByRole("button", { name: "Speichern" }).click();
  await expect(player.getByText("Auf deiner Merkliste")).toBeVisible();
  let name = wild.name;
  if (!wild.inhabited) {
    const choice = player.locator(".name-choices .primary-button").first();
    name = (await choice.textContent())!;
    await choice.click();
    await expect(player.getByRole("heading", { level: 1, name })).toBeVisible();
  }
  await visit(player, "/logbook");
  await expect(player.locator(".bookmark-list").getByRole("link", { name })).toBeVisible();
});

test("a player fights, watches it again and prepares the next mission", async () => {
  await newSession(player, "player@example.invalid");
  const enemy = {
    kind: "pirates",
    type: "swarm",
    name: "Jägerschwarm",
    hull: 40,
    maxHull: 40,
    attack: 4,
    weaponsDisabled: false,
    driveDisabled: false,
  };
  const state = { enemy, shield: null, rounds: [], loot: [], recoveryCredits: 0 };
  // Pirates may have planned an attack of their own.
  await sql`DELETE FROM ship_encounters WHERE status = 'pending'`;
  await sql`INSERT INTO ship_encounters (id, trip_id, player_id, ship_id, danger, state, starts_at)
    SELECT gen_random_uuid(), id, player_id, ship_id, 'dangerous',
      ${JSON.stringify(state)}::text::jsonb, now() FROM ship_trips WHERE status = 'running'`;
  await visit(player, "/galaxy");
  await player.reload();
  const attacks = player.getByRole("region", { name: "Angriffe" });
  await attacks.getByRole("button", { name: /^Salve/ }).click();
  await expect(attacks.getByText("Runde 1 / 1")).toBeVisible();
  await attacks.getByRole("button", { name: "Automatisch kämpfen" }).click();
  await expect(attacks.getByText("Gewonnen").first()).toBeVisible();
  await attacks.getByText("Kampf ansehen").first().click();
  await expect(attacks.getByRole("img", { name: "Kampfverlauf" })).toBeVisible();

  // Nothing else may stop the ship before it arrives.
  await sql`DELETE FROM trip_events WHERE status = 'planned'`;
  await sql`UPDATE ship_trips SET started_at = started_at - interval '9 days',
    arrives_at = arrives_at - interval '9 days' WHERE status = 'running'`;
  await visit(player, "/missions");
  await player.reload();
  await player.getByText("Angebote (").click();
  const hunt = player.locator("li", { hasText: "Siegchance" }).first();
  await expect(hunt.getByText("je Stunde")).toBeVisible();
  await hunt.getByRole("button", { name: "Annehmen und Reise planen" }).click();
  await expect(player).toHaveURL(/galaxy/);
  await expect(player.locator(".fight-forecast").getByText("Siegchance")).toBeVisible();
});

test("a player follows the way to the first base and sees it on the planet", async () => {
  await newSession(player, "player@example.invalid");
  await visit(player, "/stations");
  await expect(player.getByRole("heading", { name: "Dein Weg zur ersten Basis" })).toBeVisible();
  const { sector } = (await (
    await player.request.get("/api/world/sectors/preview?x=0&y=0&z=0")
  ).json()) as {
    sector: {
      systems: Array<{
        id: string;
        name: string;
        inhabited: boolean;
        planets: Array<{ id: string; type: string; orbitalIndex: number }>;
      }>;
    };
  };
  const system = sector.systems.find(
    (entry) => entry.inhabited && entry.planets.some((planet) => planet.type === "rocky"),
  )!;
  const planet = system.planets.find((entry) => entry.type === "rocky")!;
  const place = `x=0&y=0&z=0&systemId=${system.id}&planetId=${planet.id}`;
  const { surface } = (await (
    await player.request.get("/api/world/planets/surface?" + place)
  ).json()) as { surface: { landingZones: Array<{ id: string }> } };
  await sql`INSERT INTO planet_claims (planet_id, owner_type, owner_id, system_id, location,
      planet_type, orbital_index, status, attempt_id, pilot_id, ship_id, fee_minor_units,
      started_at, completes_at)
    SELECT ${planet.id}, 'player', account.id::text, ${system.id}, jsonb_build_object(
        'systemId', ${system.id}::text, 'name', ${system.name}::text, 'x', 0, 'y', 0, 'z', 0,
        'sector', '{"x":0,"y":0,"z":0}'::jsonb), 'rocky', ${planet.orbitalIndex}, 'owned',
      gen_random_uuid(), account.id::text, 'none', 1, now() - interval '1 second', now()
    FROM accounts account WHERE email = 'player@example.invalid'`;
  const builds = [
    { site: surface.landingZones[0]!.id, kind: "surface", name: "Kraterhafen" },
    { site: "orbit-1", kind: "orbital", name: "Hochwacht" },
  ];
  for (const { site, kind, name } of builds) {
    const [base] = await sql<Array<{ id: string }>>`
      INSERT INTO bases (id, planet_id, site, site_kind, name, settled_at, created_at)
      VALUES (gen_random_uuid(), ${planet.id}, ${site}, ${kind}, ${name}, now(), now())
      RETURNING id`;
    await sql`INSERT INTO inventory_containers
      (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
      VALUES (gen_random_uuid(), 'base', ${base!.id}, 0, 0)`;
    const modules = ["core", "storage", "extractor", "factory", "defense", "trade"];
    for (const [index, module] of modules.entries()) {
      const open = index === modules.length - 1;
      await sql`INSERT INTO base_modules (id, base_id, kind, started_at, finishes_at, completed)
        VALUES (gen_random_uuid(), ${base!.id}::uuid, ${module},
          now() + ${index} * interval '1 second',
          now() + ${open ? 3_600 : index} * interval '1 second', ${!open})`;
    }
  }
  await visit(player, "/planet?" + place);
  await expect(player.locator(".surface-map-wrap .base-picture")).toHaveCount(2);
  await expect(player.locator(".surface-bases")).toContainText("Kraterhafen");
  await expect(player.locator(".surface-bases")).toContainText("Handelsmodul (Im Bau)");
  await player.getByRole("link", { name: "Basis verwalten" }).first().click();
  await expect(player.getByRole("heading", { name: "Kraterhafen" })).toBeVisible();
  // The first extractor works, so the introduction to bases is over.
  await expect(player.getByText("Dein Weg zur ersten Basis")).toBeHidden();
});

test("messages arrive at once and stay text", async () => {
  await visit(admin, "/social");
  await visit(player, "/social");
  await admin.getByLabel("Nachricht", { exact: true }).fill(attack);
  await admin.getByRole("button", { name: "Senden" }).click();
  await expect(player.getByText(attack)).toBeVisible();
  await expect(player.locator("img")).toHaveCount(0);
});

test("names and texts of players stay text everywhere", async () => {
  const name = "<b onclick=alert(1)>Crew</b>";
  await visit(player, "/crew");
  await player.getByRole("textbox", { name: "Name der Crew" }).fill(name);
  await player.getByRole("button", { name: "Gründen" }).click();
  await expect(player.getByRole("heading", { name })).toBeVisible();

  await visit(player, "/social");
  await player.getByLabel("Genauer Spielername").fill("Leitstelle");
  await player.getByRole("button", { name: "Suchen" }).click();
  await player.getByText("Spieler melden: Leitstelle").click();
  await player.getByLabel("Was ist passiert?").fill(attack);
  await player.getByRole("button", { name: "Meldung senden" }).click();
  await expect(player.getByText("Danke, die Moderation")).toBeVisible();

  await visit(admin, "/admin?tab=reports");
  await expect(admin.getByText(attack)).toBeVisible();
  await visit(admin, "/admin?tab=players");
  const entry = admin.locator("li", { hasText: "Pilotin" });
  await entry.getByRole("button", { name: "Ansehen" }).click();
  await expect(admin.getByText(name)).toBeVisible();
  await expect(admin.locator("main img, main b")).toHaveCount(0);
});

test("a friend of a faction gets a title, and players compare their deeds", async () => {
  await newSession(player, "player@example.invalid");
  await sql`INSERT INTO player_reputations (player_id, faction_id, points)
    SELECT account.id::text, faction.id, 600 FROM accounts account
    CROSS JOIN (VALUES ('trade-league'), ('science-union'), ('miners-guild'),
      ('frontier-alliance')) faction(id) WHERE account.email = 'player@example.invalid'
    ON CONFLICT (player_id, faction_id) DO UPDATE SET points = 600`;
  await visit(player, "/factions");
  await expect(player.getByText("Modul „Ligafrachtraum“")).toBeVisible();
  await visit(player, "/social");
  await player.getByLabel("Titel").selectOption({ label: "Herz der Bergbaugilde" });
  await expect(player.getByText("Profil gespeichert.")).toBeVisible();
  await player.getByRole("link", { name: "Alle Mitspieler ansehen" }).click();
  const own = player.locator(".player-list li", { hasText: "Das bist du" });
  await expect(own).toContainText("Herz der Bergbaugilde");
  await player.getByRole("button", { name: "Meine Erfolge" }).click();
  await expect(player.getByRole("heading", { name: "Kartograf der Sterne" })).toBeVisible();
  await player.getByRole("button", { name: "Bestenlisten" }).click();
  await expect(player.locator(".leaderboard li.own").first()).toBeVisible();

  await visit(player, "/events");
  await expect(player.getByRole("heading", { name: "Galaxienachrichten" })).toBeVisible();
  await expect(player.locator(".news-panel li").first()).toBeVisible();

  await visit(player, "/ships");
  await player.getByText("Lackierung", { exact: true }).click();
  await player.getByLabel("Gildenkupfer").check({ force: true });
  await player.getByLabel("Muster").selectOption("hazard");
  await player.getByRole("button", { name: "Lackierung übernehmen" }).click();
  await expect(player.getByLabel("Gildenkupfer")).toBeChecked();
  await visit(player, "/ships?tab=equipment");
  await player.reload();
  await expect(player.getByRole("button", { name: /Gildenreaktor/ })).toBeVisible();

  await visit(player, "/social");
  await player.getByLabel("Nicht in Spielerliste").click();
  await expect(player.getByText("Profil gespeichert.")).toBeVisible();
  await visit(player, "/players?view=boards");
  await expect(player.getByText("Du bist in deinem Profil abgemeldet")).toBeVisible();
});

test("a player sends feedback and reads the answer", async () => {
  await visit(player, "/galaxy");
  await player.getByRole("button", { name: "Rückmeldung", exact: true }).click();
  const form = player.getByRole("dialog");
  await form.getByLabel("Worum geht es?").selectOption({ label: "Fehler im Spiel" });
  await form.getByLabel("Was möchtest du uns sagen?").fill(attack);
  await form.getByRole("button", { name: "Absenden" }).click();
  await expect(form.getByText("Danke! Deine Rückmeldung ist angekommen.")).toBeVisible();
  await expect(form.getByText("Noch nicht beantwortet")).toBeVisible();
  await player.keyboard.press("Escape");
  await expect(form).toBeHidden();

  await visit(admin, "/admin?tab=feedback");
  const entry = admin.locator("li", { hasText: attack });
  await expect(entry).toContainText("Seite /galaxy");
  await entry.getByText("Antworten und abschließen").click();
  await entry.getByLabel("Antwort an den Spieler").fill("Ist behoben.");
  await entry.getByRole("button", { name: "Antwort senden" }).click();
  await expect(admin.getByText("Keine offenen Rückmeldungen.")).toBeVisible();

  await player.getByRole("button", { name: "Rückmeldung", exact: true }).click();
  await expect(form.getByText("Ist behoben.")).toBeVisible();
  await form.getByRole("button", { name: "Schließen" }).click();
});

test("an administrator sees whether the game is in balance", async () => {
  await visit(admin, "/admin?tab=balance");
  const chart = admin.locator(".balance-chart svg");
  await chart.focus();
  await admin.keyboard.press("ArrowLeft");
  await expect(chart).toHaveAccessibleName(/Geldmenge je Tag/);
  await expect(admin.getByRole("row", { name: /Startguthaben und Einführung/ })).toBeVisible();
  await admin.getByRole("button", { name: "90 Tage" }).click();
  await expect(admin.getByRole("row", { name: /^Eisenerz/ })).toBeVisible();
  await admin.getByRole("link", { name: "Spielwerte dazu" }).last().click();
  await expect(admin.getByRole("button", { name: "Alle Kategorien" })).toBeVisible();
});

test("players have no access to the administration", async () => {
  await expect(player.getByRole("link", { name: "Verwaltung" })).toHaveCount(0);
  await visit(player, "/admin?tab=economy");
  await expect(player).toHaveURL(/#\/$/);
  expect((await player.request.get("/api/admin/economy")).status()).toBe(403);
});

test("the system view moves and planets have pictures", async () => {
  await newSession(player, "player@example.invalid");
  const { sector } = (await (
    await player.request.get("/api/world/sectors/preview?x=0&y=0&z=0")
  ).json()) as { sector: { systems: Array<{ id: string; inhabited: boolean }> } };
  const system = sector.systems.find((entry) => entry.inhabited)!;
  await visit(player, "/system?x=0&y=0&z=0&systemId=" + system.id);
  const planet = player.getByRole("button", { name: "Orbit 1", exact: true });
  const place = () => planet.getAttribute("cx");
  await expect(player.locator(".system-orbit-body image").first()).toBeVisible();
  // The device of this player asks for little motion.
  const motion = player.getByLabel("Bewegung");
  await expect(motion).not.toBeChecked();
  const start = await place();
  await player.waitForTimeout(150);
  expect(await place()).toBe(start);
  await motion.check();
  await expect.poll(place).not.toBe(start);
  await motion.uncheck();
  await planet.click();
  await player.getByRole("link", { name: "Oberfläche ansehen" }).click();
  await expect(player.locator("canvas.planet-globe")).toBeVisible();
  await expect
    .poll(() =>
      player
        .locator("canvas.planet-surface-map")
        .evaluate((canvas: HTMLCanvasElement) =>
          canvas.getContext("2d")!.getImageData(0, 0, 1, 1).data.at(3),
        ),
    )
    .toBe(255);
});

test("a player chooses what reaches them outside of the game", async () => {
  await sql`UPDATE accounts SET email_verified_at = NULL WHERE email = 'player@example.invalid'`;
  await visit(player, "/settings");
  const mailBox = player.getByLabel("Gefahr: E-Mail");
  await expect(mailBox).toBeDisabled();
  await player.getByRole("button", { name: "Code per E-Mail schicken" }).click();
  await expect(player.getByLabel("Code aus der E-Mail")).toBeVisible();
  const mails = (await (
    await player.request.get(addresses.mail + "/?to=player@example.invalid")
  ).json()) as Array<{ subject?: string }>;
  const code = /\d{6}/.exec(mails.at(-1)!.subject!)![0];
  await player.getByLabel("Code aus der E-Mail").fill(code);
  await player.getByRole("button", { name: "Adresse bestätigen" }).click();
  await mailBox.click();
  await expect(mailBox).toBeChecked();
  await player.reload();
  await expect(mailBox).toBeChecked();
  // The addresses of the tests have no HTTPS, so browsers cannot be woken.
  await expect(player.getByText("brauchen eine Adresse mit HTTPS")).toBeVisible();
});

test("the game can be installed and its background part shows messages", async () => {
  const manifest = await player.request.get("/manifest.webmanifest");
  expect(manifest.headers()["content-type"]).toContain("application/manifest+json");
  for (const { src } of ((await manifest.json()) as { icons: Array<{ src: string }> }).icons) {
    expect((await player.request.get(src)).status(), src).toBe(200);
  }
  expect((await player.request.get("/sw.js")).headers()["cache-control"]).toBe("no-cache");
  const scope = () =>
    player.evaluate(async () => (await navigator.serviceWorker.ready).active?.scriptURL);
  expect(await scope()).toContain("/sw.js");
  // Stands in for the push service of the browser, which needs HTTPS.
  const messages = () =>
    player
      .context()
      .serviceWorkers()[0]!
      .evaluate(async () => {
        const shown: string[] = [];
        const worker = self as unknown as {
          registration: { showNotification(title: string): Promise<void> };
          showNews(): Promise<void>;
        };
        worker.registration.showNotification = async (title) => void shown.push(title);
        await worker.showNews();
        return shown;
      });
  expect(await messages()).toEqual([]);
  await player.goto("about:blank");
  expect(await messages()).toEqual(["Neues bei SpaceTravel"]);
  await visit(player, "/settings");
});

test("every page fits on a phone", async () => {
  await newSession(player, "player@example.invalid");
  await player.setViewportSize({ width: 390, height: 844 });
  const pages = "/ /galaxy /ships /inventory /market /missions /social /players /crew /crew/plan";
  const more = "/crew/ships /crew/development /stations /factions /logbook /events /account";
  for (const path of (pages + " " + more + " /settings /tutorial /codex /tasks").split(" ")) {
    await visit(player, path);
    await expect(player.locator("main h1").first(), path).toBeVisible();
    // Lists fill up after the heading is there.
    await player.waitForTimeout(250);
    const tooWide = await player.evaluate(() =>
      document.documentElement.scrollWidth <= innerWidth
        ? []
        : [...document.querySelectorAll("main *")]
            .filter((element) => element.getBoundingClientRect().right > innerWidth)
            .map((element) => element.outerHTML.slice(0, 120)),
    );
    expect(tooWide, path).toEqual([]);
  }
  await player.getByRole("button", { name: "Mehr" }).click();
  await player.getByRole("link", { name: "Fraktionen" }).click();
  await expect(player).toHaveURL(/#\/factions$/);
  await expect(player.getByRole("link", { name: "Fraktionen" })).toBeHidden();
  await player.setViewportSize({ width: 1280, height: 900 });
});

test("sound starts with the first input and follows the settings", async ({ browser }) => {
  // Every session may only ask so often, and the player has been busy.
  const context = await browser.newContext({ storageState: await admin.context().storageState() });
  await context.addInitScript(() => {
    const created: AudioContext[] = [];
    const Original = window.AudioContext;
    window.AudioContext = class extends Original {
      constructor() {
        super();
        created.push(this);
      }
    };
    Object.assign(window, { audioStates: () => created.map((entry) => entry.state) });
  });
  const page = await context.newPage();
  const states = () =>
    page.evaluate(() => (window as unknown as { audioStates: () => string[] }).audioStates());
  await visit(page, "/settings");
  await expect(page.getByLabel(/^Musik/)).toBeVisible();
  expect(await states()).toEqual([]);
  await page.getByRole("button", { name: "Soundeffekt anhören" }).click();
  await expect.poll(states).toEqual(["running"]);
  await page.getByLabel("Ton aktivieren").uncheck();
  await expect.poll(states).toEqual(["suspended"]);
  await page.reload();
  await expect(page.getByLabel("Ton aktivieren")).not.toBeChecked();
  await context.close();
});

test("signing out ends the session", async () => {
  await visit(player, "/account");
  await player.getByRole("button", { name: "Abmelden" }).click();
  await expect(player.getByRole("button", { name: "Anmelden" })).toBeVisible();
  expect((await player.request.get("/api/account/me")).status()).toBe(401);
});

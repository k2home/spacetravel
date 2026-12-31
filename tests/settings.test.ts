import { randomUUID } from "node:crypto";
import { readdirSync } from "node:fs";
import { join } from "node:path";
import postgres, { type Sql } from "postgres";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import {
  changesOf,
  isDraft,
  parseDraft,
  shown,
  tilesOf,
  type Setting as SettingView,
} from "../src/client/views/admin/settingsModel.js";
import { combatConfig } from "../src/server/combat/rules.js";
import { blueprintRecipes } from "../src/server/crafting/blueprints.js";
import { craftingConfig, recipes } from "../src/server/crafting/recipes.js";
import { technologies } from "../src/server/crews/technology.js";
import { goods } from "../src/server/economy/simulation.js";
import { JobRunner, Scheduler } from "../src/server/jobs.js";
import { tradeConfig } from "../src/server/market/trade.js";
import { ServerMonitor } from "../src/server/monitor.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { travelConfig } from "../src/server/navigation/space.js";
import { personalTechnologies } from "../src/server/research/network.js";
import { ascending, categories, hidden } from "../src/server/settings/catalog.js";
import {
  applySettings,
  contradictions,
  isAllowed,
  settingOf,
  settings,
} from "../src/server/settings/registry.js";
import { SettingsService } from "../src/server/settings/service.js";
import { terms } from "../src/server/settings/terms.js";
import { buildShip, fitModule, shipModules } from "../src/server/ships/service.js";

/** Numbers that administrators cannot change, each with its reason. */
const fixed: Readonly<Record<string, string>> = {
  "travelConfig.unitsPerLightUnit": "the galaxy exists already",
  "travelConfig.sectorEdgeUnits": "the galaxy exists already",
  "travelConfig.homeSector.x": "the galaxy exists already",
  "travelConfig.homeSector.y": "the galaxy exists already",
  "travelConfig.homeSector.z": "the galaxy exists already",
  "travelConfig.speedFactors.0": "everything else is relative to the normal speed",
  "travelConfig.maxSpeedFactor": "follows from the fastest level",
  "reputationConfig.territoriesPerSector": "the territories exist already",
  "reputationConfig.levels.4.from": "the last level has no lower end",
  "economyConfig.tickMs": "the simulation stores its time in hours",
  "politicsConfig.tickMs": "the simulation stores its time in hours",
  "tradeConfig.currency.fractionDigits": "all stored amounts depend on it",
  "tradeConfig.treasuryBalance": "the treasury was filled at the start of the game",
  "tradeConfig.stationPrices": "follows from the goods",
  "storageConfig.cargoUnitWeightGrams": "all stored capacities depend on it",
  "storageConfig.cargoUnitVolumeCm3": "all stored capacities depend on it",
  liveConfig: "limits of the connection, not of the game",
  "personalTechnologies.materials.cost": "follows from the crews",
  "personalTechnologies.construction.cost": "follows from the crews",
  "personalTechnologies.geology.cost": "follows from the crews",
  "personalTechnologies.mining.cost": "follows from the crews",
  blueprintRecipes: "follow from the common recipes",
};
const tables =
  /(Config|Costs|Prices|Kinds|Effects|Qualities|Recipes|Technologies|Resources|Modules|Limits)$|^(recipes|goods|technologies)$/;

describe("catalog of settings", () => {
  afterEach(() => applySettings(new Map()));

  it("contains every number that shapes the game", async () => {
    const offered = new Set(
      settings.map((setting) => setting.target).filter((target) => target !== undefined),
    );
    const properties = new Map([...offered].map((target) => [target, new Set<string>()]));
    for (const { target, property } of settings) properties.get(target)!.add(property);
    const hiddenNames = hidden.map((key) => key.split("/").slice(1).join("."));
    const missing: string[] = [];
    let tablesSeen = 0;
    const visit = (value: object, path: string) => {
      if (fixed[path]) return;
      for (const [name, entry] of Object.entries(value) as Array<[string, unknown]>) {
        const known = value as Record<string, unknown>;
        const label =
          Array.isArray(value) && typeof known[name] === "object" ? idOf(entry, name) : name;
        const here = `${path}.${label}`;
        if (typeof entry === "object" && entry !== null) visit(entry, here);
        else if (typeof entry === "number" || (typeof entry === "string" && /^\d+$/.test(entry))) {
          if (properties.get(known)?.has(name) || fixed[here]) continue;
          if (hiddenNames.includes(here.split(".").slice(1).join("."))) continue;
          // Better modules follow from the standard ones.
          if (/^shipModules\..+\.(fine|superior)\./.test(here)) continue;
          missing.push(here);
        }
      }
    };
    const idOf = (entry: unknown, fallback: string) => (entry as { id?: string }).id ?? fallback;
    for (const file of readdirSync("src/server", { recursive: true, encoding: "utf8" })) {
      if (!file.endsWith(".ts") || /main|bootstrap|persistence|settings/.test(file)) continue;
      const exports = (await import(join(process.cwd(), "src/server", file))) as Record<
        string,
        unknown
      >;
      for (const [name, value] of Object.entries(exports)) {
        if (!tables.test(name) || typeof value !== "object" || value === null) continue;
        tablesSeen += 1;
        visit(value, name);
      }
    }
    expect(tablesSeen).toBeGreaterThan(50);
    expect([...new Set(missing)]).toEqual([]);
  });

  it("describes every setting completely and accepts its default", () => {
    expect(settings.length).toBeGreaterThan(800);
    expect(new Set(settings.map((setting) => setting.key)).size).toBe(settings.length);
    const known = new Set(Object.values(terms));
    for (const setting of settings) {
      expect(isAllowed(setting, setting.standard), setting.key).toBe(true);
      expect(
        setting.parts.every((part) => known.has(part)),
        setting.key,
      ).toBe(true);
    }
    for (const { groups } of categories) {
      for (const { id, fields } of groups) {
        const labels = new Set(settings.filter((s) => s.groupId === id).map((s) => s.label));
        // A field without a value is a typing error in its path.
        expect(
          fields.filter((field) => !labels.has(field[1])).map((field) => field[0]),
          id,
        ).toEqual([]);
      }
    }
    expect(ascending.flat().filter((key) => !settingOf(key))).toEqual([]);
    expect(contradictions(new Map())).toEqual([]);
  });

  it("changes what follows from a value and restores it", () => {
    const fine = () => shipModules.find((module) => module.id === "ion-drive.fine")!;
    const blueprint = () => blueprintRecipes.find((recipe) => recipe.id === "ion-drive.fine")!;
    const before = structuredClone([fine(), blueprint(), personalTechnologies, tradeConfig]);
    const recipe = recipes.find((entry) => entry.id === "ion-drive")!;
    applySettings(
      new Map([
        ["goods/resource.iron-ore/price", 500],
        ["modules/ion-drive/cost", 1_000],
        ["modules/ion-drive/stats/speed", 40],
        ["recipes/ion-drive/seconds", 1_000],
        ["technologies/geology/cost/credits", 5_001],
        ["travel/speedFactors/2", 1.8],
        ["trade/startingBalance", 7],
      ]),
    );
    expect(goods["resource.iron-ore"]!.price).toBe(500);
    expect(tradeConfig.stationPrices["resource.iron-ore"]).toBe(500);
    expect(tradeConfig.startingBalance).toBe("7");
    expect(fine()).toMatchObject({ cost: 1_500, stats: { speed: 50 } });
    expect(recipe.seconds).toBe(1_000);
    expect(blueprint().seconds).toBe(1_500);
    expect(technologies.geology.cost.credits).toBe(5_001);
    expect(personalTechnologies.geology.cost.credits).toBe(2_501);
    expect(travelConfig.maxSpeedFactor).toBe(1.8);
    applySettings(new Map());
    expect([fine(), blueprint(), personalTechnologies, tradeConfig]).toEqual(before);
  });

  it("never breaks ships whose modules change", () => {
    const ship = fitModule(buildShip("p", [], "courier", "Test"), "cargo", "cargo-expander");
    applySettings(new Map([["modules/cargo-expander/stats/cargo", 500]]));
    expect(fitModule(ship, "cargo", null).cargoCapacity).toBe(32);
    expect(fitModule(ship, "drive", "ion-drive").cargoCapacity).toBe(44);
  });
});

describe("drafts of settings", () => {
  const setting = (changes: Partial<SettingView>): SettingView => ({
    key: "a",
    label: { de: "Wert", en: "Value" },
    parts: [],
    suffix: { de: "", en: "" },
    scale: 1,
    whole: false,
    min: 0,
    max: 1,
    value: 0.25,
    standard: 0.25,
    ...changes,
  });

  it("convert between shown and stored values", () => {
    const share = setting({ scale: 0.01, value: 0.07 });
    expect(shown(share, 0.07)).toBe("7");
    expect(parseDraft(share, "35,5")).toBe(0.355);
    expect(parseDraft(share, "101")).toBeNull();
    expect(parseDraft(share, "")).toBeNull();
    const money = setting({ scale: 100, whole: true, min: 1, max: 1_000 });
    expect(parseDraft(money, "0.2")).toBe(20);
    expect(parseDraft(money, "0.205")).toBeNull();
  });

  it("send only what differs, and null for a default that is not exact", () => {
    const rare = setting({ key: "b", scale: 0.01, value: 0.5, standard: 1 / 600 });
    const same = setting({ scale: 0.01 });
    expect(isDraft(same, { a: "25" })).toBe(false);
    expect(changesOf([same, rare], { a: "25", b: shown(rare, rare.standard) })).toEqual({
      b: null,
    });
    expect(changesOf([same], { a: "250" })).toBeUndefined();
  });

  it("put every thing on its own tile", () => {
    const part = (de: string) => ({ de, en: de });
    const group = {
      id: "g",
      title: part("G"),
      note: null,
      things: true,
      settings: [
        setting({ parts: [part("Eisen")] }),
        setting({ key: "b", parts: [part("Gold"), part("Platte")] }),
      ],
    };
    expect(tilesOf(group, "de").map((tile) => [tile.title, tile.settings[0]!.caption])).toEqual([
      ["Eisen", "Wert"],
      ["Gold", "Wert · Platte"],
    ]);
    expect(tilesOf({ ...group, things: false }, "de")).toHaveLength(1);
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("stored settings", () => {
  const root = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const name = "settings_" + randomUUID().replaceAll("-", "");
  const actor = randomUUID();
  let sql: Sql;

  beforeAll(async () => {
    await root!.unsafe("CREATE DATABASE " + name);
    const url = new URL(databaseUrl!);
    url.pathname = "/" + name;
    await runMigrations(url.href);
    sql = postgres(url.href, { max: 4, onnotice: () => {} });
  });
  afterAll(async () => {
    applySettings(new Map());
    await sql.end();
    await root!.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await root!.end();
  });

  it("apply at once, survive a restart and appear in the audit log", async () => {
    const service = new SettingsService(sql);
    await service.load();
    const key = "combat/retreatChance";
    await service.change(actor, new Map([[key, 0.7]]), "Zu schwer");
    expect(combatConfig.retreatChance).toBe(0.7);
    applySettings(new Map());
    await new SettingsService(sql).load();
    expect(combatConfig.retreatChance).toBe(0.7);
    const [event] = await sql`SELECT actor_id, metadata FROM audit_events
      WHERE action = 'settings.changed'`;
    expect(event).toMatchObject({
      actor_id: actor,
      metadata: { reason: "Zu schwer", [key]: "0.4 → 0.7" },
    });
    await service.change(actor, new Map([[key, null]]), "Zurück");
    expect(combatConfig.retreatChance).toBe(0.4);
    expect(await sql`SELECT 1 FROM game_settings`).toHaveLength(0);
  });

  it("change all values or none", async () => {
    const service = new SettingsService(sql);
    const attempts: Array<[Record<string, number>, string]> = [
      [{ "combat/spread": 0.3, "combat/unknown": 1 }, "SETTING_NOT_FOUND"],
      [{ "combat/spread": 0.3, "combat/retreatChance": 2 }, "SETTING_OUT_OF_RANGE"],
      [{ "combat/huntHours": 1.5 }, "SETTING_OUT_OF_RANGE"],
      [{ "combat/spread": 0.3, "combat/attackFrom": 0.9 }, "SETTINGS_CONTRADICT"],
    ];
    for (const [values, code] of attempts) {
      await expect(
        service.change(actor, new Map(Object.entries(values)), "Test"),
      ).rejects.toMatchObject({ code });
    }
    expect(combatConfig.spread).toBe(0.2);
    // Together both limits are possible.
    const both = new Map([
      ["combat/attackFrom", 0.85],
      ["combat/attackTo", 0.9],
    ]);
    await service.change(actor, both, "Test");
    expect(combatConfig.attackFrom).toBe(0.85);
  });

  it("ignore stored values that an update no longer allows", async () => {
    await sql`INSERT INTO game_settings (key, value)
      VALUES ('gone/value', 1), ('combat/spread', 50), ('crafting/maxRuns', 7)`;
    await new SettingsService(sql).load();
    expect(combatConfig.spread).toBe(0.2);
    expect(craftingConfig.maxRuns).toBe(7);
  });
});

describe("scheduler", () => {
  it("takes over a changed interval", async () => {
    const monitor = new ServerMonitor();
    const scheduler = new Scheduler(monitor);
    let interval = 60_000;
    let runs = 0;
    const job = { name: "sweep", run: () => Promise.resolve(void (runs += 1)) };
    scheduler.schedule(() => interval, job, new JobRunner());
    interval = 5;
    scheduler.refresh();
    await expect.poll(() => runs).toBeGreaterThan(1);
    scheduler.close();
    expect(monitor.snapshot().jobs).toMatchObject([{ name: "sweep", intervalMs: 5 }]);
  });
});

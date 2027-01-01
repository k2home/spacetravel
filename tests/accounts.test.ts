import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApplication } from "../src/server/app.js";
import type { ServerConfig } from "../src/server/config.js";
import { totpAt } from "../src/server/accounts/crypto.js";
import { AccountService, registrationConfig } from "../src/server/accounts/service.js";
import { AuditLogger } from "../src/server/audit.js";
import { systemClock } from "../src/server/clock.js";
import { PostgresAuditSink } from "../src/server/persistence/audit.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import { toLocation } from "../src/server/navigation/travel.js";
import type { GalaxyWorldService } from "../src/server/world/service.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const encryptionKey = "test-only-totp-encryption-key-with-at-least-32-bytes";

integration("Phase 4 account and session flows", () => {
  const deliveries: Array<{ to: string; template: string; actionUrl: string }> = [];
  const mailServer = createServer(async (request, response) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const message = JSON.parse(Buffer.concat(chunks).toString("utf8")) as {
      to: string;
      template: string;
      actionUrl: string;
    };
    deliveries.push(message);
    response.writeHead(202);
    response.end();
  });
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let adminCookie = "";
  let adminCsrf = "";
  let adminAccountId = "";
  let accountService!: AccountService;

  beforeAll(async () => {
    await new Promise<void>((resolve) => mailServer.listen(0, "127.0.0.1", resolve));
    const mailAddress = mailServer.address() as AddressInfo;
    const config: ServerConfig = {
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 2_000,
      jobConcurrency: 1,
      ...(databaseUrl ? { databaseUrl } : {}),
      mailWebhookUrl: "http://127.0.0.1:" + mailAddress.port + "/send",
      mailWebhookToken: "test-mail-webhook-token-with-32-characters",
      publicAppUrl: "http://127.0.0.1:3000",
      trustProxy: true,
      totpEncryptionKey: encryptionKey,
    };
    app = createApplication(config);
    await app.listen();
    const address = app.server.address() as AddressInfo;
    baseUrl = "http://127.0.0.1:" + address.port;
    accountService = app.modules.resolve<AccountService>("accounts.service");
    const sql = app.modules.resolve<Sql>("persistence.client");
    const { bootstrapFirstAdmin } = await import("../src/server/accounts/service.js");
    await bootstrapFirstAdmin(
      sql,
      "phase4-admin-" + Date.now() + "@example.invalid",
      "Phase4Admin" + String(Date.now()).slice(-6),
      "Admin-Password-For-Phase4-Only!",
      new AuditLogger(new PostgresAuditSink(sql), systemClock),
    );
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: "phase4-missing@example.invalid",
        password: "Admin-Password-For-Phase4-Only!",
      }),
    });
    expect(login.status).toBe(401);
    const rows =
      await sql`SELECT email FROM accounts WHERE player_name LIKE 'Phase4Admin%' ORDER BY created_at DESC LIMIT 1`;
    const adminEmail = String(rows[0]?.email ?? "");
    const directCredentials = await accountService.login(
      adminEmail,
      "Admin-Password-For-Phase4-Only!",
    );
    expect(directCredentials.account.roles).toContain("admin");
    const adminLogin = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: "Admin-Password-For-Phase4-Only!" }),
    });
    expect(adminLogin.status).toBe(200);
    adminCookie = adminLogin.headers.get("set-cookie")!.split(";")[0]!;
    const adminBody = (await adminLogin.json()) as { csrfToken: string; account: { id: string } };
    adminCsrf = adminBody.csrfToken;
    adminAccountId = adminBody.account.id;
  });

  afterAll(async () => {
    await app?.close();
    await new Promise<void>((resolve, reject) =>
      mailServer.close((error) => (error ? reject(error) : resolve())),
    );
  });

  it("shows the state of the mail delivery to administrators only", async () => {
    const path = baseUrl + "/api/admin/mail";
    expect((await fetch(path)).status).toBe(401);
    const response = await fetch(path, { headers: { cookie: adminCookie } });
    expect(await response.json()).toEqual({
      configured: false,
      domainKnown: false,
      from: null,
      dkim: null,
      server: null,
    });
    const test = await fetch(path + "/test", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie,
        "x-csrf-token": adminCsrf,
      },
      body: JSON.stringify({ email: "player@example.invalid" }),
    });
    expect(test.status).toBe(503);
  });

  it("supports invite-only registration, private profiles, CSRF and session revocation", async () => {
    const inviteResponse = await fetch(baseUrl + "/api/admin/invites", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie,
        "x-csrf-token": adminCsrf,
      },
      body: JSON.stringify({
        email: "phase4-player-" + Date.now() + "@example.invalid",
        role: "player",
      }),
    });
    expect(inviteResponse.status).toBe(202);
    const invite = deliveries.filter((delivery) => delivery.template === "invite").at(-1);
    expect(invite).toBeDefined();
    const inviteUrl = new URL(invite!.actionUrl);
    expect(inviteUrl.hash).toContain("#/invite/accept?");
    const inviteToken = new URLSearchParams(
      inviteUrl.hash.slice(inviteUrl.hash.indexOf("?") + 1),
    ).get("token")!;
    expect(inviteToken).toMatch(/^[A-Za-z0-9_-]{32,64}$/);
    const playerEmail = invite!.to;

    const registration = await fetch(baseUrl + "/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        inviteToken,
        email: playerEmail,
        playerName: "Pilot" + String(Date.now()).slice(-8),
        password: "Player-Password-Phase4!",
      }),
    });
    expect(registration.status).toBe(201);
    const playerCookie = registration.headers.get("set-cookie")!.split(";")[0]!;
    const registrationBody = (await registration.json()) as {
      csrfToken: string;
      account: { id: string; roles: string[] };
    };
    expect(registrationBody.account.roles).toEqual(["player"]);

    const profile = await fetch(baseUrl + "/api/account/me", { headers: { cookie: playerCookie } });
    expect(profile.status).toBe(200);
    const profileBody = (await profile.json()) as { account: Record<string, unknown> };
    expect(profileBody.account).not.toHaveProperty("email");
    expect(profileBody.account).toHaveProperty("playerName");

    const galaxy = app.modules.resolve<GalaxyWorldService>("world.galaxy");
    const coordinates = { x: 3401, y: -912, z: 8 };
    const generated = galaxy.previewSector(coordinates);
    const targetSystem = generated.systems[0]!;

    // A sector persisted by generator v1 must still materialize with v1 after v2 ships.
    const sql = app.modules.resolve<Sql>("persistence.client");
    const legacyCoordinates = { x: 7_777, y: 2_222, z: 1 };
    const legacySector = galaxy.previewSector(legacyCoordinates, 1);
    await sql`
      INSERT INTO world_sectors(x,y,z,seed,generator_version,state,generated_at)
      VALUES (
        ${legacyCoordinates.x},
        ${legacyCoordinates.y},
        ${legacyCoordinates.z},
        ${legacySector.seed},
        1,
        ${JSON.stringify({
          id: legacySector.id,
          galacticRegion: legacySector.galacticRegion,
          systemCount: legacySector.systems.length,
        })}::jsonb,
        now()
      )
    `;
    const legacySystem = legacySector.systems[0]!;
    await galaxy.discoverSystem(legacyCoordinates, legacySystem.id, registrationBody.account.id);
    const legacyRows =
      await sql`SELECT generator_version,state FROM world_systems WHERE system_id=${legacySystem.id}`;
    expect(Number(legacyRows[0]?.generator_version)).toBe(1);
    expect(legacyRows[0]?.state).toEqual(legacySystem);

    const unauthenticatedDiscovery = await fetch(baseUrl + "/api/world/systems/discover", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...coordinates, systemId: targetSystem.id }),
    });
    expect(unauthenticatedDiscovery.status).toBe(401);
    const invalidPublicDiscovery = await fetch(
      baseUrl + "/api/world/systems/discovery?systemId=invalid",
    );
    expect(invalidPublicDiscovery.status).toBe(400);

    const discover = () =>
      fetch(baseUrl + "/api/world/systems/discover", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          cookie: playerCookie,
          "x-csrf-token": registrationBody.csrfToken,
        },
        body: JSON.stringify({ ...coordinates, systemId: targetSystem.id }),
      });
    expect((await discover()).status).toBe(409);
    const moveShipTo = (system: typeof targetSystem) => sql`
      UPDATE ship_positions SET location = ${JSON.stringify(toLocation(coordinates, system))}::text::jsonb
      WHERE player_id = ${registrationBody.account.id}`;
    await moveShipTo(targetSystem);
    const discoveryResponse = await discover();
    expect(discoveryResponse.status).toBe(200);
    const discoveryResult = (await discoveryResponse.json()) as {
      systemId: string;
      firstDiscoverer: boolean;
    };
    expect(discoveryResult.systemId).toBe(targetSystem.id);
    expect(typeof discoveryResult.firstDiscoverer).toBe("boolean");

    const concurrentSystem = generated.systems[1]!;
    await moveShipTo(concurrentSystem);
    const concurrentDiscoveries = await Promise.all(
      Array.from({ length: 2 }, () =>
        fetch(baseUrl + "/api/world/systems/discover", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            cookie: playerCookie,
            "x-csrf-token": registrationBody.csrfToken,
          },
          body: JSON.stringify({ ...coordinates, systemId: concurrentSystem.id }),
        }),
      ),
    );
    expect(concurrentDiscoveries.map((response) => response.status)).toEqual([200, 200]);
    const concurrentResults = await Promise.all(
      concurrentDiscoveries.map(
        (response) => response.json() as Promise<{ alreadyDiscovered: boolean }>,
      ),
    );
    expect(concurrentResults.map((result) => result.alreadyDiscovered).sort()).toEqual([
      false,
      true,
    ]);

    const publicDiscoveryResponse = await fetch(
      baseUrl + "/api/world/systems/discovery?systemId=" + targetSystem.id,
    );
    expect(publicDiscoveryResponse.status).toBe(200);
    const publicDiscovery = (await publicDiscoveryResponse.json()) as {
      discovery: Record<string, unknown>;
    };
    expect(publicDiscovery.discovery).toMatchObject({
      systemId: targetSystem.id,
      discovererName: expect.any(String),
    });
    expect(publicDiscovery.discovery).not.toHaveProperty("discovererId");
    expect(publicDiscovery.discovery).not.toHaveProperty("seed");
    expect(publicDiscovery.discovery).not.toHaveProperty("npcPresence");

    const bulkDiscoveriesResponse = await fetch(
      baseUrl + "/api/world/systems/discoveries?ids=" + targetSystem.id + "," + concurrentSystem.id,
    );
    expect(bulkDiscoveriesResponse.status).toBe(200);
    const bulkDiscoveries = (await bulkDiscoveriesResponse.json()) as {
      discoveries: Array<{ systemId: string; firstDiscoverer: boolean }>;
    };
    expect(bulkDiscoveries.discoveries.map((entry) => entry.systemId).sort()).toEqual(
      [targetSystem.id, concurrentSystem.id].sort(),
    );
    const invalidBulkDiscoveries = await fetch(
      baseUrl + "/api/world/systems/discoveries?ids=invalid",
    );
    expect(invalidBulkDiscoveries.status).toBe(400);

    const recentEventsResponse = await fetch(baseUrl + "/api/world/events/recent?limit=10");
    expect(recentEventsResponse.status).toBe(200);
    const recentEvents = (await recentEventsResponse.json()) as {
      events: Array<{
        systemId: string;
        systemName: string;
        sector: { x: number; y: number; z: number };
        discovererName: string | null;
      }>;
    };
    const targetEvent = recentEvents.events.find((event) => event.systemId === targetSystem.id);
    expect(targetEvent).toMatchObject({
      systemId: targetSystem.id,
      systemName: targetSystem.name,
      sector: { x: coordinates.x, y: coordinates.y, z: coordinates.z },
      discovererName: expect.any(String),
    });
    const invalidEventLimit = await fetch(baseUrl + "/api/world/events/recent?limit=0");
    expect(invalidEventLimit.status).toBe(400);

    const systemDetailResponse = await fetch(
      baseUrl +
        "/api/world/systems/detail?x=" +
        coordinates.x +
        "&y=" +
        coordinates.y +
        "&z=" +
        coordinates.z +
        "&systemId=" +
        targetSystem.id,
    );
    expect(systemDetailResponse.status).toBe(200);
    const systemDetail = (await systemDetailResponse.json()) as {
      system: Record<string, unknown>;
    };
    expect(systemDetail.system).toMatchObject({
      id: targetSystem.id,
      name: targetSystem.name,
    });
    expect(systemDetail.system).not.toHaveProperty("npcPresence");
    expect(systemDetail.system).not.toHaveProperty("seed");
    const unknownSystemDetail = await fetch(
      baseUrl +
        "/api/world/systems/detail?x=" +
        coordinates.x +
        "&y=" +
        coordinates.y +
        "&z=" +
        coordinates.z +
        "&systemId=sys_00000000000000000000000000000000",
    );
    expect(unknownSystemDetail.status).toBe(404);

    const targetPlanet = targetSystem.planets[0]!;
    const surfaceResponse = await fetch(
      baseUrl +
        "/api/world/planets/surface?x=" +
        coordinates.x +
        "&y=" +
        coordinates.y +
        "&z=" +
        coordinates.z +
        "&systemId=" +
        targetSystem.id +
        "&planetId=" +
        targetPlanet.id,
    );
    expect(surfaceResponse.status).toBe(200);
    const surfacePayload = (await surfaceResponse.json()) as {
      surface: { planetId: string; width: number; height: number; terrain: unknown[] };
    };
    expect(surfacePayload.surface.planetId).toBe(targetPlanet.id);
    expect(surfacePayload.surface.terrain).toHaveLength(
      surfacePayload.surface.width * surfacePayload.surface.height,
    );
    expect(surfacePayload.surface).not.toHaveProperty("seed");

    const unauthenticatedShip = await fetch(baseUrl + "/api/ships/personal");
    expect(unauthenticatedShip.status).toBe(401);
    const personalShipResponse = await fetch(baseUrl + "/api/ships/personal", {
      headers: { cookie: playerCookie },
    });
    expect(personalShipResponse.status).toBe(200);
    const personalShipPayload = (await personalShipResponse.json()) as {
      ship: { id: string; name: string; hull: number; fuel: number };
    };
    expect(personalShipPayload.ship).toMatchObject({
      id: expect.stringMatching(/^ship_[a-f0-9]{24}$/),
      name: "Pioneer",
      hull: 100,
      fuel: 100,
    });
    const shipRenameWithoutCsrf = await fetch(baseUrl + "/api/ships/personal/name", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: playerCookie },
      body: JSON.stringify({ name: "Wayfarer" }),
    });
    expect(shipRenameWithoutCsrf.status).toBe(403);
    const shipRename = await fetch(baseUrl + "/api/ships/personal/name", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: playerCookie,
        "x-csrf-token": registrationBody.csrfToken,
      },
      body: JSON.stringify({ name: "Wayfarer" }),
    });
    expect(shipRename.status).toBe(200);
    const renamedShip = (await shipRename.json()) as { ship: { name: string; hull: number } };
    expect(renamedShip.ship).toMatchObject({ name: "Wayfarer", hull: 100 });
    const shipReload = await fetch(baseUrl + "/api/ships/personal", {
      headers: { cookie: playerCookie },
    });
    expect((await shipReload.json()).ship.name).toBe("Wayfarer");
    const invalidShipName = await fetch(baseUrl + "/api/ships/personal/name", {
      method: "PATCH",
      headers: {
        "content-type": "application/json",
        cookie: playerCookie,
        "x-csrf-token": registrationBody.csrfToken,
      },
      body: JSON.stringify({ name: " " }),
    });
    expect(invalidShipName.status).toBe(400);

    const shipOverview = await fetch(baseUrl + "/api/ships", {
      headers: { cookie: playerCookie },
    });
    expect(shipOverview.status).toBe(200);
    const shipOverviewBody = (await shipOverview.json()) as {
      ships: Array<{ id: string; name: string }>;
      fleets: Array<{ id: string; shipIds: string[]; leaderShipId: string | null }>;
      modules: Array<{ id: string }>;
    };
    expect(shipOverviewBody.ships).toHaveLength(1);
    expect(shipOverviewBody.ships[0]?.name).toBe("Wayfarer");
    expect(shipOverviewBody.modules.length).toBeGreaterThan(0);

    const unpurchasedShip = await fetch(baseUrl + "/api/ships", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: playerCookie,
        "x-csrf-token": registrationBody.csrfToken,
      },
      body: JSON.stringify({ name: "Free Frigate", class: "frigate" }),
    });
    expect(unpurchasedShip.status).toBe(404);
    const unpaidModuleInstall = await fetch(baseUrl + "/api/ships/module", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: playerCookie,
        "x-csrf-token": registrationBody.csrfToken,
      },
      body: JSON.stringify({ shipId: shipOverviewBody.ships[0]!.id, moduleId: "ion-drive" }),
    });
    expect(unpaidModuleInstall.status).toBe(404);

    const fleetWithoutCsrf = await fetch(baseUrl + "/api/fleets", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: playerCookie },
      body: JSON.stringify({ name: "Explorers" }),
    });
    expect(fleetWithoutCsrf.status).toBe(403);
    const fleetCreate = await fetch(baseUrl + "/api/fleets", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: playerCookie,
        "x-csrf-token": registrationBody.csrfToken,
      },
      body: JSON.stringify({ name: "Explorers" }),
    });
    expect(fleetCreate.status).toBe(201);
    const fleetCreated = (await fleetCreate.json()) as {
      fleet: { id: string; shipIds: string[]; leaderShipId: string | null };
    };
    const fleetAssign = await fetch(baseUrl + "/api/fleets/membership", {
      method: "PUT",
      headers: {
        "content-type": "application/json",
        cookie: playerCookie,
        "x-csrf-token": registrationBody.csrfToken,
      },
      body: JSON.stringify({
        fleetId: fleetCreated.fleet.id,
        shipId: shipOverviewBody.ships[0]!.id,
        assigned: true,
      }),
    });
    expect(fleetAssign.status).toBe(200);
    const fleetAssigned = (await fleetAssign.json()) as {
      fleet: { shipIds: string[]; leaderShipId: string | null };
    };
    expect(fleetAssigned.fleet.shipIds).toEqual([shipOverviewBody.ships[0]!.id]);
    expect(fleetAssigned.fleet.leaderShipId).toBe(shipOverviewBody.ships[0]!.id);

    const csrfDenied = await fetch(baseUrl + "/api/account/profile", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: playerCookie },
      body: JSON.stringify({ playerName: "PilotRenamed" }),
    });
    expect(csrfDenied.status).toBe(403);

    const logout = await fetch(baseUrl + "/api/auth/logout", {
      method: "POST",
      headers: { cookie: playerCookie, "x-csrf-token": registrationBody.csrfToken },
    });
    expect(logout.status).toBe(200);
    const afterLogout = await fetch(baseUrl + "/api/account/me", {
      headers: { cookie: playerCookie },
    });
    expect(afterLogout.status).toBe(401);

    const replay = await fetch(baseUrl + "/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        inviteToken,
        email: playerEmail,
        playerName: "SecondPilot",
        password: "Player-Password-Phase4!",
      }),
    });
    expect(replay.status).toBe(400);
  });

  it("restores CSRF tokens and persists the authenticated notification watermark", async () => {
    const previousCsrf = adminCsrf;
    const csrfResponse = await fetch(baseUrl + "/api/account/csrf", {
      headers: { cookie: adminCookie },
    });
    expect(csrfResponse.status).toBe(200);
    const csrfBody = (await csrfResponse.json()) as { csrfToken: string };
    expect(csrfBody.csrfToken).toMatch(/^[A-Za-z0-9_-]{32,64}$/);
    expect(csrfBody.csrfToken).toBe(previousCsrf);
    const repeatedCsrfResponse = await fetch(baseUrl + "/api/account/csrf", {
      headers: { cookie: adminCookie },
    });
    const repeatedCsrfBody = (await repeatedCsrfResponse.json()) as { csrfToken: string };
    expect(repeatedCsrfBody.csrfToken).toBe(csrfBody.csrfToken);
    adminCsrf = csrfBody.csrfToken;

    const feed = await fetch(baseUrl + "/api/notifications?limit=5", {
      headers: { cookie: adminCookie },
    });
    expect(feed.status).toBe(200);
    expect(await feed.json()).toMatchObject({
      notifications: expect.any(Array),
      unreadCount: expect.any(Number),
      latestEventId: expect.any(Number),
    });

    const markedRead = await fetch(baseUrl + "/api/notifications/read", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie,
        "x-csrf-token": csrfBody.csrfToken,
      },
      body: JSON.stringify({ throughEventId: 0 }),
    });
    expect(markedRead.status).toBe(200);
    expect(await markedRead.json()).toMatchObject({ unreadCount: expect.any(Number) });
  });

  it("serves deterministic public sector previews without exposing generator seeds", async () => {
    const preview = await fetch(baseUrl + "/api/world/sectors/preview?x=3401&y=-912&z=8");
    expect(preview.status).toBe(200);
    const body = (await preview.json()) as {
      sector: {
        id: string;
        coordinates: { x: number; y: number; z: number };
        generatorVersion: number;
        galacticRegion: string;
        systems: Array<{
          id: string;
          name: string;
          star: { type: string; luminosity: number };
          planets: Array<{ id: string; type: string; orbitalIndex: number }>;
          locations: Array<{ id: string; type: string }>;
        }>;
      };
    };
    expect(body.sector.coordinates).toEqual({ x: 3401, y: -912, z: 8 });
    expect(body.sector.systems.length).toBeGreaterThanOrEqual(24);
    expect(body.sector.systems.length).toBeLessThanOrEqual(96);
    expect(body.sector.systems[0]).toMatchObject({
      id: expect.stringMatching(/^sys_[a-f0-9]{32}$/),
      name: expect.any(String),
      star: { type: expect.any(String), luminosity: expect.any(Number) },
    });
    expect(body.sector.systems[0]).not.toHaveProperty("seed");
    expect(body.sector).not.toHaveProperty("seed");

    const invalid = await fetch(baseUrl + "/api/world/sectors/preview?x=1.5&y=0&z=0");
    expect(invalid.status).toBe(400);
    const nonDecimal = await fetch(baseUrl + "/api/world/sectors/preview?x=1e2&y=0&z=0");
    expect(nonDecimal.status).toBe(400);
  });

  it("resets passwords, revokes old sessions and enforces TOTP including replay protection", async () => {
    const inviteResponse = await fetch(baseUrl + "/api/admin/invites", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: adminCookie,
        "x-csrf-token": adminCsrf,
      },
      body: JSON.stringify({
        email: "phase4-security-" + Date.now() + "@example.invalid",
        role: "player",
      }),
    });
    expect(inviteResponse.status).toBe(202);
    const invite = deliveries.filter((delivery) => delivery.template === "invite").at(-1)!;
    const inviteUrl = new URL(invite.actionUrl);
    expect(inviteUrl.hash).toContain("#/invite/accept?");
    const inviteToken = new URLSearchParams(
      inviteUrl.hash.slice(inviteUrl.hash.indexOf("?") + 1),
    ).get("token")!;
    const registration = await fetch(baseUrl + "/api/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        inviteToken,
        email: invite.to,
        playerName: "SecurePilot" + String(Date.now()).slice(-6),
        password: "Original-Password-Phase4!",
      }),
    });
    expect(registration.status).toBe(201);
    const oldCookie = registration.headers.get("set-cookie")!.split(";")[0]!;

    const forgot = await fetch(baseUrl + "/api/auth/password/forgot", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: invite.to }),
    });
    expect(forgot.status).toBe(202);
    const resetDelivery = deliveries
      .filter((delivery) => delivery.template === "password-reset")
      .at(-1)!;
    const resetUrl = new URL(resetDelivery.actionUrl);
    expect(resetUrl.hash).toContain("#/password/reset?");
    const resetToken = new URLSearchParams(resetUrl.hash.slice(resetUrl.hash.indexOf("?") + 1)).get(
      "token",
    )!;
    const reset = await fetch(baseUrl + "/api/auth/password/reset", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ token: resetToken, password: "Changed-Password-Phase4!" }),
    });
    expect(reset.status).toBe(200);
    expect(
      (await fetch(baseUrl + "/api/account/me", { headers: { cookie: oldCookie } })).status,
    ).toBe(401);

    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: invite.to, password: "Changed-Password-Phase4!" }),
    });
    expect(login.status).toBe(200);
    const sessionCookie = login.headers.get("set-cookie")!.split(";")[0]!;
    const loginBody = (await login.json()) as { csrfToken: string };
    const accountId = (await accountService.login(invite.to, "Changed-Password-Phase4!")).account
      .id;
    const setup = await accountService.setupTotp(accountId);
    expect(setup.otpauthUrl).toContain("otpauth://totp/");
    const now = Date.now();
    const currentCode = totpAt(setup.secret, now).code;
    const recoveryCodes = await accountService.enableTotp(accountId, currentCode);
    expect(recoveryCodes).toHaveLength(10);

    const futureStep = (Math.floor(now / 30_000) + 1) * 30_000;
    const futureCode = totpAt(setup.secret, futureStep).code;
    const twoFactorLogin = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: invite.to,
        password: "Changed-Password-Phase4!",
        totpCode: futureCode,
      }),
    });
    expect(twoFactorLogin.status).toBe(200);
    const replay = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        email: invite.to,
        password: "Changed-Password-Phase4!",
        totpCode: futureCode,
      }),
    });
    expect(replay.status).toBe(401);
    expect(sessionCookie).toContain("st_session=");
    expect(loginBody.csrfToken.length).toBeGreaterThan(20);
    await accountService.setAccountStatus(adminAccountId, accountId, "suspended", "Test");
    expect(
      (await fetch(baseUrl + "/api/account/me", { headers: { cookie: sessionCookie } })).status,
    ).toBe(401);
  });

  it("registers players without an invitation or a mail", async () => {
    const stamp = String(Date.now()).slice(-9);
    const sql = app.modules.resolve<Sql>("persistence.client");
    const send = (path: string, body: object) =>
      fetch(baseUrl + path, {
        method: "POST",
        // Another address, because the tests above have used up the limit of theirs.
        headers: { "content-type": "application/json", "x-forwarded-for": "192.0.2.7" },
        body: JSON.stringify(body),
      });
    const input = {
      email: "open-" + stamp + "@example.invalid",
      playerName: "Open" + stamp,
      password: "Open-Registration-1!",
      role: "admin",
    };
    expect(await (await fetch(baseUrl + "/api/auth/registration")).json()).toEqual({ open: true });

    const mails = deliveries.length;
    const registration = await send("/api/auth/register", input);
    expect(registration.status).toBe(201);
    expect(deliveries).toHaveLength(mails);
    const { account } = (await registration.json()) as { account: { id: string; roles: string[] } };
    expect(account.roles).toEqual(["player"]);
    const cookie = registration.headers.get("set-cookie")!.split(";")[0]!;
    expect((await fetch(baseUrl + "/api/account/me", { headers: { cookie } })).status).toBe(200);
    const verified = async () =>
      (await sql`SELECT email_verified_at AS at FROM accounts WHERE id = ${account.id}::uuid`)[0]!
        .at as unknown;
    expect(await verified()).toBeNull();
    await expect(accountService.login(input.email, input.password)).resolves.toBeDefined();

    // Without the limit of requests, which belongs to the route.
    await expect(
      accountService.register({ ...input, email: input.email.toUpperCase(), playerName: "Other" }),
    ).rejects.toMatchObject({ code: "ACCOUNT_EXISTS" });
    await expect(
      accountService.register({ ...input, email: "other-" + input.email }),
    ).rejects.toMatchObject({ code: "PLAYER_NAME_TAKEN" });
    await expect(
      accountService.register({ ...input, inviteToken: "x".repeat(43) }),
    ).rejects.toMatchObject({ code: "INVALID_INVITE" });

    const [taken] = await sql<Array<{ name: string }>>`SELECT player_name AS name FROM accounts
      WHERE id = ${adminAccountId}::uuid`;
    await expect(accountService.updatePlayerName(account.id, taken!.name)).rejects.toMatchObject({
      code: "PLAYER_NAME_TAKEN",
    });

    // Only the owner of the address can confirm it.
    await accountService.requestPasswordReset(input.email);
    const link = deliveries.at(-1)!.actionUrl;
    await accountService.resetPassword(link.split("token=")[1]!, "Open-Registration-2!");
    expect(await verified()).not.toBeNull();
  });

  it("leaves the first account to the administrator and limits new ones", async () => {
    const root = postgres(databaseUrl!, { max: 1 });
    const name = "registration_" + randomUUID().replaceAll("-", "");
    await root.unsafe("CREATE DATABASE " + name);
    const url = new URL(databaseUrl!);
    url.pathname = "/" + name;
    const standard = registrationConfig.newAccountsPerDay;
    const empty = postgres(url.href, { max: 4, onnotice: () => {} });
    try {
      await runMigrations(url.href);
      const service = new AccountService(
        empty,
        new AuditLogger(new PostgresAuditSink(empty), systemClock),
      );
      expect(await service.registrationStatus()).toEqual({ open: false });
      const join = (name: string) =>
        service.register({
          email: name + "@example.invalid",
          playerName: name,
          password: "Open-Registration-1!",
        });
      await expect(join("First")).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });
      await service.bootstrapAdmin({
        email: "admin@example.invalid",
        playerName: "Admin",
        password: "Open-Registration-1!",
      });
      expect(await service.registrationStatus()).toEqual({ open: true });
      registrationConfig.newAccountsPerDay = 2;
      const results = await Promise.allSettled(["One", "Two", "Three"].map(join));
      expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
      expect(results.find((result) => result.status === "rejected")).toMatchObject({
        reason: { code: "REGISTRATION_LIMIT" },
      });
      await empty`UPDATE accounts SET created_at = now() - interval '25 hours'`;
      await expect(join("Four")).resolves.toBeDefined();
      registrationConfig.newAccountsPerDay = 0;
      expect(await service.registrationStatus()).toEqual({ open: false });
      await expect(join("Five")).rejects.toMatchObject({ code: "REGISTRATION_CLOSED" });
    } finally {
      registrationConfig.newAccountsPerDay = standard;
      await empty.end();
      await root.unsafe("DROP DATABASE " + name + " WITH (FORCE)");
      await root.end();
    }
  });
});

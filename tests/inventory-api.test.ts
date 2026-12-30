import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { hashPassword } from "../src/server/accounts/crypto.js";
import { createApplication } from "../src/server/app.js";
import type { InventoryService } from "../src/server/inventory/service.js";
import type { PlayerStorageView } from "../src/server/inventory/storage.js";
import { runMigrations } from "../src/server/persistence/migrate.js";

const databaseUrl = process.env.DATABASE_URL;
const integration = databaseUrl ? describe : describe.skip;
const password = "Inventory-Api-Password-2026!";

interface Player {
  readonly id: string;
  readonly headers: Record<string, string>;
}

integration("inventory API", () => {
  // The account tests require a database without accounts, so this suite uses its own.
  const databaseName = "inventory_api_" + randomUUID().replaceAll("-", "");
  const admin = databaseUrl ? postgres(databaseUrl, { max: 1, onnotice: () => undefined }) : null;
  let app: ReturnType<typeof createApplication>;
  let baseUrl = "";
  let inventory: InventoryService;
  let first: Player;
  let second: Player;
  const itemId = "test.api." + randomUUID().replaceAll("-", "");

  async function createPlayer(): Promise<Player> {
    const sql = app.modules.resolve<Sql>("persistence.client");
    const id = randomUUID();
    const email = "inventory-" + id + "@example.invalid";
    await sql`INSERT INTO accounts
      (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${email}, ${"Inv" + id.slice(0, 12)}, ${await hashPassword(password)},
        'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    const login = await fetch(baseUrl + "/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email, password }),
    });
    expect(login.status).toBe(200);
    const { csrfToken } = (await login.json()) as { csrfToken: string };
    return {
      id,
      headers: {
        "content-type": "application/json",
        cookie: login.headers.get("set-cookie")!.split(";")[0]!,
        "x-csrf-token": csrfToken,
      },
    };
  }

  async function storages(player: Player): Promise<PlayerStorageView[]> {
    const response = await fetch(baseUrl + "/api/inventory", { headers: player.headers });
    expect(response.status).toBe(200);
    return ((await response.json()) as { containers: PlayerStorageView[] }).containers;
  }

  const post = (player: Player, path: string, body: unknown) =>
    fetch(baseUrl + path, {
      method: "POST",
      headers: player.headers,
      body: JSON.stringify(body),
    });

  beforeAll(async () => {
    if (!databaseUrl || !admin) throw new Error("DATABASE_URL is required");
    await admin.unsafe("CREATE DATABASE " + databaseName);
    const url = new URL(databaseUrl);
    url.pathname = "/" + databaseName;
    await runMigrations(url.href);
    app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 2_000,
      jobConcurrency: 1,
      databaseUrl: url.href,
    });
    await app.listen();
    baseUrl = "http://127.0.0.1:" + (app.server.address() as AddressInfo).port;
    inventory = app.modules.resolve<InventoryService>("inventory.service");
    await inventory.defineItem({
      id: itemId,
      version: 1,
      name: "API test ore",
      category: "resource",
      stackLimit: 100,
      unitWeightGrams: 1_000_000,
      unitVolumeCm3: 500_000,
    });
    first = await createPlayer();
    second = await createPlayer();
  });

  afterAll(async () => {
    await app?.close();
    await admin?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await admin?.end({ timeout: 5 });
  });

  it("requires a session and a CSRF token", async () => {
    expect((await fetch(baseUrl + "/api/inventory")).status).toBe(401);
    const headers = { ...first.headers };
    delete headers["x-csrf-token"];
    const response = await fetch(baseUrl + "/api/inventory/transfer", {
      method: "POST",
      headers,
      body: "{}",
    });
    expect(response.status).toBe(403);
  });

  it("provides one personal inventory and one hold per ship, also for parallel requests", async () => {
    const [left, right] = await Promise.all([storages(first), storages(first)]);
    expect(left.map((entry) => entry.ownerType)).toEqual(["player", "ship"]);
    expect(right.map((entry) => entry.id)).toEqual(left.map((entry) => entry.id));
    expect(left[1]).toMatchObject({ name: "Pioneer", capacityWeightGrams: 20_000_000, stacks: [] });
  });

  it("moves and splits stacks exactly once and reports the used cargo of the ship", async () => {
    const [personal, hold] = await storages(first);
    await inventory.add(
      personal!.id,
      { type: "player", id: first.id },
      itemId,
      8,
      "api-seed-" + randomUUID(),
    );
    const stack = (await storages(first))[0]!.stacks[0]!;
    const transfer = {
      sourceId: personal!.id,
      targetId: hold!.id,
      stackId: stack.id,
      quantity: 5,
      idempotencyKey: randomUUID(),
    };
    expect((await post(first, "/api/inventory/transfer", transfer)).status).toBe(200);
    expect((await post(first, "/api/inventory/transfer", transfer)).status).toBe(200);
    const moved = await storages(first);
    expect(moved.map((entry) => entry.stacks.map((item) => item.quantity))).toEqual([[3], [5]]);

    const ships = await fetch(baseUrl + "/api/ships", { headers: first.headers });
    expect(await ships.json()).toMatchObject({ ships: [{ cargoUsed: 5, cargoCapacity: 20 }] });

    const split = await post(first, "/api/inventory/split", {
      containerId: hold!.id,
      stackId: moved[1]!.stacks[0]!.id,
      quantity: 2,
      idempotencyKey: randomUUID(),
    });
    expect(split.status).toBe(200);
    const quantities = (await storages(first))[1]!.stacks.map((item) => item.quantity);
    expect(quantities.sort()).toEqual([2, 3]);
  });

  it("rejects foreign storages, excess quantities and malformed input", async () => {
    const [personal, hold] = await storages(first);
    const [foreign] = await storages(second);
    const request = {
      sourceId: personal!.id,
      targetId: hold!.id,
      stackId: personal!.stacks[0]!.id,
      quantity: 1,
    };
    const attempt = async (player: Player, changes: Record<string, unknown>) =>
      (
        await post(player, "/api/inventory/transfer", {
          ...request,
          idempotencyKey: randomUUID(),
          ...changes,
        })
      ).status;
    expect(await attempt(second, { targetId: foreign!.id })).toBe(403);
    expect(await attempt(first, { targetId: foreign!.id })).toBe(403);
    expect(await attempt(first, { quantity: 4 })).toBe(409);
    expect(await attempt(first, { quantity: 0 })).toBe(400);
    expect(await attempt(first, { quantity: "1" })).toBe(400);
    expect(await attempt(first, { stackId: "not-a-uuid" })).toBe(400);
    expect(await attempt(first, { idempotencyKey: "short" })).toBe(400);
    expect((await storages(first))[0]!.stacks[0]!.quantity).toBe(3);
    expect((await storages(second))[0]!.stacks).toEqual([]);
  });
});

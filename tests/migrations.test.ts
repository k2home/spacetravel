import { randomUUID } from "node:crypto";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";
import { describe, expect, it } from "vitest";
import { inspectDatabase } from "../src/server/persistence/diagnostics.js";
import { runMigrations } from "../src/server/persistence/migrate.js";

interface JournalEntry {
  readonly idx: number;
  readonly when: number;
  readonly tag: string;
}

describe("migration journal", () => {
  const journal = JSON.parse(readFileSync("migrations/meta/_journal.json", "utf8")) as {
    readonly entries: readonly JournalEntry[];
  };

  it("registers every SQL migration, because unregistered files are skipped silently", () => {
    const files = readdirSync("migrations")
      .filter((file) => file.endsWith(".sql"))
      .map((file) => file.replace(/\.sql$/, ""))
      .sort();
    expect(journal.entries.map((entry) => entry.tag)).toEqual(files);
  });

  it("orders migrations by index and strictly increasing timestamp", () => {
    journal.entries.forEach((entry, position) => {
      expect(entry.idx).toBe(position);
      expect(entry.when).toBeGreaterThan(journal.entries[position - 1]?.when ?? 0);
    });
  });
});

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("migration of existing data", () => {
  it.each([10, 20, 30])("keeps a world that was last updated at migration %i", async (count) => {
    const root = postgres(databaseUrl!, { max: 1 });
    const name = "upgrade_" + randomUUID().replaceAll("-", "");
    const folder = mkdtempSync(join(tmpdir(), "migrations-"));
    const url = new URL(databaseUrl!);
    url.pathname = "/" + name;
    await root.unsafe("CREATE DATABASE " + name);
    const sql = postgres(url.href, { max: 1, onnotice: () => {} });
    try {
      cpSync("migrations", folder, { recursive: true });
      const path = join(folder, "meta/_journal.json");
      const journal = JSON.parse(readFileSync(path, "utf8")) as { entries: unknown[] };
      journal.entries.length = count;
      writeFileSync(path, JSON.stringify(journal));
      await runMigrations(url.href, folder);

      const [player, container, wallet] = [randomUUID(), randomUUID(), randomUUID()];
      await sql`INSERT INTO accounts (id, email, player_name, password_hash, status)
        VALUES (${player}::uuid, 'old@example.invalid', 'Altspieler', 'x', 'active')`;
      await sql`INSERT INTO account_roles (account_id, role) VALUES (${player}::uuid, 'player')`;
      await sql`INSERT INTO player_states (player_id, version, state)
        VALUES (${player}::uuid, 3, '{"ships": [{"id": "ship-1", "name": "Alt"}]}')`;
      await sql`INSERT INTO inventory_containers
          (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
        VALUES (${container}::uuid, 'player', ${player}, 1000000000, 1000000000)`;
      await sql`INSERT INTO item_definitions (item_id, version, display_name, category,
          stack_limit, unit_weight_grams, unit_volume_cm3)
        VALUES ('old-item', 1, 'Altes Teil', 'component', 100, 1, 1)`;
      await sql`INSERT INTO inventory_stacks
          (id, container_id, item_id, definition_version, quantity)
        VALUES (gen_random_uuid(), ${container}::uuid, 'old-item', 1, 7)`;
      await sql`INSERT INTO currencies (currency_code, display_name, currency_kind)
        VALUES ('OLD', 'Alt', 'galactic')`;
      await sql`INSERT INTO currency_accounts
          (id, owner_type, owner_id, currency_code, balance_minor_units)
        VALUES (${wallet}::uuid, 'player', ${player}, 'OLD', 12345)`;

      await runMigrations(url.href);
      // A second start with the same version changes nothing.
      await runMigrations(url.href);
      const [kept] = await sql`SELECT account.player_name, state.version, stack.quantity::int,
          wallet.balance_minor_units::text AS balance, state.state->'ships'->0->>'name' AS ship
        FROM accounts account JOIN player_states state ON state.player_id = account.id
        JOIN inventory_containers container ON container.owner_id = account.id::text
        JOIN inventory_stacks stack ON stack.container_id = container.id
        JOIN currency_accounts wallet ON wallet.owner_id = account.id::text`;
      expect(kept).toEqual({
        player_name: "Altspieler",
        version: 3,
        quantity: 7,
        balance: "12345",
        ship: "Alt",
      });
      expect(Object.values(await inspectDatabase(sql)).every((entry) => entry === 0)).toBe(true);
      const [applied] = await sql`SELECT count(*)::int AS count FROM drizzle.__drizzle_migrations`;
      expect(applied!.count).toBe(
        readdirSync("migrations").filter((file) => file.endsWith(".sql")).length,
      );
    } finally {
      await sql.end();
      rmSync(folder, { recursive: true });
      await root.unsafe("DROP DATABASE " + name + " WITH (FORCE)");
      await root.end();
    }
  });
});

import { randomUUID } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { AdminService } from "../src/server/admin/service.js";
import { createApplication } from "../src/server/app.js";
import type { CraftingService } from "../src/server/crafting/service.js";
import { dueWorkConfig, eachDue } from "../src/server/dueWork.js";
import type { TravelService } from "../src/server/navigation/travel.js";
import { runMigrations } from "../src/server/persistence/migrate.js";
import type { PersonalShipService } from "../src/server/ships/service.js";

const databaseUrl = process.env.DATABASE_URL;

describe.skipIf(!databaseUrl)("due work", () => {
  const root = databaseUrl ? postgres(databaseUrl, { max: 1 }) : null;
  const databaseName = "due_" + randomUUID().replaceAll("-", "");
  let sql: Sql;
  let url: string;
  const processes: Array<ReturnType<typeof createApplication>> = [];

  /** A server of its own on the same database, like a second process. */
  async function start() {
    const app = createApplication({
      host: "127.0.0.1",
      port: 0,
      nodeEnv: "test",
      shutdownTimeoutMs: 500,
      jobConcurrency: 1,
      databaseUrl: url,
      random: () => 0.9999,
    });
    await app.listen();
    processes.push(app);
    return app;
  }
  /** Ore is on its way into a plate and should have been finished an hour ago. */
  async function overdueJob(app: ReturnType<typeof createApplication>) {
    const playerId = randomUUID();
    const { id: shipId } = await app.modules
      .resolve<PersonalShipService>("ships.personal")
      .get(playerId);
    const crafting = app.modules.resolve<CraftingService>("crafting.service");
    await crafting.overview(playerId);
    const id = randomUUID();
    await sql`INSERT INTO crafting_jobs (id, idempotency_key, player_id, ship_id, recipe_id, place,
        item_id, quantity, started_at, finishes_at, results)
      VALUES (${id}::uuid, ${id}, ${playerId}, ${shipId}, 'metal-plate', 'station',
        'component.metal-plate', 2, now() - interval '2 hours', now() - interval '1 hour',
        '[{"itemId":"component.metal-plate","quantity":2}]')`;
    return id;
  }
  const plates = async (jobId: string) => {
    const [row] = await sql<Array<{ delivered: number; status: string; stored: number }>>`
      SELECT job.delivered, job.status, (SELECT coalesce(sum(stack.quantity), 0)::int
          FROM inventory_stacks stack JOIN inventory_containers hold
            ON hold.id = stack.container_id
          WHERE hold.owner_id = job.ship_id AND stack.item_id = job.item_id) AS stored
      FROM crafting_jobs job WHERE job.id = ${jobId}::uuid`;
    return row!;
  };

  beforeAll(async () => {
    if (!databaseUrl || !root) throw new Error("DATABASE_URL is required");
    await root.unsafe("CREATE DATABASE " + databaseName);
    const target = new URL(databaseUrl);
    target.pathname = "/" + databaseName;
    url = target.href;
    await runMigrations(url);
    sql = postgres(url, { max: 3 });
  });
  beforeEach(() => sql`DELETE FROM failed_work`.then(() => undefined));
  afterAll(async () => {
    for (const app of processes) await app.close().catch(() => undefined);
    await sql?.end({ timeout: 5 });
    await root?.unsafe("DROP DATABASE IF EXISTS " + databaseName + " WITH (FORCE)");
    await root?.end({ timeout: 5 });
  });

  it("sets a failing entry aside and goes on with the others", async () => {
    let broken = true;
    const done: string[] = [];
    const run = () =>
      eachDue(sql, "test", ["a", "bad", "c"], String, async (entry) => {
        if (entry === "bad" && broken) throw new Error("secret of a player");
        done.push(entry);
      });
    await run();
    expect(done).toEqual(["a", "c"]);
    const entry = async () =>
      (
        await sql<Array<{ attempts: number; details: object; wait: number | null }>>`
        SELECT attempts, details, extract(epoch FROM retry_at - now())::float8 AS wait
        FROM failed_work WHERE job = 'test' AND item_id = 'bad'`
      )[0];
    expect(await entry()).toMatchObject({ attempts: 1, details: { error: "Error" } });
    expect(JSON.stringify(await entry())).not.toContain("secret");
    // It waits for its next attempt, and longer after each one.
    done.length = 0;
    broken = false;
    await run();
    expect(done).toEqual(["a", "c"]);
    broken = true;
    const due = () => sql`UPDATE failed_work SET retry_at = now() WHERE retry_at IS NOT NULL`;
    await due();
    await run();
    const second = (await entry())!;
    expect(second.attempts).toBe(2);
    expect(second.wait).toBeGreaterThan(dueWorkConfig.firstRetrySeconds + 1);
    for (let attempt = 2; attempt < dueWorkConfig.attempts; attempt += 1) {
      await due();
      await run();
    }
    expect(await entry()).toMatchObject({ attempts: dueWorkConfig.attempts, wait: null });
    broken = false;
    await due();
    done.length = 0;
    await run();
    expect(done).toEqual(["a", "c"]);
  });

  it("tells a player about an error and stores nothing", async () => {
    const work = eachDue(sql, null, ["bad"], String, async () => {
      throw new Error("broken");
    });
    await expect(work).rejects.toThrow("broken");
    expect(await sql`SELECT 1 FROM failed_work`).toHaveLength(0);
  });

  it("is repeated by an administrator with a trace", async () => {
    const app = await start();
    const admin = app.modules.resolve<AdminService>("admin.service");
    const actor = randomUUID();
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${actor}::uuid, 'due@example.invalid', 'DueAdmin', 'x', 'active', now())`;
    await sql`INSERT INTO failed_work (job, item_id, attempts, details, retry_at)
      VALUES ('test', 'stuck', 10, '{"error":"Error"}', NULL)`;
    expect((await admin.status()).failedWork).toMatchObject([
      { job: "test", itemId: "stuck", attempts: 10, retryAt: null },
    ]);
    await admin.retryWork(actor, "test", "stuck", "Ursache behoben");
    const done: string[] = [];
    await eachDue(sql, "test", ["stuck"], String, async (entry) => void done.push(entry));
    expect(done).toEqual(["stuck"]);
    expect((await admin.status()).failedWork).toEqual([]);
    await expect(admin.retryWork(actor, "test", "stuck", "Noch einmal")).rejects.toMatchObject({
      code: "WORK_NOT_FOUND",
    });
    expect(await sql`SELECT 1 FROM audit_events WHERE action = 'work.retried'`).toHaveLength(1);
  });

  it("happens once when several processes share the database", async () => {
    const [first, second] = [await start(), await start()];
    const jobs = await Promise.all([overdueJob(first), overdueJob(second), overdueJob(first)]);
    const settle = (app: ReturnType<typeof createApplication>) =>
      app.modules.resolve<CraftingService>("crafting.service").settle();
    await Promise.all([settle(first), settle(second), settle(first), settle(second)]);
    for (const job of jobs) {
      expect(await plates(job)).toEqual({ delivered: 2, status: "finished", stored: 2 });
    }
    const travel = (app: ReturnType<typeof createApplication>) =>
      app.modules.resolve<TravelService>("navigation.travel").settleArrivals();
    await Promise.all([travel(first), travel(second)]);
    expect(await sql`SELECT 1 FROM failed_work`).toHaveLength(0);
  });

  it("is taken over after the crash of a process in the middle of it", async () => {
    const [crashing, other] = [await start(), await start()];
    const job = await overdueJob(crashing);
    let interrupted: Promise<unknown> = Promise.resolve();
    // The process waits for this lock inside its transaction when its connections break.
    await sql.begin(async (tx) => {
      await tx`SELECT 1 FROM crafting_jobs WHERE id = ${job}::uuid FOR UPDATE`;
      interrupted = crashing.modules
        .resolve<CraftingService>("crafting.service")
        .settle()
        .catch(() => undefined);
      await expect
        .poll(
          async () =>
            (
              await sql`SELECT pg_terminate_backend(pid) FROM pg_stat_activity
              WHERE datname = ${databaseName} AND wait_event_type = 'Lock'`
            ).length,
        )
        .toBeGreaterThan(0);
    });
    await interrupted;
    expect(await plates(job)).toMatchObject({ delivered: 0, status: "running" });
    // The entry was set aside for a moment, because nobody knows what went wrong.
    await sql`UPDATE failed_work SET retry_at = now()`;
    await other.modules.resolve<CraftingService>("crafting.service").settle();
    expect(await plates(job)).toEqual({ delivered: 2, status: "finished", stored: 2 });
  });
});

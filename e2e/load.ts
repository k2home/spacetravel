import { createHash, randomUUID } from "node:crypto";
import { parseArgs } from "node:util";
import postgres from "postgres";
import { WebSocket } from "ws";
import { randomToken, tokenHash } from "../src/server/accounts/crypto.js";
import { inspectDatabase } from "../src/server/persistence/diagnostics.js";
import { addresses, databases, databaseUrl, freshDatabase, startServer } from "./environment.js";

/**
 * Plays with many simulated players at once against the built server, see docs/testing.md. Galaxy,
 * players and their decisions follow from a fixed seed. Only the timing differs between runs.
 */
const { values } = parseArgs({
  options: {
    players: { type: "string", default: "50" },
    seconds: { type: "string", default: "30" },
    // Shared test machines vary too much to judge milliseconds.
    relaxed: { type: "boolean", default: false },
  },
});
const players = Number(values.players);
const seconds = Number(values.seconds);
/** The targets of the roadmap, section 20. */
const targets = values.relaxed ? { p95Ms: 1_500, p99Ms: 5_000 } : { p95Ms: 250, p99Ms: 1_000 };

/** Repeatable chance between 0 and 1. */
function chance(seed: string): () => number {
  let step = 0;
  return () => createHash("sha256").update(`${seed}:${step++}`).digest().readUInt32BE(0) / 2 ** 32;
}

type Sample = { name: string; ms: number; status: number };
const samples: Sample[] = [];
let hints = 0;

type Place = { systemId: string; sector: { x: number; y: number; z: number } };
type Travel = { ships: Array<{ shipId: string; location: Place; trip: object | null }> };
type Preview = {
  graphRevision: string;
  options: Array<{ speedFactor: number; reachable?: boolean }>;
};
type Market = {
  containers: Array<{ id: string; ownerType: string }>;
  stations: Array<{
    id: string;
    region: { goods: Array<{ itemId: string; available: number }> } | null;
  }>;
};
type Sector = { sector: { systems: Array<{ id: string }> } };

/** Members of one crew, so that several players work on the same data at once. */
const crewSize = 5;

/** What a page loads when it is opened. */
const pages = [
  ["/api/ships", "/api/shipyard", "/api/mining", "/api/crafting"],
  ["/api/inventory", "/api/market", "/api/trades"],
  ["/api/missions", "/api/incidents", "/api/factions"],
  ["/api/social", "/api/social/messages"],
  ["/api/bases", "/api/crew", "/api/exploration/log"],
  ["/api/crew/ships", "/api/crew/operations", "/api/social/messages?with=crew"],
  ["/api/crew/development", "/api/crew/planning", "/api/crew/defense"],
  ["/api/navigation", "/api/world/events/recent?limit=50", "/api/notifications?limit=20"],
];

async function play(index: number, session: string, until: number): Promise<void> {
  const random = chance("player-" + index);
  const cookie = "st_session=" + session;
  const csrf = tokenHash("spacetravel-csrf-v1:" + session);
  const socket = new WebSocket(addresses.load.replace("http", "ws") + "/api/live", {
    headers: { cookie, origin: addresses.load },
  });
  socket.on("message", () => (hints += 1));
  socket.on("error", (error) => samples.push({ name: "live " + error.message, ms: 0, status: 0 }));

  async function call<T>(path: string, body?: object): Promise<T | null> {
    const started = performance.now();
    const response = await fetch(addresses.load + path, {
      method: body ? "POST" : "GET",
      headers: { cookie, "content-type": "application/json", "x-csrf-token": csrf },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const result = (await response.json()) as T;
    const name = (body ? "POST " : "GET ") + path.split("?")[0]!;
    samples.push({ name, ms: performance.now() - started, status: response.status });
    return response.ok ? result : null;
  }
  // The first player of each group founds a crew, the others apply until they are members.
  const crewName = "Crew " + Math.floor(index / crewSize);
  type Crew = { crew: { requests: Array<{ playerId: string }> } | null };
  if (index % crewSize === 0) await call("/api/crew/found", { name: crewName, emblem: "star" });
  async function gather(): Promise<void> {
    const own = await call<Crew>("/api/crew");
    if (index % crewSize === 0) {
      for (const { playerId } of own?.crew?.requests ?? []) {
        await call("/api/crew/invite", { playerId });
      }
    } else if (own && !own.crew) {
      const query = "/api/crews?name=" + encodeURIComponent(crewName);
      const found = await call<{ crews: Array<{ id: string; name: string }> }>(query);
      const crew = found?.crews.find((entry) => entry.name === crewName);
      if (crew) await call("/api/crew/apply", { crewId: crew.id });
    }
  }
  // Not everybody opens the game in the same second.
  await new Promise((resolve) => setTimeout(resolve, random() * 5_000));
  const commands: Array<() => Promise<unknown>> = [
    gather,
    () => call("/api/crew/deposit", { id: randomUUID(), amountMinorUnits: "100" }),
    () => call("/api/social/messages", { id: randomUUID(), text: "Hallo von " + index }),
    async () => {
      const market = await call<Market>("/api/market");
      const station = market?.stations.find((entry) => entry.region);
      const hold = market?.containers.find((entry) => entry.ownerType === "ship");
      const goods = station?.region?.goods.filter((entry) => entry.available > 0) ?? [];
      const item = goods[Math.floor(random() * goods.length)];
      if (!station || !hold || !item) return;
      await call("/api/market/station-purchase", {
        stationId: station.id,
        containerId: hold.id,
        itemId: item.itemId,
        quantity: 1,
        idempotencyKey: randomUUID(),
      });
    },
    async () => {
      const ship = (await call<Travel>("/api/navigation"))?.ships.find((entry) => !entry.trip);
      if (!ship) return;
      await call("/api/navigation/refuel", { shipId: ship.shipId });
      const { x, y, z } = ship.location.sector;
      const near = await call<Sector>(`/api/world/sectors/preview?x=${x}&y=${y}&z=${z}`);
      const systems = near?.sector.systems.filter((entry) => entry.id !== ship.location.systemId);
      const target = systems?.[Math.floor(random() * systems.length)];
      if (!target) return;
      const place = { shipId: ship.shipId, x, y, z, systemId: target.id };
      const query = new URLSearchParams(
        Object.entries(place).map(([key, value]) => [key, String(value)]),
      );
      const preview = await call<Preview>("/api/navigation/preview?" + query.toString());
      const speed = preview?.options.find((option) => option.reachable !== false);
      if (!preview || !speed) return;
      await call("/api/navigation/start", {
        ...place,
        speedFactor: speed.speedFactor,
        graphRevision: preview.graphRevision,
        idempotencyKey: randomUUID(),
      });
    },
  ];
  await gather();
  while (Date.now() < until) {
    // The browser asks for all parts of a page at once.
    await Promise.all(pages[Math.floor(random() * pages.length)]!.map((path) => call(path)));
    if (random() < 0.5) await commands[Math.floor(random() * commands.length)]!();
    await new Promise((resolve) => setTimeout(resolve, 1_000 + random() * 4_000));
  }
  socket.close();
}

const percentile = (list: number[], share: number) =>
  Math.round(list[Math.min(list.length - 1, Math.floor(list.length * share))] ?? 0);

await freshDatabase(databases.load);
const sql = postgres(databaseUrl(databases.load), { max: 4 });
const sessions = await Promise.all(
  Array.from({ length: players }, async (_, index) => {
    const id = randomUUID();
    const session = randomToken();
    const name = "Pilot" + index;
    await sql`INSERT INTO accounts (id, email, player_name, password_hash, status, email_verified_at)
      VALUES (${id}::uuid, ${name + "@example.invalid"}, ${name}, 'x', 'active', now())`;
    await sql`INSERT INTO account_roles (account_id, role) VALUES (${id}::uuid, 'player')`;
    await sql`INSERT INTO account_sessions (id, account_id, token_hash, csrf_hash, created_at,
        last_seen_at, expires_at)
      VALUES (gen_random_uuid(), ${id}::uuid, ${tokenHash(session)},
        ${tokenHash(tokenHash("spacetravel-csrf-v1:" + session))}, now(), now(),
        now() + interval '1 day')`;
    return session;
  }),
);
const server = startServer(databases.load, addresses.load);
let failed = false;
try {
  for (let attempt = 0; ; attempt += 1) {
    const ready = await fetch(addresses.load + "/ready").catch(() => null);
    if (ready?.ok) break;
    if (attempt > 100) throw new Error("The server did not start");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const until = Date.now() + seconds * 1_000;
  await Promise.all(sessions.map((session, index) => play(index, session, until)));

  const rows = [...new Set(samples.map((sample) => sample.name))].sort().map((name) => {
    const own = samples.filter((sample) => sample.name === name);
    const times = own.map((sample) => sample.ms).sort((a, b) => a - b);
    return {
      name,
      count: own.length,
      p50: percentile(times, 0.5),
      p95: percentile(times, 0.95),
      max: percentile(times, 1),
      rejected: own.filter((sample) => sample.status >= 400 && sample.status < 500).length,
    };
  });
  console.table(rows);
  const times = samples.map((sample) => sample.ms).sort((a, b) => a - b);
  const problems = {
    p95: percentile(times, 0.95) > targets.p95Ms,
    p99: percentile(times, 0.99) > targets.p99Ms,
    errors: samples.some((sample) => sample.status === 0 || sample.status >= 500),
    limited: samples.some((sample) => sample.status === 429),
    damaged: Object.values(await inspectDatabase(sql)).some((count) => count > 0),
    silent: hints === 0,
  };
  console.log(
    `${players} players, ${seconds} s, ${samples.length} requests ` +
      `(${Math.round(samples.length / seconds)}/s), ${hints} live hints, ` +
      `p50 ${percentile(times, 0.5)} ms, p95 ${percentile(times, 0.95)} ms, ` +
      `p99 ${percentile(times, 0.99)} ms, ` +
      `${samples.filter((sample) => sample.status === 429).length} limited, ` +
      `${samples.filter((sample) => sample.status >= 500).length} errors`,
  );
  const names = Object.entries(problems).flatMap(([name, found]) => (found ? [name] : []));
  failed = names.length > 0;
  console.log(failed ? "Failed: " + names.join(", ") : "All targets met");
} finally {
  server.kill("SIGTERM");
  await sql.end();
}
process.exitCode = failed ? 1 : 0;

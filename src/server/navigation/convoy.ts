import type { TransactionSql } from "postgres";

/**
 * Ships of a fleet share a convoy id while they travel together. Every function needs the row of
 * the player to be locked, because convoys only change while nobody else moves these ships.
 */
interface ConvoyTrip {
  id: string;
  ship_id: string;
  status: "running" | "paused";
  halted: boolean;
  started_at: Date | string;
  arrives_at: Date | string;
  paused_at: Date | string;
}

/** Continues at the same position. `factor` stretches the rest after damage to the drive. */
export async function resumeTrips(
  tx: TransactionSql,
  trips: ReadonlyArray<Pick<ConvoyTrip, "id" | "started_at" | "arrives_at" | "paused_at">>,
  now: Date,
  factor = 1,
): Promise<void> {
  const [first] = trips;
  if (!first) return;
  const started = new Date(first.started_at).getTime();
  const total = Math.max(1, new Date(first.arrives_at).getTime() - started);
  const progress = Math.min(1, (new Date(first.paused_at).getTime() - started) / total);
  const duration = total * factor;
  await tx`UPDATE ship_trips SET status = 'running', paused_at = NULL, halted = false,
    departed_at = COALESCE(departed_at, started_at),
    started_at = ${new Date(now.getTime() - progress * duration).toISOString()},
    arrives_at = ${new Date(now.getTime() + (1 - progress) * duration).toISOString()}
    WHERE id = ANY(${trips.map((trip) => trip.id)}::uuid[])`;
  // What still lies ahead keeps its place on the route.
  const begin = now.getTime() - progress * duration;
  const ids = trips.map((trip) => trip.id);
  const moved = (column: TransactionSqlFragment) => tx`${new Date(begin).toISOString()}::timestamptz
    + (${column} - ${new Date(started).toISOString()}::timestamptz) * ${factor}::float8`;
  await tx`UPDATE ship_encounters SET starts_at = ${moved(tx`starts_at`)}
    WHERE trip_id = ANY(${ids}::uuid[]) AND status = 'pending'`;
  await tx`UPDATE trip_events SET happens_at = ${moved(tx`happens_at`)}
    WHERE trip_id = ANY(${ids}::uuid[]) AND status = 'planned'`;
}

type TransactionSqlFragment = ReturnType<TransactionSql>;

export function lockConvoy(tx: TransactionSql, convoyId: string) {
  return tx<ConvoyTrip[]>`SELECT * FROM ship_trips
    WHERE convoy_id = ${convoyId}::uuid AND status IN ('running', 'paused')
    ORDER BY id FOR UPDATE`;
}

/** What lies ahead of leaving ships happens to the rest of the convoy instead. */
export async function passOnEvents(
  tx: TransactionSql,
  leavingTripIds: readonly string[],
  remaining: Pick<ConvoyTrip, "id" | "ship_id"> | undefined,
): Promise<void> {
  if (remaining) {
    await tx`UPDATE ship_encounters SET trip_id = ${remaining.id}::uuid,
      ship_id = ${remaining.ship_id}
      WHERE trip_id = ANY(${leavingTripIds}::uuid[]) AND status = 'pending'`;
    await tx`UPDATE trip_events SET trip_id = ${remaining.id}::uuid
      WHERE trip_id = ANY(${leavingTripIds}::uuid[]) AND status IN ('planned', 'waiting')`;
  } else {
    await tx`DELETE FROM ship_encounters
      WHERE trip_id = ANY(${leavingTripIds}::uuid[]) AND status = 'pending'`;
    await dropEvents(tx, leavingTripIds);
  }
}

export async function dropEvents(tx: TransactionSql, tripIds: readonly string[]): Promise<void> {
  await tx`UPDATE trip_events SET status = 'skipped'
    WHERE trip_id = ANY(${tripIds}::uuid[]) AND status IN ('planned', 'waiting')`;
}

/**
 * The ship travels on alone. A fight stays with the attacked ship, the others continue. Without
 * `keepStops` the journey ends at the next stop, because nobody commands the ship any more.
 */
export async function leaveConvoy(
  tx: TransactionSql,
  shipId: string,
  now: Date,
  keepStops: boolean,
): Promise<void> {
  const [trip] = await tx<Array<ConvoyTrip & { convoy_id: string | null }>>`SELECT * FROM ship_trips
    WHERE ship_id = ${shipId} AND status IN ('running', 'paused')`;
  if (!trip) return;
  const others = trip.convoy_id
    ? (await lockConvoy(tx, trip.convoy_id)).filter((entry) => entry.id !== trip.id)
    : [];
  const [fight] = await tx`SELECT 1 FROM ship_encounters
    WHERE trip_id = ${trip.id}::uuid AND status = 'waiting'`;
  if (others.length > 0) await passOnEvents(tx, [trip.id], others[0]);
  else if (!keepStops) await dropEvents(tx, [trip.id]);
  await tx`UPDATE ship_trips SET convoy_id = NULL, fleet_id = NULL,
    stops = ${keepStops ? tx`stops` : tx`'[]'::jsonb`} WHERE id = ${trip.id}::uuid`;
  if (trip.status !== "paused") return;
  if (fight) {
    await resumeTrips(tx, others, now);
  } else if (!trip.halted || !keepStops) {
    await resumeTrips(tx, [trip], now);
  }
}

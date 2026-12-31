import type { TransactionSql } from "postgres";
import type { SystemLocation } from "../navigation/travel.js";

export type BaseNotice =
  | "claim.completed"
  | "claim.failed"
  | "construction.finished"
  | "production.finished"
  | "base.alarm"
  | "base.raid.announced"
  | "base.raid.won"
  | "base.raid.lost";

/** Tells the owner of a planet, or all members of the crew that owns it. */
export async function notifyOwner(
  tx: TransactionSql,
  claim: {
    readonly owner_type: "player" | "crew";
    readonly owner_id: string;
    readonly system_id: string;
    readonly location: SystemLocation;
    readonly orbital_index: number;
    readonly moon_index: number | null;
  },
  type: BaseNotice,
  key: string,
  at: Date,
  details: Record<string, string | number> = {},
): Promise<void> {
  const receivers =
    claim.owner_type === "player"
      ? [claim.owner_id]
      : (
          await tx<Array<{ player_id: string }>>`SELECT player_id::text FROM crew_members
            WHERE crew_id = ${claim.owner_id}::uuid ORDER BY player_id`
        ).map((member) => member.player_id);
  const payload = {
    systemId: claim.system_id,
    systemName: claim.location.name,
    sector: claim.location.sector,
    orbit: claim.orbital_index + 1,
    ...(claim.moon_index === null ? {} : { moon: claim.moon_index + 1 }),
    ...details,
  };
  for (const receiver of receivers) {
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${receiver}, ${type}, ${JSON.stringify(payload)}::text::jsonb,
        ${`${type}:${key}:${receiver}`}, ${at.toISOString()})
      ON CONFLICT (idempotency_key) DO NOTHING`;
  }
}

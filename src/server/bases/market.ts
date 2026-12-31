import type { TransactionSql } from "postgres";
import type { SystemLocation } from "../navigation/travel.js";
import { baseMarketConfig } from "./rules.js";

/**
 * Opens the public market of a base. It has the id of the trade module. As soon as the module is
 * gone, a trigger of the database closes it, whoever removed it.
 */
export async function openBaseMarket(
  tx: TransactionSql,
  claim: {
    readonly owner_type: "player" | "crew";
    readonly owner_id: string;
    readonly location: SystemLocation;
  },
  base: { readonly name: string; readonly site_kind: "surface" | "orbital" },
  moduleId: string,
): Promise<void> {
  const { systemId } = claim.location;
  await tx`INSERT INTO stations (id, system_id, name, station_type, operator_type, operator_id, status)
    VALUES (${moduleId}::uuid, ${systemId}, ${await marketName(tx, systemId, base.name, moduleId)},
      ${base.site_kind === "orbital" ? "orbital" : "planetary"}, ${claim.owner_type},
      ${claim.owner_id}, 'operational')
    ON CONFLICT (id) DO NOTHING`;
  const configuration = JSON.stringify({ feeBasisPoints: baseMarketConfig.feeBasisPoints });
  await tx`INSERT INTO station_services (station_id, service_type, enabled, configuration)
    VALUES (${moduleId}::uuid, 'trade', true, ${configuration}::text::jsonb)
    ON CONFLICT (station_id, service_type) DO NOTHING`;
}

export async function renameBaseMarket(
  tx: TransactionSql,
  systemId: string,
  baseId: string,
  baseName: string,
): Promise<void> {
  const [station] = await tx<Array<{ id: string }>>`SELECT station.id FROM stations station
    JOIN base_modules module ON module.id = station.id
    WHERE module.base_id = ${baseId}::uuid FOR UPDATE OF station`;
  if (!station) return;
  await tx`UPDATE stations SET updated_at = now(),
    name = ${await marketName(tx, systemId, baseName, station.id)} WHERE id = ${station.id}::uuid`;
}

/** Names are unique in a system. The first word keeps the names of other stations free. */
async function marketName(tx: TransactionSql, systemId: string, baseName: string, id: string) {
  const name = "Markt " + baseName;
  const [taken] = await tx`SELECT 1 FROM stations
    WHERE system_id = ${systemId} AND name = ${name} AND id <> ${id}::uuid`;
  return taken ? `${name} (${id.slice(0, 8)})` : name;
}

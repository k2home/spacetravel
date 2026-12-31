import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { CrewRight } from "./service.js";

/** Works with every transaction, for parts of the game that do not know the crew service. */
export async function hasCrewRight(
  tx: Sql | TransactionSql,
  crewId: string,
  playerId: string,
  right: CrewRight,
): Promise<boolean> {
  const [row] = await tx`SELECT 1 FROM crew_members member
    JOIN crews crew ON crew.id = member.crew_id
    WHERE member.player_id = ${playerId}::uuid AND member.crew_id = ${crewId}::uuid
      AND (crew.leader_id = member.player_id
        OR EXISTS (SELECT 1 FROM crew_positions position
          WHERE position.crew_id = crew.id AND ${right} = ANY(position.rights)
            AND (position.id = member.rank_id OR EXISTS (SELECT 1 FROM crew_member_roles role
              WHERE role.player_id = member.player_id AND role.role_id = position.id)))
        OR EXISTS (SELECT 1 FROM crew_deputies deputy
          WHERE deputy.player_id = member.player_id AND deputy.crew_id = crew.id
            AND ${right} = ANY(deputy.rights) AND deputy.ends_at > now()))`;
  return Boolean(row);
}

/** The crew that owns the hold, or null for every other storage. */
export async function crewOfHold(
  tx: Sql | TransactionSql,
  containerId: string,
): Promise<string | null> {
  const [row] = await tx<Array<{ crew_id: string }>>`SELECT ship.crew_id
    FROM inventory_containers container JOIN crew_ships ship ON ship.ship_id = container.owner_id
    WHERE container.id = ${containerId}::uuid AND container.owner_type = 'ship'`;
  return row?.crew_id ?? null;
}

export const crewCargo = () =>
  new AppError("The cargo of this ship belongs to the crew", 403, "CREW_CARGO");

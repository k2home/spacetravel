import type { Sql } from "postgres";
import { AppError } from "../errors.js";
import { toLocation, type SystemLocation } from "../navigation/space.js";
import type { SectorCoordinates } from "./generator.js";
import type { GalaxyWorldService } from "./service.js";

export const bookmarkConfig = { maxPerPlayer: 200, maxNoteLength: 500 } as const;

export interface BookmarkView {
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SectorCoordinates;
  readonly note: string;
  readonly shared: boolean;
  /** Name of the crew mate who shares it, null for the own entries. */
  readonly owner: string | null;
}

/** Systems that players remember, each with a note. The crew can read shared ones. */
export class BookmarkService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async list(playerId: string): Promise<{ hasCrew: boolean; bookmarks: BookmarkView[] }> {
    const [crew] = await this.sql`SELECT 1 FROM crew_members
      WHERE player_id = ${playerId}::uuid`;
    const rows = await this.sql<
      Array<{
        system_id: string;
        location: SystemLocation;
        note: string;
        shared: boolean;
        owner: string | null;
      }>
    >`SELECT entry.system_id, entry.location, entry.note, entry.shared,
        CASE WHEN entry.player_id = ${playerId}::uuid THEN NULL ELSE account.player_name END
          AS owner
      FROM system_bookmarks entry JOIN accounts account ON account.id = entry.player_id
      WHERE entry.player_id = ${playerId}::uuid OR (entry.shared AND entry.player_id IN
        (SELECT mate.player_id FROM crew_members mate JOIN crew_members own
          ON own.crew_id = mate.crew_id WHERE own.player_id = ${playerId}::uuid))
      ORDER BY entry.player_id <> ${playerId}::uuid, entry.updated_at DESC, entry.system_id`;
    return {
      hasCrew: crew !== undefined,
      bookmarks: rows.map(({ system_id: systemId, location, note, shared, owner }) => ({
        systemId,
        systemName: location.name,
        sector: location.sector,
        note,
        shared,
        owner,
      })),
    };
  }

  async save(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
    { note, shared }: { readonly note: string; readonly shared: boolean },
  ): Promise<void> {
    const text = note.trim();
    if (text.length > bookmarkConfig.maxNoteLength) {
      throw new AppError("The note is too long", 400, "VALIDATION_FAILED");
    }
    const location = JSON.stringify(toLocation(sector, this.galaxy.getSystem(sector, systemId)));
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM accounts WHERE id = ${playerId}::uuid FOR UPDATE`;
      const [others] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM system_bookmarks WHERE player_id = ${playerId}::uuid AND system_id <> ${systemId}`;
      if (others!.count >= bookmarkConfig.maxPerPlayer) {
        throw new AppError("Your list of systems is full", 409, "BOOKMARK_LIMIT");
      }
      await tx`INSERT INTO system_bookmarks
          (player_id, system_id, location, note, shared, updated_at)
        VALUES (${playerId}::uuid, ${systemId}, ${location}::text::jsonb, ${text}, ${shared},
          ${this.now().toISOString()})
        ON CONFLICT (player_id, system_id) DO UPDATE SET note = excluded.note,
          shared = excluded.shared, updated_at = excluded.updated_at`;
    });
  }

  async remove(playerId: string, systemId: string): Promise<void> {
    await this.sql`DELETE FROM system_bookmarks
      WHERE player_id = ${playerId}::uuid AND system_id = ${systemId}`;
  }
}

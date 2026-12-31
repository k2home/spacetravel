import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { AppError } from "../errors.js";
import type { ManagedShip, PersonalShipService, ShipClass } from "./service.js";
import type { ShipyardService } from "./shipyard.js";

export const loadoutConfig = { maxPerPlayer: 30 } as const;

export interface LoadoutView {
  readonly id: string;
  readonly name: string;
  readonly shipClass: ShipClass;
  readonly modules: ManagedShip["modules"];
}

/** Sets of modules that players save and use again for ships of the same class. */
export class LoadoutService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly shipyard: ShipyardService,
  ) {}

  async list(playerId: string): Promise<{ readonly loadouts: LoadoutView[] }> {
    const loadouts = await this.sql<LoadoutView[]>`
      SELECT id, name, ship_class AS "shipClass", modules FROM ship_loadouts
      WHERE player_id = ${playerId} ORDER BY name, id`;
    return { loadouts: [...loadouts] };
  }

  /** The same name replaces the older set. */
  async save(playerId: string, shipId: string, requestedName: string): Promise<void> {
    const name = requestedName.trim();
    if (name.length < 1 || name.length > 40 || /[\u0000-\u001f\u007f]/.test(name)) {
      throw new AppError("The name must contain 1 to 40 characters", 400, "INVALID_NAME");
    }
    const { ships } = await this.ships.overview(playerId);
    const ship = ships.find((entry) => entry.id === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    const modules = JSON.stringify(ship.modules);
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
      const [known] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM ship_loadouts WHERE player_id = ${playerId} AND name <> ${name}`;
      if (known!.count >= loadoutConfig.maxPerPlayer) {
        throw new AppError("Too many saved sets", 409, "LOADOUT_LIMIT");
      }
      await tx`INSERT INTO ship_loadouts (id, player_id, name, ship_class, modules)
        VALUES (${randomUUID()}::uuid, ${playerId}, ${name}, ${ship.class},
          ${modules}::text::jsonb)
        ON CONFLICT (player_id, name) DO UPDATE SET ship_class = EXCLUDED.ship_class,
          modules = EXCLUDED.modules, updated_at = now()`;
    });
  }

  async remove(playerId: string, id: string): Promise<void> {
    await this.sql`DELETE FROM ship_loadouts
      WHERE id = ${id}::uuid AND player_id = ${playerId}`;
  }

  async apply(playerId: string, shipId: string, id: string): Promise<void> {
    const loadout = (await this.list(playerId)).loadouts.find((entry) => entry.id === id);
    if (!loadout) throw new AppError("Saved set not found", 404, "LOADOUT_NOT_FOUND");
    const { ships } = await this.ships.overview(playerId);
    const ship = ships.find((entry) => entry.id === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    if (ship.class !== loadout.shipClass) {
      throw new AppError("The set belongs to another ship class", 409, "MODULE_INCOMPATIBLE");
    }
    await this.shipyard.applyModules(playerId, shipId, loadout.modules);
  }
}

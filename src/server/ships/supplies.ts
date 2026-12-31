import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { shipStatus } from "../combat/rules.js";
import { craftingConfig } from "../crafting/recipes.js";
import { lockPlayerShips, savePlayerShips } from "../crews/fleet.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { Fleet, ManagedShip, PersonalShipService } from "./service.js";
import { eachDue } from "../dueWork.js";

export type Supply = "repair-kit" | "fuel-cell";
export const supplies: readonly Supply[] = ["repair-kit", "fuel-cell"];
const itemOf = (supply: Supply) => "consumable." + supply;

/** Provisional values (roadmap section 23). */
export const supplyConfig = {
  hullPerKit: 40,
  /** A workshop aboard any ship of the group makes a repair kit this much better. */
  workshopFactor: 2,
  fuelPerCell: 25,
  /** With the rule of the fleet ships help themselves below these shares. */
  repairBelow: 0.6,
  refuelBelow: 0.25,
  /** Credits for one unit at a station. Making them is cheaper. */
  credits: { "repair-kit": 60, "fuel-cell": 20 } satisfies Record<Supply, number>,
  /** Largest amount of each kind that a ship keeps in stock. */
  maxStock: 10,
  sweepMs: 30_000,
} as const;

interface ShipPlace {
  ship_id: string;
  system_id: string;
  trip_status: "running" | "paused" | null;
  halted: boolean | null;
  convoy_id: string | null;
}

/** Repair kits and fuel cells. All ships of a fleet at one place share what is in their holds. */
export class SupplyService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly travel: TravelService,
    private readonly trade: TradeService,
  ) {}

  async overview(playerId: string) {
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    return {
      ships: ships.map((ship) => {
        const hold = containers.find(
          (entry) => entry.ownerType === "ship" && entry.ownerId === ship.id,
        );
        const count = (supply: Supply) =>
          (hold?.stacks ?? [])
            .filter((stack) => stack.itemId === itemOf(supply))
            .reduce((sum, stack) => sum + stack.quantity, 0);
        return {
          shipId: ship.id,
          repairKits: count("repair-kit"),
          fuelCells: count("fuel-cell"),
        };
      }),
    };
  }

  /** Uses one unit for a ship that does not move. It may come from another ship of its fleet. */
  async use(playerId: string, shipId: string, supply: Supply, key: string): Promise<void> {
    if (!supplies.includes(supply)) {
      throw new AppError("Invalid supply", 400, "VALIDATION_FAILED");
    }
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    const holdOf = (id: string) =>
      containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === id)?.id;
    await this.sql.begin(async (tx) => {
      const state = await lockPlayerShips(tx, playerId);
      const operationKey = `supply:${key}`;
      const [done] = await tx`SELECT 1 FROM inventory_operations
        WHERE idempotency_key = ${operationKey}`;
      if (done) return;
      const ship = state.ships.find((entry) => entry.id === shipId);
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const group = await this.group(tx, state.ships, (state.fleets ?? []) as Fleet[], shipId);
      const improved = this.improve(ship, supply, group);
      if (!improved) return;
      for (const donor of group) {
        const containerId = holdOf(donor.id);
        if (!containerId) continue;
        const taken = await this.inventory.take(tx, {
          containerId,
          actor: { type: "player", id: playerId },
          itemId: itemOf(supply),
          quantity: 1,
          operationKey,
          eventType: "supply.used",
          metadata: { shipId, donorId: donor.id },
        });
        if (!taken) continue;
        await savePlayerShips(
          tx,
          playerId,
          state,
          state.ships.map((entry) => (entry.id === shipId ? improved : entry)),
        );
        return;
      }
      throw new AppError("No such supplies aboard", 409, "INSUFFICIENT_ITEMS");
    });
  }

  /**
   * Buys what the rules of the fleets ask for. The player row has to be locked, and the ships have
   * to be at a station. Ships of a crew are left out, since nobody approved the expense.
   * Without enough money or room nothing happens.
   */
  async restock(tx: TransactionSql, playerId: string, shipIds: readonly string[]): Promise<void> {
    const state = await lockPlayerShips(tx, playerId);
    const fleets = (state.fleets ?? []) as Fleet[];
    const wanted = state.ships.flatMap((ship) => {
      const stock = fleets.find((fleet) => fleet.shipIds.includes(ship.id))?.rules?.restock ?? 0;
      return shipIds.includes(ship.id) && !ship.crewId && stock > 0 ? [{ id: ship.id, stock }] : [];
    });
    if (wanted.length === 0) return;
    const holds = await tx<
      Array<{ id: string; ship_id: string; item_id: string | null; count: number }>
    >`
      SELECT hold.id, hold.owner_id AS ship_id, stack.item_id,
        COALESCE(sum(stack.quantity), 0)::int AS count
      FROM inventory_containers hold
      LEFT JOIN inventory_stacks stack ON stack.container_id = hold.id
        AND stack.item_id = ANY(${supplies.map(itemOf)}::text[])
      WHERE hold.owner_type = 'ship' AND hold.owner_id = ANY(${wanted.map((entry) => entry.id)}::text[])
      GROUP BY hold.id, stack.item_id ORDER BY hold.id`;
    const missing = wanted.flatMap(({ id, stock }) =>
      supplies.flatMap((supply) => {
        const own = holds.filter((hold) => hold.ship_id === id);
        const have = own.find((hold) => hold.item_id === itemOf(supply))?.count ?? 0;
        return own[0] && have < stock
          ? [{ containerId: own[0].id, supply, quantity: stock - have }]
          : [];
      }),
    );
    if (missing.length === 0) return;
    const key = `restock:${randomUUID()}`;
    try {
      await tx.savepoint(async (step) => {
        let credits = 0;
        for (const [index, { containerId, supply, quantity }] of missing.entries()) {
          const bought = await this.inventory.addFitting(step, {
            containerId,
            actor: { type: "player", id: playerId },
            itemId: itemOf(supply),
            quantity,
            operationKey: `${key}:${index}`,
            eventType: "supply.bought",
            metadata: { supply },
          });
          credits += bought * supplyConfig.credits[supply];
        }
        if (credits > 0) {
          const amount =
            BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits);
          await this.trade.charge(step, playerId, amount.toString(), `${key}:price`);
        }
      });
    } catch (error) {
      if (!(error instanceof AppError)) throw error;
    }
  }

  /** Ships that stay at a station buy there as well. */
  private async restockDocked(): Promise<void> {
    const rows = await this.sql<
      Array<{ player_id: string; ship_id: string; location: SystemLocation }>
    >`
      SELECT position.player_id, position.ship_id, position.location
      FROM player_states player
      CROSS JOIN LATERAL jsonb_array_elements(player.state->'fleets') AS fleet
      JOIN ship_positions position ON fleet->'shipIds' ? position.ship_id
        AND position.player_id = player.player_id::text
      WHERE (fleet->'rules'->>'restock')::int > 0
        AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))
        AND EXISTS (SELECT 1 FROM unnest(${supplies.map(itemOf)}::text[]) AS item
          WHERE (fleet->'rules'->>'restock')::int > (SELECT COALESCE(sum(stack.quantity), 0)
            FROM inventory_containers hold JOIN inventory_stacks stack
              ON stack.container_id = hold.id AND stack.item_id = item
            WHERE hold.owner_type = 'ship' AND hold.owner_id = position.ship_id))
      ORDER BY position.player_id, position.ship_id`;
    const docked = rows.filter((row) => this.travel.isInhabited(row.location));
    const players = [...new Set(docked.map((row) => row.player_id))];
    await eachDue(this.sql, "fleet-restock", players, String, async (playerId) => {
      const entries = docked.filter((row) => row.player_id === playerId);
      await this.sql.begin(async (tx) => {
        await lockPlayerShips(tx, playerId);
        const present = new Set<string>();
        for (const systemId of new Set(entries.map((entry) => entry.location.systemId))) {
          for (const id of await this.travel.shipsInSystem(tx, playerId, systemId)) present.add(id);
        }
        await this.restock(
          tx,
          playerId,
          entries.map((entry) => entry.ship_id).filter((id) => present.has(id)),
        );
      });
    });
  }

  /** Helps ships of fleets whose rules allow it. */
  async settle(): Promise<void> {
    await this.restockDocked();
    const players = await this.sql<Array<{ id: string; ships: ManagedShip[]; fleets: Fleet[] }>>`
      SELECT player_id AS id, state->'ships' AS ships, state->'fleets' AS fleets FROM player_states
      WHERE state->'fleets' @> '[{"rules":{"useSupplies":true}}]'::jsonb`;
    await eachDue(
      this.sql,
      "fleet-supplies",
      players,
      ({ id }) => id,
      async ({ id, ships, fleets }) => {
        const helped = fleets
          .filter((fleet) => fleet.rules?.useSupplies)
          .flatMap((fleet) => ships.filter((ship) => fleet.shipIds.includes(ship.id)));
        for (const ship of helped) {
          const needed: Supply[] = [];
          if (ship.hull < ship.maxHull * supplyConfig.repairBelow) needed.push("repair-kit");
          if (ship.fuel < ship.maxFuel * supplyConfig.refuelBelow) needed.push("fuel-cell");
          for (const supply of needed) {
            try {
              await this.use(id, ship.id, supply, randomUUID());
            } catch (error) {
              // Nothing left, or the ship is on its way. The next round tries again.
              if (!(error instanceof AppError)) throw error;
            }
          }
        }
      },
    );
  }

  /** The changed ship, or null if it needs nothing. */
  private improve(
    ship: ManagedShip,
    supply: Supply,
    group: readonly ManagedShip[],
  ): ManagedShip | null {
    if (supply === "fuel-cell") {
      if (ship.fuel >= ship.maxFuel) return null;
      return { ...ship, fuel: Math.min(ship.maxFuel, ship.fuel + supplyConfig.fuelPerCell) };
    }
    if (ship.hull >= ship.maxHull && ship.damageZones.length === 0) return null;
    const workshop = group.some((entry) =>
      Object.values(entry.modules).includes(craftingConfig.workshopModuleId),
    );
    const hull = supplyConfig.hullPerKit * (workshop ? supplyConfig.workshopFactor : 1);
    const repaired = {
      ...ship,
      hull: Math.min(ship.maxHull, ship.hull + hull),
      damageZones: ship.damageZones.slice(1),
    };
    return { ...repaired, status: shipStatus(repaired) };
  }

  /** The ship itself, then the others of its fleet at the same place. */
  private async group(
    tx: TransactionSql,
    ships: readonly ManagedShip[],
    fleets: readonly Fleet[],
    shipId: string,
  ): Promise<ManagedShip[]> {
    const members = fleets.find((fleet) => fleet.shipIds.includes(shipId))?.shipIds.slice() ?? [
      shipId,
    ];
    const places = await tx<ShipPlace[]>`SELECT position.ship_id,
        position.location->>'systemId' AS system_id, trip.status AS trip_status, trip.halted,
        trip.convoy_id
      FROM ship_positions position LEFT JOIN ship_trips trip
        ON trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused')
      WHERE position.ship_id = ANY(${members}::text[])`;
    const own = places.find((entry) => entry.ship_id === shipId);
    if (!own) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    if (own.trip_status !== null && !own.halted) {
      throw new AppError("The ship is travelling", 409, "SHIP_IN_TRANSIT");
    }
    const together = places.filter(
      (entry) =>
        entry.ship_id === shipId ||
        (own.trip_status === null
          ? entry.trip_status === null && entry.system_id === own.system_id
          : own.convoy_id !== null && entry.convoy_id === own.convoy_id),
    );
    return ships
      .filter((ship) => together.some((entry) => entry.ship_id === ship.id))
      .sort((left, right) => Number(right.id === shipId) - Number(left.id === shipId));
  }
}

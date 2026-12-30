import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import { adjustedPay, controllingFaction, reputationConfig } from "../factions/factions.js";
import type { FactionService } from "../factions/service.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import {
  missionConfig,
  missionWindow,
  stationOffers,
  windowEnd,
  type MissionOffer,
  type MissionType,
} from "./offers.js";

interface MissionBase {
  readonly type: MissionType;
  readonly origin: SystemLocation;
  readonly target: SystemLocation;
  readonly itemName: string | null;
  readonly quantity: number;
  readonly rewardMinorUnits: string;
}

export interface MissionOfferView extends MissionBase {
  readonly key: string;
  readonly distance: number;
  readonly trustedOnly: boolean;
}

export interface MissionView extends MissionBase {
  readonly id: string;
  readonly status: "active" | "completed" | "cancelled";
  /** A ship is at the target and carries what is needed. */
  readonly ready: boolean;
  readonly acceptedAt: string;
  readonly finishedAt: string | null;
}

export interface MissionOverview {
  readonly currency: { code: string; name: string; fractionDigits: number };
  readonly maxActive: number;
  readonly offersChangeAt: string;
  readonly stations: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly factionName: string;
    readonly ships: ReadonlyArray<{ readonly id: string; readonly name: string }>;
    readonly offers: readonly MissionOfferView[];
  }>;
  readonly missions: readonly MissionView[];
}

interface MissionRow {
  id: string;
  offer_key: string;
  mission_type: MissionType;
  origin: SystemLocation;
  target: SystemLocation;
  item_id: string | null;
  quantity: number;
  reward: string;
  status: "active" | "completed" | "cancelled";
  accepted_at: Date | string;
  finished_at: Date | string | null;
}

interface DockedStation {
  readonly id: string;
  readonly name: string;
  readonly location: SystemLocation;
  readonly ships: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** Missions of NPC stations. Goods, positions and rewards are checked by the server only. */
export class MissionService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly money: MoneyService,
    private readonly factions: FactionService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<MissionOverview> {
    const stations = await this.dockedStations(playerId);
    const rows = await this.sql<MissionRow[]>`SELECT id, offer_key, mission_type, origin, target,
        item_id, quantity, reward_minor_units::text AS reward, status, accepted_at, finished_at
      FROM missions WHERE player_id = ${playerId}
      ORDER BY (status = 'active') DESC, COALESCE(finished_at, accepted_at) DESC, id LIMIT 25`;
    const window = missionWindow(this.now());
    const reputations = await this.factions.reputations(playerId);
    const offers = stations.map((station) => this.offers(station.location, window, reputations));
    const taken = await this.sql<Array<{ offer_key: string }>>`SELECT offer_key FROM missions
      WHERE player_id = ${playerId}
        AND offer_key = ANY(${offers.flat().map((offer) => offer.key)}::text[])`;
    const items = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    const nameOf = (id: string | null) =>
      id === null ? null : (items.find((item) => item.item_id === id)?.display_name ?? id);
    const { ships } = await this.travel.overview(playerId);
    const containers = await this.storage.list(
      playerId,
      (await this.ships.overview(playerId)).ships,
    );
    const explored = await this.exploredMissions(this.sql, playerId);
    const ready = (row: MissionRow) =>
      row.status === "active" &&
      (row.mission_type !== "explore" || explored.has(row.id)) &&
      ships.some((ship) => {
        if (ship.trip || ship.location.systemId !== row.target.systemId) return false;
        const hold = containers.find(
          (entry) => entry.ownerType === "ship" && entry.ownerId === ship.shipId,
        );
        const carried = (hold?.stacks ?? [])
          .filter((stack) => stack.itemId === row.item_id)
          .reduce((sum, stack) => sum + stack.quantity, 0);
        return carried >= row.quantity;
      });
    return {
      currency: tradeConfig.currency,
      maxActive: missionConfig.maxActive,
      offersChangeAt: windowEnd(window).toISOString(),
      stations: stations.map((station, index) => ({
        id: station.id,
        name: station.name,
        factionName: controllingFaction(station.location).name,
        ships: station.ships,
        offers: offers[index]!.filter(
          (offer) => !taken.some((entry) => entry.offer_key === offer.key),
        ).map(({ itemId, ...offer }) => ({ ...offer, itemName: nameOf(itemId) })),
      })),
      missions: rows.map((row) => ({
        id: row.id,
        type: row.mission_type,
        origin: row.origin,
        target: row.target,
        itemName: nameOf(row.item_id),
        quantity: row.quantity,
        rewardMinorUnits: row.reward,
        status: row.status,
        ready: ready(row),
        acceptedAt: new Date(row.accepted_at).toISOString(),
        finishedAt: row.finished_at === null ? null : new Date(row.finished_at).toISOString(),
      })),
    };
  }

  /** Repeating the call has no further effect. Transport cargo is loaded into the given ship. */
  async accept(playerId: string, offerKey: string, shipId: string): Promise<void> {
    const [known] = await this.sql`SELECT 1 FROM missions
      WHERE player_id = ${playerId} AND offer_key = ${offerKey}`;
    if (known) return;
    const stations = await this.dockedStations(playerId);
    const station = stations.find((entry) => offerKey.startsWith(entry.location.systemId + ":"));
    if (!station?.ships.some((ship) => ship.id === shipId)) throw notDocked();
    const window = missionWindow(this.now());
    // An offer stays valid for one more window, so it cannot vanish while a player reads it.
    const reputations = await this.factions.reputations(playerId);
    const offer = [window, window - 1]
      .flatMap((entry) => this.offers(station.location, entry, reputations))
      .find((entry) => entry.key === offerKey);
    if (!offer) throw new AppError("Mission offer has expired", 409, "MISSION_EXPIRED");
    const holdId = await this.hold(playerId, shipId);
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const [accepted] = await tx`SELECT 1 FROM missions
        WHERE player_id = ${playerId} AND offer_key = ${offerKey}`;
      if (accepted) return;
      const [active] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM missions WHERE player_id = ${playerId} AND status = 'active'`;
      if (active!.count >= missionConfig.maxActive) {
        throw new AppError("Too many active missions", 409, "MISSION_LIMIT");
      }
      if (!(await this.shipsAt(tx, playerId, station.location.systemId)).includes(shipId)) {
        throw notDocked();
      }
      const id = randomUUID();
      if (offer.type === "transport") {
        const loaded = await this.inventory.addFitting(tx, {
          containerId: holdId,
          actor: { type: "player", id: playerId },
          itemId: missionConfig.cargoItemId,
          quantity: offer.quantity,
          operationKey: `mission:${id}:load`,
          eventType: "mission.loaded",
          metadata: { missionId: id },
        });
        if (loaded !== offer.quantity) {
          throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
        }
      }
      await tx`INSERT INTO missions
        (id, player_id, offer_key, mission_type, origin, target, item_id, quantity,
         reward_minor_units, accepted_at)
        VALUES (${id}::uuid, ${playerId}, ${offer.key}, ${offer.type},
          ${JSON.stringify(offer.origin)}::text::jsonb,
          ${JSON.stringify(offer.target)}::text::jsonb,
          ${offer.itemId}, ${offer.quantity}, ${offer.rewardMinorUnits},
          ${this.now().toISOString()})`;
    });
  }

  /** Hands over the goods at the target and pays the reward in one transaction. */
  async complete(playerId: string, missionId: string): Promise<void> {
    // Completes due journeys and opens the wallet.
    await this.trade.overview(playerId);
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const mission = await this.lockMission(tx, playerId, missionId);
      if (mission.status === "completed") return;
      if (mission.status !== "active") throw notActive();
      const present = await this.shipsAt(tx, playerId, mission.target.systemId);
      if (present.length === 0) {
        throw new AppError("None of your ships is at the target", 409, "NOT_AT_DESTINATION");
      }
      if (
        mission.mission_type === "explore" &&
        !(await this.exploredMissions(tx, playerId)).has(mission.id)
      ) {
        throw new AppError("The journey must begin after accepting", 409, "NOT_EXPLORED");
      }
      if (mission.item_id !== null) {
        let delivered = false;
        for (const shipId of present) {
          const hold = containers.find(
            (entry) => entry.ownerType === "ship" && entry.ownerId === shipId,
          );
          if (!hold || delivered) continue;
          delivered = await this.inventory.take(tx, {
            containerId: hold.id,
            actor: { type: "player", id: playerId },
            itemId: mission.item_id,
            quantity: mission.quantity,
            operationKey: `mission:${mission.id}:deliver`,
            eventType: "mission.delivered",
            metadata: { missionId: mission.id },
          });
        }
        if (!delivered) {
          throw new AppError("No ship here carries the required goods", 409, "INSUFFICIENT_ITEMS");
        }
      }
      const accounts = await tx<Array<{ id: string; owner_type: string }>>`
        SELECT id, owner_type FROM currency_accounts
        WHERE currency_code = ${tradeConfig.currency.code}
          AND ((owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
            OR (owner_type = 'player' AND owner_id = ${playerId}))`;
      const treasury = accounts.find((account) => account.owner_type === "treasury");
      const wallet = accounts.find((account) => account.owner_type === "player");
      if (!treasury || !wallet) throw new Error("Money accounts are missing");
      await this.money.transferWithin(
        tx,
        treasury.id,
        wallet.id,
        { type: "system", id: tradeConfig.treasuryId },
        mission.reward,
        `mission:${mission.id}:reward`,
      );
      await this.factions.missionCompleted(tx, playerId, mission.origin);
      await this.finish(tx, mission.id, "completed");
    });
  }

  /** The offer does not come back. Cargo of the mission that is still aboard is removed. */
  async cancel(playerId: string, missionId: string): Promise<void> {
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    await this.sql.begin(async (tx) => {
      await this.lockPlayer(tx, playerId);
      const mission = await this.lockMission(tx, playerId, missionId);
      if (mission.status === "cancelled") return;
      if (mission.status !== "active") throw notActive();
      if (mission.mission_type === "transport") {
        let remaining = mission.quantity;
        for (const container of containers) {
          const carried = container.stacks
            .filter((stack) => stack.itemId === mission.item_id)
            .reduce((sum, stack) => sum + stack.quantity, 0);
          const quantity = Math.min(remaining, carried);
          if (quantity === 0) continue;
          const taken = await this.inventory.take(tx, {
            containerId: container.id,
            actor: { type: "player", id: playerId },
            itemId: missionConfig.cargoItemId,
            quantity,
            operationKey: `mission:${mission.id}:cancel:${container.id}`,
            eventType: "mission.returned",
            metadata: { missionId: mission.id },
          });
          if (taken) remaining -= quantity;
        }
      }
      await this.factions.missionCancelled(tx, playerId, mission.origin);
      await this.finish(tx, mission.id, "cancelled");
    });
  }

  /** Rewards depend on the reputation at the station's faction and are fixed when accepting. */
  private offers(
    origin: SystemLocation,
    window: number,
    reputations: ReadonlyMap<string, number>,
  ): MissionOffer[] {
    const points = reputations.get(controllingFaction(origin).id) ?? 0;
    const { systems } = this.galaxy.previewSector(origin.sector, origin.generatorVersion);
    return stationOffers(
      origin,
      systems.map((system) => ({
        inhabited: system.npcPresence,
        location: {
          systemId: system.id,
          name: system.name,
          generatorVersion: system.generatorVersion,
          sector: origin.sector,
          localX: system.localX,
          localY: system.localY,
          localZ: system.localZ,
        },
      })),
      window,
    )
      .filter((offer) => !offer.trustedOnly || points >= reputationConfig.trustedFrom)
      .map((offer) => ({
        ...offer,
        rewardMinorUnits: adjustedPay(offer.rewardMinorUnits, points),
      }));
  }

  /** NPC stations at which the player's ships are docked right now. */
  private async dockedStations(playerId: string): Promise<DockedStation[]> {
    const market = await this.trade.overview(playerId);
    const rows = await this.sql<Array<{ id: string; name: string; system_id: string }>>`
      SELECT id, name, system_id FROM stations WHERE operator_type = 'npc'
        AND id = ANY(${market.stations.map((station) => station.id)}::uuid[])
      ORDER BY name, id`;
    const { ships } = await this.travel.overview(playerId);
    return rows.flatMap((row) => {
      const docked = ships.filter((ship) => !ship.trip && ship.location.systemId === row.system_id);
      const [first] = docked;
      if (!first) return [];
      return [
        {
          id: row.id,
          name: row.name,
          location: first.location,
          ships: docked.map((ship) => ({ id: ship.shipId, name: ship.name })),
        },
      ];
    });
  }

  private async hold(playerId: string, shipId: string): Promise<string> {
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    const hold = containers.find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return hold.id;
  }

  /** Journeys, ship sales and missions of a player exclude each other through this row. */
  private async lockPlayer(tx: TransactionSql, playerId: string): Promise<void> {
    await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
  }

  private async shipsAt(tx: TransactionSql, playerId: string, systemId: string) {
    const rows = await tx<Array<{ ship_id: string }>>`SELECT position.ship_id
      FROM ship_positions position
      JOIN player_states player ON player.player_id::text = position.player_id
      WHERE position.player_id = ${playerId} AND position.location->>'systemId' = ${systemId}
        AND EXISTS (SELECT 1 FROM jsonb_array_elements(player.state->'ships') AS ship
          WHERE ship->>'id' = position.ship_id)
        AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id = position.ship_id AND trip.status IN ('running', 'paused'))
      ORDER BY position.ship_id`;
    return rows.map((row) => row.ship_id);
  }

  /** A ship that was already at the target does not count, only a journey made for the mission. */
  private async exploredMissions(sql: Sql | TransactionSql, playerId: string) {
    const rows = await sql<Array<{ id: string }>>`SELECT mission.id FROM missions mission
      WHERE mission.player_id = ${playerId} AND mission.status = 'active'
        AND mission.mission_type = 'explore'
        AND EXISTS (SELECT 1 FROM ship_trips trip WHERE trip.player_id = mission.player_id
          AND trip.status = 'completed' AND COALESCE(trip.departed_at, trip.started_at) >= mission.accepted_at
          AND trip.destination->>'systemId' = mission.target->>'systemId')`;
    return new Set(rows.map((row) => row.id));
  }

  private async lockMission(
    tx: TransactionSql,
    playerId: string,
    missionId: string,
  ): Promise<MissionRow> {
    const [mission] = await tx<MissionRow[]>`SELECT id, offer_key, mission_type, origin, target,
        item_id, quantity, reward_minor_units::text AS reward, status, accepted_at, finished_at
      FROM missions WHERE id = ${missionId}::uuid AND player_id = ${playerId} FOR UPDATE`;
    if (!mission) throw new AppError("Mission not found", 404, "MISSION_NOT_FOUND");
    return mission;
  }

  private async finish(tx: TransactionSql, id: string, status: "completed" | "cancelled") {
    await tx`UPDATE missions SET status = ${status}, finished_at = ${this.now().toISOString()}
      WHERE id = ${id}::uuid`;
  }
}

function notDocked(): AppError {
  return new AppError("Your ship must be docked at this station", 409, "NOT_DOCKED");
}

function notActive(): AppError {
  return new AppError("The mission is no longer active", 409, "MISSION_NOT_ACTIVE");
}

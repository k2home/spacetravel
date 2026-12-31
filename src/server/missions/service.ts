import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { foundBlueprint, qualityConfig } from "../crafting/blueprints.js";
import { crewOfHold } from "../crews/rights.js";
import { missionFight } from "../combat/rules.js";
import { AppError } from "../errors.js";
import { adjustedPay, factionById, reputationConfig } from "../factions/factions.js";
import { systemsOf } from "../factions/incidents.js";
import { sectorKey } from "../factions/politics.js";
import type { FactionService } from "../factions/service.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import {
  chainConfig,
  isFinalStep,
  nextStep,
  storyOf,
  storyProgress,
  type StoryPosition,
  type StoryProgress,
} from "./chains.js";
import {
  isDangerous,
  missionConfig,
  missionWindow,
  stationOffers,
  storyOffer,
  windowEnd,
  type MissionOccasion,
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
  /** Texts are in `shared/chains.ts`. */
  readonly story: StoryPosition | null;
  /** Pirates who certainly attack on the way. */
  readonly fight: ReturnType<typeof missionFight> | null;
  /** Seconds that the player's idle ships need to the target, fastest first. */
  readonly travel: ReadonlyArray<{
    readonly shipId: string;
    readonly shipName: string;
    readonly seconds: number;
  }>;
}

export interface MissionOfferView extends MissionBase {
  readonly key: string;
  readonly distance: number;
  readonly trustedOnly: boolean;
  readonly event: boolean;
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
  /** Offers of other stations in the same sectors. They need no visit, only transports do. */
  readonly network: ReadonlyArray<MissionOfferView & { readonly factionName: string }>;
  readonly missions: readonly MissionView[];
  readonly stories: ReadonlyArray<
    StoryProgress & {
      readonly factionName: string;
      /** Reputation that the next step needs, and what the player has. */
      readonly reputationFrom: number | null;
      readonly reputation: number;
    }
  >;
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

interface Origin {
  readonly key: string;
  readonly controller: Awaited<ReturnType<FactionService["territories"]>>;
  readonly systems: ReturnType<typeof systemsOf>;
  readonly occasion: MissionOccasion;
}
const originOf = (origins: readonly Origin[], { sector }: SystemLocation) =>
  origins.find((entry) => entry.key === sectorKey(sector));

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
    private readonly factions: FactionService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<MissionOverview> {
    const stations = await this.dockedStations(playerId);
    const rows = await this.sql<MissionRow[]>`SELECT id, offer_key, mission_type, origin, target,
        item_id, quantity, reward_minor_units::text AS reward, status, accepted_at, finished_at
      FROM missions WHERE player_id = ${playerId}
      ORDER BY (status = 'active') DESC, COALESCE(finished_at, accepted_at) DESC, id LIMIT 25`;
    const progress = await this.stories(this.sql, playerId);
    const window = missionWindow(this.now());
    const reputations = await this.factions.reputations(playerId);
    const { ships } = await this.travel.overview(playerId);
    const origins = await this.origins(ships.map((ship) => ship.location));
    const offers = stations.map((station) =>
      this.offers(station.location, window, reputations, origins, progress),
    );
    const distant = origins
      .flatMap(({ controller, systems }) =>
        systems
          .filter(
            ({ inhabited, location }) =>
              inhabited &&
              !stations.some((station) => station.location.systemId === location.systemId),
          )
          .flatMap(({ location }) =>
            this.offers(location, window, reputations, origins)
              .filter((offer) => offer.type !== "transport")
              .map((offer) => ({ ...offer, factionName: controller(location).name })),
          ),
      )
      .sort(
        (a, b) =>
          Number(b.rewardMinorUnits) - Number(a.rewardMinorUnits) || (a.key < b.key ? -1 : 1),
      );
    const taken = await this.sql<Array<{ offer_key: string }>>`SELECT offer_key FROM missions
      WHERE player_id = ${playerId}
        AND offer_key = ANY(${[...offers.flat(), ...distant].map((offer) => offer.key)}::text[])`;
    const items = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    const nameOf = (id: string | null) =>
      id === null ? null : (items.find((item) => item.item_id === id)?.display_name ?? id);
    const containers = await this.storage.list(
      playerId,
      (await this.ships.overview(playerId)).ships,
    );
    const explored = await this.exploredMissions(this.sql, playerId);
    const fought = await this.foughtMissions(this.sql, playerId);
    const durations = await this.travel.durations(
      playerId,
      [...offers.flat(), ...distant, ...rows.filter((row) => row.status === "active")].map(
        ({ target }) => target,
      ),
    );
    const outlook = (
      { type, target }: Pick<MissionOffer, "type" | "target">,
      offerKey: string,
    ): Pick<MissionBase, "story" | "fight" | "travel"> => ({
      story: storyOf(offerKey),
      fight: isDangerous(type)
        ? missionFight({ type, offerKey }, target, this.travel.isInhabited(target))
        : null,
      travel: ships
        .flatMap(({ shipId, name }) => {
          const seconds = durations.get(shipId)?.get(target.systemId);
          return seconds === undefined ? [] : [{ shipId, shipName: name, seconds }];
        })
        .sort((left, right) => left.seconds - right.seconds),
    });
    const open = (entries: readonly MissionOffer[]) =>
      entries.filter((offer) => !taken.some((entry) => entry.offer_key === offer.key));
    const ready = (row: MissionRow) =>
      row.status === "active" &&
      (row.mission_type !== "explore" || explored.has(row.id)) &&
      (!isDangerous(row.mission_type) || fought.has(row.id)) &&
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
        factionName: originOf(origins, station.location)!.controller(station.location).name,
        ships: station.ships,
        offers: open(offers[index]!).map(({ itemId, ...offer }) => ({
          ...offer,
          ...outlook(offer, offer.key),
          itemName: nameOf(itemId),
        })),
      })),
      network: distant
        .filter((offer) => !taken.some((entry) => entry.offer_key === offer.key))
        .filter(
          (offer, index, all) =>
            all.slice(0, index).filter((entry) => entry.type === offer.type).length <
            missionConfig.networkPerType,
        )
        .map(({ itemId, ...offer }) => ({
          ...offer,
          ...outlook(offer, offer.key),
          itemName: nameOf(itemId),
        })),
      stories: progress.map((story) => ({
        ...story,
        factionName: factionById(story.factionId).name,
        reputation: reputations.get(story.factionId) ?? 0,
        reputationFrom: chainConfig.steps[story.done]?.reputationFrom ?? null,
      })),
      missions: rows.map((row) => ({
        id: row.id,
        type: row.mission_type,
        origin: row.origin,
        target: row.target,
        itemName: nameOf(row.item_id),
        quantity: row.quantity,
        rewardMinorUnits: row.reward,
        ...outlook({ type: row.mission_type, target: row.target }, row.offer_key),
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
    const { ships } = await this.travel.overview(playerId);
    const origins = await this.origins(ships.map((ship) => ship.location));
    const origin = origins
      .flatMap((entry) => entry.systems)
      .find((entry) => entry.inhabited && offerKey.startsWith(entry.location.systemId + ":"));
    if (!origin) throw notDocked();
    const station = stations.find((entry) => entry.location.systemId === origin.location.systemId);
    const window = missionWindow(this.now());
    // An offer stays valid for one more window, so it cannot vanish while a player reads it.
    const reputations = await this.factions.reputations(playerId);
    // Whether it is the player's turn for this part is checked below, under the lock.
    const story = storyOf(offerKey);
    const progress = story
      ? [{ factionId: story.factionId, done: story.step, total: story.step + 1, active: false }]
      : [];
    const offer = [window, window - 1]
      .flatMap((entry) => this.offers(origin.location, entry, reputations, origins, progress))
      .find((entry) => entry.key === offerKey);
    if (!offer) throw new AppError("Mission offer has expired", 409, "MISSION_EXPIRED");
    const loads = offer.type === "transport";
    if (story && !station) throw notDocked();
    if (loads && !station?.ships.some((ship) => ship.id === shipId)) throw notDocked();
    const holdId = loads ? await this.hold(playerId, shipId) : null;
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
      if (
        story &&
        nextStep(await this.stories(tx, playerId), story.factionId, Infinity)?.step !== story.step
      ) {
        throw new AppError("Mission offer has expired", 409, "MISSION_EXPIRED");
      }
      const id = randomUUID();
      if (holdId !== null) {
        const { systemId } = origin.location;
        if (!(await this.travel.shipsInSystem(tx, playerId, systemId)).includes(shipId)) {
          throw notDocked();
        }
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
      const present = await this.travel.shipsInSystem(tx, playerId, mission.target.systemId);
      if (present.length === 0) {
        throw new AppError("None of your ships is at the target", 409, "NOT_AT_DESTINATION");
      }
      if (
        mission.mission_type === "explore" &&
        !(await this.exploredMissions(tx, playerId)).has(mission.id)
      ) {
        throw new AppError("The journey must begin after accepting", 409, "NOT_EXPLORED");
      }
      if (
        isDangerous(mission.mission_type) &&
        !(await this.foughtMissions(tx, playerId)).has(mission.id)
      ) {
        throw new AppError("The pirates are not defeated yet", 409, "NOT_FOUGHT");
      }
      if (mission.item_id !== null) {
        let delivered = false;
        for (const shipId of present) {
          const hold = containers.find(
            (entry) => entry.ownerType === "ship" && entry.ownerId === shipId,
          );
          if (!hold || delivered) continue;
          // Freight of the mission itself may travel in any ship, other goods must be own ones.
          const own = mission.item_id === missionConfig.cargoItemId;
          if (!own && (await crewOfHold(tx, hold.id))) continue;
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
      await this.trade.payReward(tx, playerId, mission.reward, `mission:${mission.id}:reward`);
      const story = storyOf(mission.offer_key);
      const finale = story !== null && isFinalStep(story);
      if (isDangerous(mission.mission_type) || finale) {
        await this.reward(tx, playerId, mission.id, containers, finale);
      }
      if (finale) {
        const { finalReputation } = chainConfig;
        await this.factions.supported(tx, playerId, story.factionId, finalReputation, false);
      }
      await this.factions.missionCompleted(tx, playerId, mission.origin);
      await this.finish(tx, mission.id, "completed");
    });
  }

  /** Dangerous missions sometimes bring a blueprint. Id and result are fixed from the beginning. */
  private async reward(
    tx: TransactionSql,
    playerId: string,
    missionId: string,
    containers: Awaited<ReturnType<PlayerStorageService["list"]>>,
    certain: boolean,
  ): Promise<void> {
    const digest = createHash("sha256").update(`spacetravel/loot/v1/${missionId}`).digest();
    const fraction = (index: number) => digest.readUInt32BE(index * 4) / 2 ** 32;
    if (!certain && fraction(0) >= qualityConfig.missionChance) return;
    const { blueprintId } = foundBlueprint(fraction(1));
    // The personal inventory always travels with the player.
    for (const container of containers) {
      const stored = await this.inventory.addFitting(tx, {
        containerId: container.id,
        actor: { type: "player", id: playerId },
        itemId: blueprintId,
        quantity: 1,
        operationKey: `mission:${missionId}:blueprint:${container.id}`,
        eventType: "mission.blueprint",
        metadata: { missionId },
      });
      if (stored === 0) continue;
      await tx`INSERT INTO world_events
        (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        SELECT 'player', ${playerId}, 'blueprint.found',
          jsonb_build_object('itemName', display_name), ${"blueprint.found:" + missionId},
          ${this.now().toISOString()}
        FROM item_definitions WHERE item_id = ${blueprintId} ORDER BY version DESC LIMIT 1`;
      return;
    }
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
    origins: readonly Origin[],
    /** Stories are told only on site, so distant offers leave this out. */
    progress: readonly StoryProgress[] = [],
  ): MissionOffer[] {
    const { controller, systems, occasion } = originOf(origins, origin)!;
    const { id: factionId } = controller(origin);
    const points = reputations.get(factionId) ?? 0;
    const story = nextStep(progress, factionId, points);
    return [
      ...(story ? [storyOffer(origin, systems, window, story)] : []),
      ...stationOffers(origin, systems, window, occasion),
    ]
      .filter((offer) => !offer.trustedOnly || points >= reputationConfig.trustedFrom)
      .map((offer) => ({
        ...offer,
        rewardMinorUnits: adjustedPay(offer.rewardMinorUnits, points),
      }));
  }

  private async stories(sql: Sql | TransactionSql, playerId: string): Promise<StoryProgress[]> {
    return storyProgress(
      await sql<Array<{ offer_key: string; status: string }>>`SELECT offer_key, status FROM missions
        WHERE player_id = ${playerId} AND offer_key LIKE '%:story-%'`,
    );
  }

  /** Everything that offers in the sectors of these places depend on. */
  private async origins(places: readonly SystemLocation[]): Promise<Origin[]> {
    const sectors = new Map(places.map(({ sector }) => [sectorKey(sector), sector]));
    const controller = await this.factions.territories([...sectors.values()]);
    const incidents = await this.sql<Array<{ kind: string; x: number; y: number; z: number }>>`
      SELECT kind, sector_x AS x, sector_y AS y, sector_z AS z FROM world_incidents
      WHERE status = 'active'`;
    return [...sectors].map(([key, sector]) => {
      const kinds = incidents.filter((entry) => sectorKey(entry) === key).map(({ kind }) => kind);
      return {
        key,
        controller,
        systems: systemsOf(this.galaxy, sector),
        occasion: { raid: kinds.includes("raid"), need: /war|aid/.test(kinds.join()) },
      };
    });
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

  /** Missions whose pirates have been defeated, alone or with the help of security forces. */
  private async foughtMissions(sql: Sql | TransactionSql, playerId: string) {
    const rows = await sql<Array<{ id: string }>>`SELECT DISTINCT state->>'missionId' AS id
      FROM ship_encounters WHERE player_id = ${playerId} AND status IN ('won', 'rescued')
        AND state ? 'missionId'`;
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

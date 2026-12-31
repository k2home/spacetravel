import type { Sql, TransactionSql } from "postgres";
import { lockPlayerShips, savePlayerShips, clearAutopilot } from "../crews/fleet.js";
import type { MoneyService } from "../economy/service.js";
import { closeBooks, openBooks } from "../crews/trading.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { recordVictory } from "../factions/incidents.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { dropEvents, lockConvoy, resumeTrips } from "../navigation/convoy.js";
import { travelConfig, type SystemLocation } from "../navigation/travel.js";
import { destroyShip } from "../ships/losses.js";
import { setAdrift } from "../salvage/adrift.js";
import { usableShield } from "../ships/failures.js";
import { lossChance, lossConfig } from "../ships/lossRules.js";
import type { Fleet, ManagedShip, PersonalShipService, ShipClass } from "../ships/service.js";
import { enemyMatchups, weaponOf, type WeaponKind } from "./enemies.js";
import { forecastAll, type FightForecast } from "./forecast.js";
import {
  attackValue,
  automaticAction,
  combatConfig,
  energyCost,
  energyLeft,
  patrolArrives,
  resolveRound,
  retreatChance,
  shipStatus,
  weaponFactor,
  type CombatAction,
  type CombatRound,
  type CombatTarget,
  type Danger,
  type EncounterState,
  type RoundOutcome,
} from "./rules.js";

export type EncounterAction = CombatAction | "auto" | "surrender";
type EncounterStatus = "waiting" | "won" | "escaped" | "surrendered" | "defeated" | "rescued";

export interface EncounterView {
  readonly id: string;
  readonly shipId: string;
  readonly shipName: string;
  readonly destinationName: string;
  readonly danger: Danger;
  readonly status: EncounterStatus;
  readonly round: number;
  readonly enemy: EncounterState["enemy"];
  readonly shield: number;
  readonly maxShield: number;
  readonly hull: number;
  readonly maxHull: number;
  readonly attack: number;
  readonly retreatChance: number;
  readonly boostAvailable: boolean;
  readonly volleyAvailable: boolean;
  readonly energy: number;
  readonly maxEnergy: number;
  readonly weapon: WeaponKind | null;
  readonly weakness: WeaponKind | null;
  readonly resistance: WeaponKind | null;
  /** Chance that a defeat destroys the ship, and whether it did. */
  readonly lossChance: number;
  readonly destroyed: boolean;
  readonly rounds: readonly CombatRound[];
  /** For the replay of the fight. Null before the first round and in older fights. */
  readonly start: { readonly shield: number; readonly hull: number } | null;
  readonly shipClass: ShipClass;
  readonly loot: ReadonlyArray<{ readonly itemName: string; readonly quantity: number }>;
  readonly recoveryCredits: number;
  readonly startedAt: string;
  readonly finishedAt: string | null;
}

interface EncounterRow {
  id: string;
  trip_id: string;
  ship_id: string;
  danger: Danger;
  status: EncounterStatus;
  round: number;
  state: EncounterState;
  starts_at: Date | string;
  finished_at: Date | string | null;
}

interface PausedTrip {
  id: string;
  started_at: Date | string;
  arrives_at: Date | string;
  paused_at: Date | string;
  convoy_id: string | null;
  fleet_id: string | null;
  destination: SystemLocation;
}

/** Pirate attacks on travelling ships. The ship waits until its owner has decided. */
export class CombatService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly money: MoneyService,
    private readonly random: () => number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<{ encounters: EncounterView[] }> {
    // Also stops ships whose encounter is due.
    await this.trade.overview(playerId);
    const { ships } = await this.ships.overview(playerId);
    const rows = await this.sql<Array<EncounterRow & { destination: SystemLocation }>>`
      SELECT encounter.*, trip.destination FROM ship_encounters encounter
      JOIN ship_trips trip ON trip.id = encounter.trip_id
      WHERE encounter.player_id = ${playerId} AND encounter.status <> 'pending'
      ORDER BY (encounter.status = 'waiting') DESC, encounter.starts_at DESC, encounter.id
      LIMIT ${travelConfig.tripLogSize + combatConfig.historySize}`;
    const items = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    return {
      encounters: rows.map((row) => {
        const ship = ships.find((entry) => entry.id === row.ship_id);
        const energy = ship ? energyLeft(ship, row.state) : 0;
        const matchup = row.state.enemy.type && enemyMatchups[row.state.enemy.type];
        return {
          id: row.id,
          shipId: row.ship_id,
          shipName: ship?.name ?? row.state.lostShipName ?? "",
          destinationName: row.destination.name,
          danger: row.danger,
          status: row.status,
          round: row.round,
          enemy: row.state.enemy,
          shield: row.state.shield ?? (ship ? usableShield(ship) : 0),
          maxShield: ship?.maxShield ?? 0,
          hull: ship?.hull ?? 0,
          maxHull: ship?.maxHull ?? 0,
          attack: ship
            ? Math.round(attackValue(ship) * weaponFactor(ship, row.state.enemy.type))
            : 0,
          retreatChance: ship ? Math.min(1, retreatChance(ship, row.state)) : 0,
          boostAvailable: energy >= energyCost("boost"),
          volleyAvailable: energy >= energyCost("volley"),
          energy,
          maxEnergy: ship?.maxEnergy ?? 0,
          weapon: ship ? weaponOf(ship) : null,
          weakness: matchup?.weakness ?? null,
          resistance: matchup?.resistance ?? null,
          lossChance: ship ? lossChance(row.danger, ship, row.state.enemy.kind === "drones") : 0,
          destroyed: row.state.lostShipName !== undefined,
          rounds: row.state.rounds,
          start: row.state.start ?? null,
          shipClass: ship?.class ?? "scout",
          loot: row.state.loot.map(({ itemId, quantity }) => ({
            itemName: items.find((item) => item.item_id === itemId)?.display_name ?? itemId,
            quantity,
          })),
          recoveryCredits: row.state.recoveryCredits,
          startedAt: new Date(row.starts_at).toISOString(),
          finishedAt: row.finished_at === null ? null : new Date(row.finished_at).toISOString(),
        };
      }),
    };
  }

  /** Chances of a ship against every enemy, before the player accepts the risk. */
  async forecast(
    playerId: string,
    shipId: string,
  ): Promise<{ readonly fights: readonly FightForecast[] }> {
    const { ships } = await this.ships.overview(playerId);
    const ship = ships.find((entry) => entry.id === shipId);
    if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    return { fights: await forecastAll(ship) };
  }

  /** `round` names the round the player saw. A repeated or late request changes nothing. */
  async act(input: {
    readonly playerId: string;
    readonly encounterId: string;
    readonly round: number;
    readonly action: EncounterAction;
    readonly target: CombatTarget;
  }): Promise<void> {
    const { playerId, encounterId, action, target } = input;
    if (
      !["attack", "volley", "boost", "retreat", "auto", "surrender"].includes(action) ||
      !["hull", "weapons", "drive"].includes(target)
    ) {
      throw new AppError("Invalid combat action", 400, "VALIDATION_FAILED");
    }
    // Opens the wallet and provides the holds before the transaction takes its locks.
    await this.trade.overview(playerId);
    const containers = await this.storage.list(
      playerId,
      (await this.ships.overview(playerId)).ships,
    );
    await this.sql.begin(async (tx) => {
      // The crew row always comes first, because a defeat can destroy a ship of the crew.
      const [crew] = await tx<Array<{ id: string }>>`SELECT id FROM crews WHERE id = (
          SELECT crew_ship.crew_id FROM ship_encounters encounter
          JOIN crew_ships crew_ship ON crew_ship.ship_id = encounter.ship_id
          WHERE encounter.id = ${encounterId}::uuid AND encounter.player_id = ${playerId}
            AND encounter.status = 'waiting') FOR UPDATE`;
      const onRoute = crew?.id === playerId;
      const [player] = await tx<Array<{ state: Record<string, unknown> }>>`
        SELECT state FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
      const [encounter] = await tx<EncounterRow[]>`SELECT * FROM ship_encounters
        WHERE id = ${encounterId}::uuid AND player_id = ${playerId} AND status <> 'pending'`;
      if (!player || !encounter) {
        throw new AppError("Encounter not found", 404, "ENCOUNTER_NOT_FOUND");
      }
      if (encounter.status !== "waiting" || encounter.round !== input.round) return;
      const [trip] = await tx<PausedTrip[]>`SELECT * FROM ship_trips
        WHERE id = ${encounter.trip_id}::uuid AND status = 'paused' FOR UPDATE`;
      const ships = player.state.ships as ManagedShip[];
      const ship = ships.find((entry) => entry.id === encounter.ship_id);
      const hold = containers.find(
        (entry) => entry.ownerType === "ship" && entry.ownerId === encounter.ship_id,
      );
      const personal = containers.find((entry) => entry.ownerType === "player");
      if (!trip || !ship || !hold || !personal) throw new Error("The attacked ship is missing");
      if (ship.crewId && !crew) throw new Error("The crew of the ship is missing");
      if (
        (action === "boost" || action === "volley") &&
        energyLeft(ship, encounter.state) < energyCost(action)
      ) {
        throw new AppError("The ship has not enough energy", 409, "NO_ENERGY");
      }

      let current: { ship: ManagedShip; state: EncounterState; outcome: RoundOutcome } = {
        ship,
        state: encounter.state,
        outcome: "waiting",
      };
      let status: EncounterStatus;
      if (action === "surrender") {
        if (encounter.state.enemy.kind === "drones") {
          throw new AppError("Drones do not negotiate", 409, "NO_SURRENDER");
        }
        if (!(await this.loseCargo(tx, playerId, hold.id, encounter.id))) {
          throw new AppError("The pirates demand cargo, but the hold is empty", 409, "NO_CARGO");
        }
        status = "surrendered";
      } else {
        let rescued = false;
        do {
          current = resolveRound(
            current.ship,
            current.state,
            action === "auto" ? automaticAction(current.ship, current.state) : action,
            action === "auto" ? "hull" : target,
            this.random,
          );
          rescued =
            current.outcome === "waiting" &&
            patrolArrives(encounter.danger, current.state.rounds.length, this.random);
        } while (action === "auto" && current.outcome === "waiting" && !rescued);
        status = rescued ? "rescued" : current.outcome;
      }

      let state = current.state;
      if (status === "won") {
        const { sector } = trip.destination;
        await recordVictory(tx, onRoute ? null : playerId, sector, encounter.id, this.now());
        state = { ...state, loot: await this.takeLoot(tx, playerId, hold.id, encounter) };
      }
      let destroyed = false;
      if (status === "defeated") {
        const chance = lossChance(encounter.danger, current.ship, state.enemy.kind === "drones");
        destroyed = chance > 0 && this.random() < chance;
      }
      if (status === "defeated") {
        await setAdrift(tx, {
          owner: ship.crewId ? { type: "crew", id: ship.crewId } : { type: "player", id: playerId },
          holdId: hold.id,
          location: trip.destination,
          danger: encounter.danger,
          vault:
            destroyed && !onRoute && Object.values(ship.modules).includes(lossConfig.vaultModuleId),
          now: this.now(),
        });
      }
      if (destroyed) {
        state = { ...state, lostShipName: ship.name };
      } else if (status === "defeated") {
        await this.loseCargo(tx, playerId, hold.id, encounter.id);
        current.ship = {
          ...current.ship,
          hull: Math.round(current.ship.maxHull * combatConfig.recoveredHullShare),
        };
        state = {
          ...state,
          recoveryCredits: await this.payRecovery(tx, playerId, encounter.id, onRoute),
        };
      }
      const damaged = { ...current.ship, status: shipStatus(current.ship) };
      await this.saveShip(tx, playerId, player.state, damaged);
      const now = this.now();
      if (status === "defeated") {
        // The position still names the last visited system, where the ship is recovered.
        await tx`UPDATE ship_trips SET status = 'cancelled', paused_at = NULL,
          stops = '[]'::jsonb, finished_at = ${now.toISOString()} WHERE id = ${trip.id}::uuid`;
        await dropEvents(tx, [trip.id]);
        if (trip.convoy_id) await this.haltFleet(tx, playerId, player.state, trip, ship.name, now);
      } else if (status !== "waiting") {
        const slowed = damaged.damageZones.includes("aft") && !ship.damageZones.includes("aft");
        await resumeTrips(
          tx,
          trip.convoy_id ? await lockConvoy(tx, trip.convoy_id) : [trip],
          now,
          slowed ? 1 / (1 - travelConfig.damagedEngine) : 1,
        );
      }
      await tx`UPDATE ship_encounters SET status = ${status}, round = ${state.rounds.length},
        state = ${JSON.stringify(state)}::text::jsonb,
        finished_at = ${status === "waiting" ? null : now.toISOString()}
        WHERE id = ${encounter.id}::uuid`;
      if (!destroyed) return;
      const stored = await lockPlayerShips(tx, playerId);
      const remaining = await destroyShip(tx, this.inventory, {
        playerId,
        ships: stored.ships,
        ship: damaged,
        crewId: ship.crewId ?? null,
        holdId: hold.id,
        personalId: personal.id,
        encounterId: encounter.id,
        now,
      });
      const fleets = ((stored.fleets ?? []) as Fleet[]).map((fleet) =>
        withoutShip(fleet, ship.id, remaining),
      );
      await savePlayerShips(tx, playerId, { ...stored, fleets }, remaining);
      if (onRoute) await clearAutopilot(tx, playerId);
    });
  }

  /** The other ships of the fleet stay where they are until their owner decides. */
  private async haltFleet(
    tx: TransactionSql,
    playerId: string,
    state: Record<string, unknown>,
    trip: PausedTrip,
    shipName: string,
    now: Date,
  ): Promise<void> {
    const halted = await tx`UPDATE ship_trips SET halted = true
      WHERE convoy_id = ${trip.convoy_id}::uuid AND status = 'paused' RETURNING id`;
    if (halted.length === 0) return;
    const fleet = ((state.fleets ?? []) as Fleet[]).find((entry) => entry.id === trip.fleet_id);
    const { systemId, name: systemName, sector } = trip.destination;
    const payload = { shipName, fleetName: fleet?.name ?? "", systemId, systemName, sector };
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${playerId}, 'fleet.halted', ${JSON.stringify(payload)}::text::jsonb,
        ${"fleet.halted:" + trip.id}, ${now.toISOString()})`;
  }

  /** Empties the hold. The personal inventory is not affected. */
  private async loseCargo(
    tx: TransactionSql,
    playerId: string,
    holdId: string,
    encounterId: string,
  ): Promise<boolean> {
    await tx`SELECT 1 FROM inventory_containers WHERE id = ${holdId}::uuid FOR UPDATE`;
    const cargo = await tx<Array<{ item_id: string; quantity: number }>>`
      SELECT item_id, sum(quantity)::int AS quantity FROM inventory_stacks
      WHERE container_id = ${holdId}::uuid AND attributes = '{}'::jsonb
      GROUP BY item_id ORDER BY item_id`;
    for (const { item_id: itemId, quantity } of cargo) {
      await this.inventory.take(tx, {
        containerId: holdId,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        operationKey: `encounter:${encounterId}:lost:${itemId}`,
        eventType: "encounter.cargo_lost",
        metadata: { encounterId },
      });
    }
    return cargo.length > 0;
  }

  /** What does not fit into the hold stays behind. */
  private async takeLoot(
    tx: TransactionSql,
    playerId: string,
    holdId: string,
    encounter: EncounterRow,
  ) {
    const taken: Array<{ itemId: string; quantity: number }> = [];
    for (const { itemId, quantity } of combatConfig.loot[
      encounter.state.enemy.kind === "drones" ? "drones" : encounter.danger
    ]) {
      const stored = await this.inventory.addFitting(tx, {
        containerId: holdId,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        operationKey: `encounter:${encounter.id}:loot:${itemId}`,
        eventType: "encounter.loot",
        metadata: { encounterId: encounter.id },
      });
      if (stored > 0) taken.push({ itemId, quantity: stored });
    }
    return taken;
  }

  /** Returns the paid credits, zero if the player cannot afford the recovery. */
  private async payRecovery(
    tx: TransactionSql,
    playerId: string,
    encounterId: string,
    onRoute: boolean,
  ) {
    const books = await openBooks(tx, onRoute ? [playerId] : []);
    const type = onRoute ? "crew" : "player";
    const { code, fractionDigits } = tradeConfig.currency;
    const fee = BigInt(combatConfig.recoveryCredits) * 10n ** BigInt(fractionDigits);
    const accounts = await tx<Array<{ id: string; owner_type: string; balance: string }>>`
      SELECT id, owner_type, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${code}
        AND ((owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type = ${type} AND owner_id = ${playerId}))
      ORDER BY id FOR UPDATE`;
    const wallet = accounts.find((account) => account.owner_type === type);
    const treasury = accounts.find((account) => account.owner_type === "treasury");
    if (!wallet || !treasury) throw new Error("Money accounts are missing");
    if (BigInt(wallet.balance) < fee) return 0;
    await this.money.transferWithin(
      tx,
      wallet.id,
      treasury.id,
      { type, id: playerId },
      fee.toString(),
      `encounter:${encounterId}:recovery`,
    );
    await closeBooks(tx, books, undefined, "ship");
    return combatConfig.recoveryCredits;
  }

  private async saveShip(
    tx: TransactionSql,
    playerId: string,
    state: Record<string, unknown>,
    changed: ManagedShip,
  ): Promise<void> {
    const ships = (state.ships as ManagedShip[]).map((ship) =>
      ship.id === changed.id ? changed : ship,
    );
    await tx`UPDATE player_states
      SET state = ${JSON.stringify({ ...state, ships, personalShip: ships[0] })}::text::jsonb,
        version = version + 1, updated_at = now() WHERE player_id = ${playerId}`;
  }
}

function withoutShip(fleet: Fleet, shipId: string, ships: readonly ManagedShip[]): Fleet {
  if (!fleet.shipIds.includes(shipId)) return fleet;
  const shipIds = fleet.shipIds.filter((id) => id !== shipId);
  const [leader] = ships
    .filter((ship) => shipIds.includes(ship.id))
    .sort((left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id));
  return { ...fleet, shipIds, leaderShipId: leader?.id ?? null };
}

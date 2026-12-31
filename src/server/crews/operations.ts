import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { dangerOf, shipStatus, type Danger } from "../combat/rules.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { tradeConfig } from "../market/trade.js";
import { distanceBetween, toLocation } from "../navigation/space.js";
import { secureRandom, type SystemLocation } from "../navigation/travel.js";
import type { OrderService } from "../ships/orders.js";
import type { ManagedShip } from "../ships/service.js";
import type { SectorCoordinates } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import type { OpenRaid } from "./defense.js";
import { notifyCrew } from "./notices.js";
import {
  fleetStrength,
  operationConfig,
  operationKinds,
  planOperation,
  resolveOperation,
  successChance,
  type OperationKind,
} from "./operationRules.js";
import { salvagePrice } from "./salvage.js";
import type { CrewActor, CrewRight, CrewService } from "./service.js";
import { staffAt } from "./technology.js";
import { eachDue } from "../dueWork.js";

type OperationStatus = "planned" | "running" | "finished" | "cancelled";

interface Outcome {
  readonly success: boolean;
  readonly items: ReadonlyArray<{ readonly itemId: string; readonly quantity: number }>;
  /** Finds without room in the storage were sold at once. */
  readonly sold: ReadonlyArray<{ readonly itemId: string; readonly quantity: number }>;
  readonly creditsMinorUnits: string;
  readonly damagedShips: readonly string[];
}
interface OperationRow {
  id: string;
  crew_id: string;
  fleet_id: string | null;
  fleet_name: string;
  raid_id: string | null;
  kind: OperationKind;
  destination: SystemLocation;
  danger: Danger;
  status: OperationStatus;
  created_at: Date | string;
  started_at: Date | string | null;
  finishes_at: Date | string | null;
  distance: number | null;
  cost: string | null;
  outcome: Outcome | null;
}
interface FleetRow {
  id: string;
  name: string;
  position_ids: string[];
}
interface FleetShipRow {
  ship_id: string;
  fleet_id: string | null;
  operation_id: string | null;
  /** Null while somebody controls the ship. */
  state: ManagedShip | null;
  name: string;
  class: ManagedShip["class"];
  location: SystemLocation;
  traveling: boolean;
}
interface MemberRow {
  id: string;
  name: string;
  positions: string[];
  available: boolean;
}
interface AnswerRow {
  operation_id: string;
  player_id: string;
  player_name: string;
  attending: boolean;
}

/**
 * Fleets of the crew and their joint operations. An operation belongs to the crew: the treasury
 * pays everything at the start, and all it brings goes to the crew, whoever has left meanwhile.
 */
export class CrewOperationService {
  constructor(
    private readonly sql: Sql,
    private readonly crews: CrewService,
    private readonly galaxy: GalaxyWorldService,
    private readonly orders: OrderService,
    private readonly inventory: InventoryService,
    private readonly now: () => Date = () => new Date(),
    private readonly random: () => number = secureRandom,
  ) {}

  async overview(playerId: string) {
    await this.settle();
    const itemNames = await this.itemNames();
    const named = (items: Outcome["items"]) =>
      items.map(({ itemId, quantity }) => ({
        itemId,
        name: itemNames.get(itemId) ?? itemId,
        quantity,
      }));
    const view = await this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const ships = await this.ships(tx, crewId);
      const fleets = await this.fleets(tx, crewId);
      const members = await this.members(tx, crewId);
      const positions = await tx<Array<{ id: string; kind: "rank" | "role"; name: string }>>`
        SELECT id, kind, name FROM crew_positions WHERE crew_id = ${crewId}::uuid
        ORDER BY kind, sort_order, name`;
      const operations = await tx<
        Array<OperationRow & { status: Exclude<OperationStatus, "cancelled"> }>
      >`SELECT *, cost_minor_units::text AS cost
        FROM crew_operations WHERE crew_id = ${crewId}::uuid AND status <> 'cancelled'
        ORDER BY status = 'finished', created_at DESC, id
        LIMIT ${operationConfig.maxFleets + operationConfig.historySize}`;
      const answers = await this.answers(
        tx,
        operations.map((operation) => operation.id),
      );
      const [treasury] = await tx<Array<{ balance: string }>>`
        SELECT balance_minor_units::text AS balance FROM currency_accounts
        WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
      return {
        crewId,
        positionsOfShips: ships.map((ship) => ship.location),
        data: {
          crewName: actor.crew.name,
          mayCompose: actor.rights.has("fleets"),
          mayStart: actor.rights.has("operations"),
          treasuryMinorUnits: treasury!.balance,
          currency: tradeConfig.currency,
          maxFleets: operationConfig.maxFleets,
          maxFleetShips: operationConfig.maxFleetShips,
          positions: [...positions],
          ships: ships.map((ship) => ({
            id: ship.ship_id,
            name: ship.name,
            class: ship.class,
            fleetId: ship.fleet_id,
            systemName: ship.location.name,
            /** Neither controlled by somebody nor on the way. */
            free: ship.state !== null && !ship.traveling && ship.operation_id === null,
            onOperation: ship.operation_id !== null,
          })),
          fleets: fleets.map((fleet) => ({
            id: fleet.id,
            name: fleet.name,
            positionIds: fleet.position_ids,
          })),
          operations: operations.map((operation) => {
            const given = answers.filter((answer) => answer.operation_id === operation.id);
            const open = operation.status === "planned";
            const fleet = fleets.find((entry) => entry.id === operation.fleet_id);
            const attending =
              open && fleet
                ? participants(fleet, members, given).map((member) => member.name)
                : given.filter((entry) => entry.attending).map((entry) => entry.player_name);
            return {
              id: operation.id,
              kind: operation.kind,
              status: operation.status,
              fleetId: operation.fleet_id,
              fleetName: operation.fleet_name,
              destinationName: operation.destination.name,
              danger: operation.danger,
              startedAt: isoOrNull(operation.started_at),
              finishesAt: isoOrNull(operation.finishes_at),
              costMinorUnits: operation.cost,
              participants: attending,
              ownAnswer: given.find((entry) => entry.player_id === playerId)?.attending ?? null,
              quote: open ? this.quote(operation, ships, attending.length) : null,
              outcome: operation.outcome
                ? {
                    ...operation.outcome,
                    items: named(operation.outcome.items),
                    sold: named(operation.outcome.sold),
                  }
                : null,
            };
          }),
        },
      };
    });
    const { places } = await this.orders.describe([], view.positionsOfShips, [
      view.crewId,
      playerId,
    ]);
    return { ...view.data, places };
  }

  /** Creates or changes a fleet, with the ranks and roles that fly along. */
  async saveFleet(
    playerId: string,
    input: {
      readonly id: string;
      readonly name: string;
      readonly shipIds: readonly string[];
      readonly positionIds: readonly string[];
    },
  ): Promise<void> {
    const name = input.name.trim();
    if (name.length < 2 || name.length > 40) throw invalid("name");
    const shipIds = [...new Set(input.shipIds)];
    const positionIds = [...new Set(input.positionIds)];
    if (shipIds.length > operationConfig.maxFleetShips) {
      throw new AppError("The fleet has too many ships", 409, "FLEET_LIMIT");
    }
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "fleets");
      const crewId = actor.crew.id;
      const [known] = await tx<Array<{ crew_id: string }>>`SELECT crew_id FROM crew_fleets
        WHERE id = ${input.id}::uuid`;
      if (known && known.crew_id !== crewId) throw conflict();
      if (known) await this.assertAtHome(tx, input.id);
      const fleets = await this.fleets(tx, crewId);
      if (!known && fleets.length >= operationConfig.maxFleets) {
        throw new AppError("The crew has too many fleets", 409, "FLEET_LIMIT");
      }
      const ships = await this.ships(tx, crewId);
      const chosen = shipIds.map((id) => ships.find((ship) => ship.ship_id === id));
      if (chosen.some((ship) => !ship)) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      if (chosen.some((ship) => ship!.operation_id !== null)) throw away();
      const [{ count } = { count: 0 }] = await tx<Array<{ count: number }>>`
        SELECT count(*)::int AS count FROM crew_positions
        WHERE crew_id = ${crewId}::uuid AND id = ANY(${positionIds}::uuid[])`;
      if (count !== positionIds.length) throw invalid("positionIds");
      await tx`INSERT INTO crew_fleets (id, crew_id, name, position_ids)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${name}, ${positionIds}::uuid[])
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name, position_ids = EXCLUDED.position_ids`;
      await tx`UPDATE crew_ships SET fleet_id = NULL
        WHERE fleet_id = ${input.id}::uuid AND NOT ship_id = ANY(${shipIds}::text[])`;
      await tx`UPDATE crew_ships SET fleet_id = ${input.id}::uuid
        WHERE crew_id = ${crewId}::uuid AND ship_id = ANY(${shipIds}::text[])`;
      await tx`UPDATE crew_operations SET fleet_name = ${name}
        WHERE fleet_id = ${input.id}::uuid AND status = 'planned'`;
      await this.crews.log(tx, crewId, "action", "fleet.saved", actor.name, name);
    });
  }

  async removeFleet(playerId: string, fleetId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "fleets");
      const crewId = actor.crew.id;
      const fleet = (await this.fleets(tx, crewId)).find((entry) => entry.id === fleetId);
      if (!fleet) return;
      await this.assertAtHome(tx, fleetId);
      await tx`UPDATE crew_operations SET status = 'cancelled'
        WHERE fleet_id = ${fleetId}::uuid AND status = 'planned'`;
      await tx`DELETE FROM crew_fleets WHERE id = ${fleetId}::uuid`;
      await this.crews.log(tx, crewId, "action", "fleet.removed", actor.name, fleet.name);
    });
  }

  /** Costs nothing yet. Members can join or decline until the start. */
  async plan(
    playerId: string,
    input: {
      readonly id: string;
      readonly fleetId: string;
      readonly kind: string;
      readonly sector: SectorCoordinates;
      readonly systemId: string;
    },
  ): Promise<void> {
    if (!operationKinds.includes(input.kind as OperationKind)) throw invalid("kind");
    const kind = input.kind as OperationKind;
    const system = this.galaxy.getSystem(input.sector, input.systemId);
    if (!(await this.galaxy.isCharted(system))) {
      throw new AppError("System not found", 404, "SYSTEM_NOT_FOUND");
    }
    const destination = toLocation(input.sector, system);
    const danger = dangerOf(destination, system.npcPresence);
    if (kind === "strike" && danger === "secure") {
      throw new AppError("There are no pirates in this system", 409, "NO_ENEMIES");
    }
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "operations");
      const crewId = actor.crew.id;
      const [known] = await tx<Array<{ crew_id: string }>>`SELECT crew_id FROM crew_operations
        WHERE id = ${input.id}::uuid`;
      if (known?.crew_id === crewId) return;
      if (known) throw conflict();
      const fleet = (await this.fleets(tx, crewId)).find((entry) => entry.id === input.fleetId);
      if (!fleet) throw new AppError("Fleet not found", 404, "FLEET_NOT_FOUND");
      const [open] = await tx`SELECT 1 FROM crew_operations
        WHERE fleet_id = ${fleet.id}::uuid AND status IN ('planned', 'running')`;
      if (open) throw new AppError("The fleet already has an operation", 409, "FLEET_BUSY");
      await tx`INSERT INTO crew_operations
        (id, crew_id, fleet_id, fleet_name, kind, destination, danger, created_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${fleet.id}::uuid, ${fleet.name}, ${kind},
          ${JSON.stringify(destination)}::text::jsonb, ${danger}, ${this.now().toISOString()})`;
      await this.crews.log(tx, crewId, "decision", "operation.planned", actor.name, fleet.name);
      const subject = `${fleet.name}, ${destination.name}`;
      await notifyCrew(tx, crewId, "crew.operation.planned", subject, this.now());
    });
  }

  /** Any member may join, whatever the rank, or stay at home. */
  async answer(playerId: string, operationId: string, attending: boolean): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      const operation = await this.operation(tx, actor.crew.id, operationId);
      if (operation.status !== "planned") throw started();
      await tx`INSERT INTO crew_operation_members (operation_id, crew_id, player_id, attending)
        VALUES (${operationId}::uuid, ${actor.crew.id}::uuid, ${playerId}::uuid, ${attending})
        ON CONFLICT (operation_id, player_id) DO UPDATE SET attending = EXCLUDED.attending`;
    });
  }

  async cancel(playerId: string, operationId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "operations");
      const crewId = actor.crew.id;
      const operation = await this.operation(tx, crewId, operationId);
      if (operation.status === "cancelled") return;
      if (operation.status !== "planned") throw started();
      await tx`UPDATE crew_operations SET status = 'cancelled' WHERE id = ${operationId}::uuid`;
      const subject = operation.fleet_name;
      await this.crews.log(tx, crewId, "decision", "operation.cancelled", actor.name, subject);
    });
  }

  /** The treasury pays everything in advance. From now on nobody can use the ships. */
  async start(playerId: string, operationId: string, maxCostMinorUnits: string): Promise<void> {
    if (!/^[0-9]{1,18}$/.test(maxCostMinorUnits)) throw invalid("maxCostMinorUnits");
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "operations");
      const crewId = actor.crew.id;
      const operation = await this.operation(tx, crewId, operationId);
      if (operation.status === "running" || operation.status === "finished") return;
      const fleet = (await this.fleets(tx, crewId)).find((row) => row.id === operation.fleet_id);
      if (operation.status === "cancelled" || !fleet) {
        throw new AppError("The operation was cancelled", 409, "OPERATION_CANCELLED");
      }
      const answers = await this.answers(tx, [operationId]);
      const taking = participants(fleet, await this.members(tx, crewId), answers);
      const quote = this.quote(operation, await this.ships(tx, crewId), taking.length);
      if (quote.problem) throw notReady[quote.problem]();
      if (BigInt(quote.costMinorUnits) > BigInt(maxCostMinorUnits)) {
        throw new AppError("The costs have changed", 409, "PRICE_CHANGED");
      }
      const now = this.now();
      const finishesAt = new Date(now.getTime() + quote.seconds * 1_000).toISOString();
      await tx`UPDATE crew_operations SET status = 'running', started_at = ${now.toISOString()},
          finishes_at = ${finishesAt}, distance = ${quote.distance},
          cost_minor_units = ${quote.costMinorUnits}
        WHERE id = ${operationId}::uuid`;
      await tx`UPDATE crew_ships SET operation_id = ${operationId}::uuid
        WHERE fleet_id = ${fleet.id}::uuid`;
      await this.enlist(tx, crewId, operationId, taking);
      const key = `crew-operation:${operationId}`;
      await this.crews.pay(tx, crewId, playerId, quote.costMinorUnits, key, "operation");
      await this.crews.log(tx, crewId, "decision", "operation.started", actor.name, fleet.name);
      const subject = `${fleet.name}, ${operation.destination.name}`;
      for (const member of taking) {
        await notifyCrew(tx, crewId, "crew.operation.started", subject, now, member.id);
      }
    });
  }

  /** Brings fleets home whose time is up. */
  async settle(): Promise<void> {
    const due = await this.sql<Array<{ id: string; crew_id: string }>>`
      SELECT id, crew_id FROM crew_operations operation
      WHERE status = 'running' AND finishes_at <= ${this.now().toISOString()}
        AND NOT EXISTS (SELECT 1 FROM base_raids raid
          WHERE raid.id = operation.raid_id AND raid.status = 'announced')
      ORDER BY finishes_at, id`;
    await eachDue(
      this.sql,
      "crew-operation",
      due,
      ({ id }) => id,
      async ({ id, crew_id: crewId }) => {
        await this.sql.begin(async (tx) => {
          await tx`SELECT 1 FROM crews WHERE id = ${crewId}::uuid FOR UPDATE`;
          const [operation] = await tx<OperationRow[]>`SELECT *, cost_minor_units::text AS cost
          FROM crew_operations WHERE id = ${id}::uuid AND status = 'running' FOR UPDATE`;
          if (operation) await this.finish(tx, operation);
        });
      },
    );
  }

  private async finish(tx: TransactionSql, operation: OperationRow): Promise<void> {
    const { id, crew_id: crewId, kind, danger } = operation;
    const rows = (await this.ships(tx, crewId)).filter((ship) => ship.operation_id === id);
    const ships = rows.map((row) => row.state!);
    const result = resolveOperation(
      {
        kind,
        danger,
        ships,
        distance: operation.distance ?? 0,
        members: (await this.answers(tx, [id])).filter((entry) => entry.attending).length,
        mechanics: await staffAt(
          tx,
          "mechanic",
          "ship_id",
          ships.map((ship) => ship.id),
        ),
        ...(kind === "defense" ? { success: await this.defended(tx, operation) } : {}),
      },
      this.random,
    );
    for (const ship of result.ships) {
      await tx`UPDATE crew_ships SET operation_id = NULL,
          state = ${JSON.stringify(ship)}::text::jsonb WHERE ship_id = ${ship.id}`;
    }
    const [storage] = await tx<Array<{ id: string }>>`SELECT id FROM inventory_containers
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    if (!storage) throw new Error("The crew has no storage");
    const items: Array<Outcome["items"][number]> = [];
    const sold: Array<Outcome["items"][number]> = [];
    let credits = BigInt(minorUnits(result.bountyCredits));
    for (const { itemId, quantity } of result.items) {
      const stored = await this.inventory.addFitting(tx, {
        containerId: storage.id,
        actor: { type: "crew", id: crewId },
        itemId,
        quantity,
        operationKey: `crew-operation:${id}:${itemId}`,
        eventType: "items.added",
        metadata: { crewId, operationId: id },
      });
      if (stored > 0) items.push({ itemId, quantity: stored });
      if (stored < quantity) {
        sold.push({ itemId, quantity: quantity - stored });
        credits += salvagePrice(itemId) * BigInt(quantity - stored);
      }
    }
    if (credits > 0n) {
      const key = `crew-operation:${id}:reward`;
      await this.crews.pay(tx, crewId, null, `-${credits}`, key, "operation");
    }
    const outcome: Outcome = {
      success: result.success,
      items,
      sold,
      creditsMinorUnits: credits.toString(),
      damagedShips: result.ships
        .filter((ship, index) => ship.hull < ships[index]!.hull)
        .map((ship) => ship.name),
    };
    await tx`UPDATE crew_operations SET status = 'finished',
      outcome = ${JSON.stringify(outcome)}::text::jsonb WHERE id = ${id}::uuid`;
    const name = operation.fleet_name;
    const event = result.success ? "operation.succeeded" : "operation.failed";
    await this.crews.log(tx, crewId, "decision", event, "", name);
    const subject = `${name}, ${operation.destination.name}`;
    const at = new Date(operation.finishes_at!);
    await notifyCrew(tx, crewId, "crew.operation.finished", subject, at);
  }

  /**
   * Costs and strength of a fleet that would help a base. Null if it is
   * on an operation or already there.
   */
  async defenseQuote(tx: TransactionSql, crewId: string, fleetId: string, raid: OpenRaid) {
    const [open] = await tx`SELECT 1 FROM crew_operations
      WHERE fleet_id = ${fleetId}::uuid AND status IN ('planned', 'running')`;
    const fleet = (await this.fleets(tx, crewId)).find((entry) => entry.id === fleetId);
    if (open || !fleet) return null;
    const members = participants(fleet, await this.members(tx, crewId), []);
    const mission = {
      fleet_id: fleetId,
      kind: "defense",
      danger: raid.danger,
      destination: raid.location,
    } as const;
    const hours = (new Date(raid.strikes_at).getTime() - this.now().getTime()) / 3_600_000;
    const quote = this.quote(mission, await this.ships(tx, crewId), members.length, hours);
    const { costMinorUnits, seconds, distance, strength, problem } = quote;
    // Ships in the same system defend the base anyway.
    if (problem === null && distance === 0) return null;
    return { costMinorUnits, seconds, distance, strength, problem };
  }

  /** Sends a fleet to a base before pirates attack it. The crew row must be locked. */
  async defend(
    tx: TransactionSql,
    crewId: string,
    fleetId: string,
    raid: OpenRaid,
    maxCostMinorUnits: bigint,
    /** Null if the rules of the crew have decided. */
    by: { readonly id: string; readonly name: string } | null,
  ): Promise<void> {
    const quote = await this.defenseQuote(tx, crewId, fleetId, raid);
    if (!quote) throw new AppError("The fleet already has an operation", 409, "FLEET_BUSY");
    if (quote.problem) throw notReady[quote.problem]();
    if (BigInt(quote.costMinorUnits) > maxCostMinorUnits) {
      throw new AppError("The costs have changed", 409, "PRICE_CHANGED");
    }
    const fleet = (await this.fleets(tx, crewId)).find((entry) => entry.id === fleetId)!;
    const taking = participants(fleet, await this.members(tx, crewId), []);
    const id = randomUUID();
    const now = this.now();
    const finishesAt = new Date(now.getTime() + quote.seconds * 1_000).toISOString();
    await tx`INSERT INTO crew_operations (id, crew_id, fleet_id, fleet_name, raid_id, kind,
        destination, danger, status, created_at, started_at, finishes_at, distance,
        cost_minor_units)
      VALUES (${id}::uuid, ${crewId}::uuid, ${fleetId}::uuid, ${fleet.name}, ${raid.id}::uuid,
        'defense', ${JSON.stringify(raid.location)}::text::jsonb, ${raid.danger}, 'running',
        ${now.toISOString()}, ${now.toISOString()}, ${finishesAt}, ${quote.distance},
        ${quote.costMinorUnits})`;
    await tx`UPDATE crew_ships SET operation_id = ${id}::uuid WHERE fleet_id = ${fleetId}::uuid`;
    await this.enlist(tx, crewId, id, taking);
    const key = `crew-operation:${id}`;
    await this.crews.pay(tx, crewId, by?.id ?? null, quote.costMinorUnits, key, "operation");
    const subject = `${fleet.name}, ${raid.base_name}`;
    await this.crews.log(tx, crewId, "decision", "defense.sent", by?.name ?? "", subject);
    for (const member of taking) {
      await notifyCrew(tx, crewId, "crew.operation.started", subject, now, member.id);
    }
  }

  private async defended(tx: TransactionSql, operation: OperationRow): Promise<boolean> {
    const [raid] = await tx`SELECT 1 FROM base_raids
      WHERE id = ${operation.raid_id}::uuid AND status = 'lost'`;
    return !raid;
  }

  private async enlist(
    tx: TransactionSql,
    crewId: string,
    operationId: string,
    members: readonly MemberRow[],
  ): Promise<void> {
    for (const member of members) {
      await tx`INSERT INTO crew_operation_members (operation_id, crew_id, player_id, attending)
        VALUES (${operationId}::uuid, ${crewId}::uuid, ${member.id}::uuid, true)
        ON CONFLICT DO NOTHING`;
    }
  }

  /** What an operation would cost and bring if it started now. */
  private quote(
    operation: Pick<OperationRow, "fleet_id" | "kind" | "danger" | "destination">,
    all: readonly FleetShipRow[],
    members: number,
    /** Hours until the fleet is needed at the destination, for a defence. */
    deadline?: number,
  ) {
    const rows = all.filter((ship) => ship.fleet_id === operation.fleet_id);
    const ready = rows.filter((row) => row.state !== null && !row.traveling);
    const ships = ready.map((row) => row.state!);
    const systems = new Set(rows.map((row) => row.location.systemId));
    const none = { costMinorUnits: "0", seconds: 0, distance: 0, chance: 0, strength: 0 };
    const requiredStrength = operationConfig.requiredStrength[operation.danger];
    const missing = (problem: Problem) => ({ ...none, requiredStrength, problem });
    if (rows.length === 0) return missing("empty");
    if (ready.length < rows.length) return missing("busy");
    if (systems.size > 1) return missing("scattered");
    const distance = distanceBetween(rows[0]!.location, operation.destination);
    let plan = planOperation(operation.kind, ships, distance);
    const late = deadline !== undefined && plan.travelHours / 2 > deadline;
    if (deadline !== undefined && !late) {
      // The fleet waits for the pirates.
      const wait = deadline - plan.travelHours / 2;
      plan = planOperation(operation.kind, ships, distance, wait);
    }
    const { credits, seconds, travelHours } = plan;
    const strength = fleetStrength(ships, members);
    const problem: Problem | null = ships.some((ship) => shipStatus(ship) === "critical")
      ? "damaged"
      : late || travelHours > operationConfig.maxTravelHours
        ? "distance"
        : null;
    return {
      costMinorUnits: minorUnits(credits),
      seconds,
      distance,
      chance: successChance(operation.danger, strength),
      strength,
      requiredStrength,
      problem,
    };
  }

  private async operation(tx: TransactionSql, crewId: string, id: string): Promise<OperationRow> {
    const [row] = await tx<OperationRow[]>`SELECT *, cost_minor_units::text AS cost
      FROM crew_operations WHERE id = ${id}::uuid AND crew_id = ${crewId}::uuid FOR UPDATE`;
    if (!row) throw new AppError("Operation not found", 404, "OPERATION_NOT_FOUND");
    return row;
  }

  private async assertAtHome(tx: TransactionSql, fleetId: string): Promise<void> {
    const [running] = await tx`SELECT 1 FROM crew_operations
      WHERE fleet_id = ${fleetId}::uuid AND status = 'running'`;
    if (running) throw away();
  }

  /** Deleted ranks and roles do not count any more. */
  private fleets(tx: TransactionSql, crewId: string) {
    return tx<FleetRow[]>`SELECT id, name, ARRAY(SELECT position.id::text
        FROM crew_positions position WHERE position.id = ANY(fleet.position_ids)) AS position_ids
      FROM crew_fleets fleet WHERE crew_id = ${crewId}::uuid ORDER BY lower(name), id`;
  }

  private ships(tx: TransactionSql, crewId: string) {
    return tx<FleetShipRow[]>`SELECT crew_ship.ship_id, crew_ship.fleet_id,
        crew_ship.operation_id, crew_ship.state, position.location,
        COALESCE(crew_ship.state, controlled.ship)->>'name' AS name,
        COALESCE(crew_ship.state, controlled.ship)->>'class' AS class,
        EXISTS (SELECT 1 FROM ship_trips trip WHERE trip.ship_id = crew_ship.ship_id
          AND trip.status IN ('running', 'paused')) AS traveling
      FROM crew_ships crew_ship
      JOIN ship_positions position ON position.ship_id = crew_ship.ship_id
      LEFT JOIN LATERAL (SELECT ship FROM player_states player,
          jsonb_array_elements(player.state->'ships') AS ship
        WHERE player.player_id = COALESCE(crew_ship.pilot_id, crew_ship.crew_id)
          AND ship->>'id' = crew_ship.ship_id) controlled ON true
      WHERE crew_ship.crew_id = ${crewId}::uuid
      ORDER BY name, crew_ship.ship_id FOR UPDATE OF crew_ship`;
  }

  /** Members are available if they were active lately and take part in no other operation. */
  private members(tx: TransactionSql, crewId: string) {
    const since = new Date(this.now().getTime() - operationConfig.activeHours * 3_600_000);
    return tx<MemberRow[]>`SELECT member.player_id AS id, account.player_name AS name,
        ARRAY(SELECT member.rank_id::text UNION ALL SELECT role.role_id::text
          FROM crew_member_roles role WHERE role.player_id = member.player_id) AS positions,
        EXISTS (SELECT 1 FROM account_sessions session WHERE session.account_id = account.id
            AND session.last_seen_at > ${since.toISOString()})
          AND NOT EXISTS (SELECT 1 FROM crew_operation_members entry
            JOIN crew_operations operation ON operation.id = entry.operation_id
            WHERE entry.player_id = member.player_id AND entry.attending
              AND operation.status = 'running') AS available
      FROM crew_members member JOIN accounts account ON account.id = member.player_id
      WHERE member.crew_id = ${crewId}::uuid ORDER BY lower(account.player_name)`;
  }

  private answers(tx: TransactionSql, operationIds: readonly string[]) {
    return tx<AnswerRow[]>`SELECT entry.operation_id, entry.player_id, entry.attending,
        account.player_name
      FROM crew_operation_members entry JOIN accounts account ON account.id = entry.player_id
      WHERE entry.operation_id = ANY(${[...operationIds]}::uuid[])
      ORDER BY lower(account.player_name)`;
  }

  private async itemNames(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    return new Map(rows.map((row) => [row.item_id, row.display_name]));
  }
}

/** Available members with a fitting rank or role, unless they declined, and all who joined. */
function participants(
  fleet: FleetRow,
  members: readonly MemberRow[],
  answers: readonly AnswerRow[],
): MemberRow[] {
  return members.filter((member) => {
    const answer = answers.find((entry) => entry.player_id === member.id);
    if (answer) return answer.attending;
    const fitting =
      fleet.position_ids.length === 0 ||
      member.positions.some((position) => fleet.position_ids.includes(position));
    return member.available && fitting;
  });
}

type Problem = "empty" | "busy" | "scattered" | "damaged" | "distance";
const notReady: Record<Problem, () => AppError> = {
  empty: () => new AppError("The fleet has no ships", 409, "FLEET_EMPTY"),
  busy: () => new AppError("Not all ships of the fleet are free", 409, "FLEET_BUSY"),
  scattered: () => new AppError("The ships are in different systems", 409, "FLEET_SCATTERED"),
  damaged: () => new AppError("A ship needs repairs first", 409, "SHIP_DAMAGED"),
  distance: () => new AppError("The destination is too far away", 409, "OUT_OF_RANGE"),
};

function assertRight(actor: CrewActor, right: CrewRight): void {
  if (!actor.rights.has(right)) throw new AppError("Missing crew right", 403, "CREW_FORBIDDEN");
}
const minorUnits = (credits: number) =>
  (BigInt(Math.round(credits)) * 10n ** BigInt(tradeConfig.currency.fractionDigits)).toString();
const isoOrNull = (value: Date | string | null) =>
  value === null ? null : new Date(value).toISOString();
const invalid = (name: string) => new AppError(`Invalid ${name}`, 400, "VALIDATION_FAILED");
const conflict = () => new AppError("This id is already in use", 409, "IDEMPOTENCY_CONFLICT");
const away = () => new AppError("The fleet is on an operation", 409, "FLEET_AWAY");
const started = () => new AppError("The operation has already started", 409, "OPERATION_STARTED");

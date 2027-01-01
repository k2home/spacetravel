import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { crewCargo, crewOfHold } from "../crews/rights.js";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { storageConfig } from "../inventory/storage.js";
import { distanceBetween } from "../navigation/space.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import { marketEscrowId } from "./service.js";
import { tradeConfig, type TradeService } from "./trade.js";

export const contractConfig = {
  /** Contracts that a player has open or under way at the same time. */
  maxActive: 10,
  /** Longest time for the delivery. */
  maxDays: 14,
  /** Open contracts of others in the list, closest first. */
  shown: 50,
  /** Finished contracts stay in the list this long. */
  historyDays: 7,
} as const;

/** What the courier has aboard. It cannot be opened, sold or used. */
export const sealedCargoId = "contract.cargo";

type ContractStatus = "open" | "accepted" | "delivered" | "collected" | "cancelled" | "lost";

interface ContractRow {
  id: string;
  sender_id: string;
  sender_name: string;
  courier_id: string | null;
  courier_name: string | null;
  origin_id: string;
  origin: SystemLocation;
  target_id: string;
  target: SystemLocation;
  item_id: string;
  item_name: string;
  quantity: number;
  cargo_units: number;
  reward: string;
  deposit: string;
  days: number;
  status: ContractStatus;
  due_at: Date | string | null;
}

export interface TransportContractView {
  readonly id: string;
  readonly senderName: string;
  readonly courierName: string | null;
  readonly origin: SystemLocation;
  readonly target: SystemLocation;
  /** Light units between both stations. */
  readonly distance: number;
  /** Light units from the closest own ship to the origin. */
  readonly approach: number | null;
  readonly itemName: string;
  readonly quantity: number;
  readonly cargoUnits: number;
  readonly rewardMinorUnits: string;
  readonly depositMinorUnits: string;
  readonly days: number;
  readonly status: ContractStatus;
  readonly dueAt: string | null;
  readonly overdue: boolean;
  /** One of the own ships is at the station. */
  readonly atOrigin: boolean;
  readonly atTarget: boolean;
}

export interface TransportContractsView {
  readonly currency: { readonly name: string; readonly fractionDigits: number };
  readonly maxDays: number;
  readonly maxActive: number;
  readonly open: readonly TransportContractView[];
  readonly sent: readonly TransportContractView[];
  readonly carried: readonly TransportContractView[];
  /** Stations that the player has visited. Goods can be sent there. */
  readonly destinations: ReadonlyArray<{
    readonly stationId: string;
    readonly stationName: string;
    readonly systemName: string;
  }>;
}

const notFound = () => new AppError("Transport contract not found", 404, "CONTRACT_NOT_FOUND");
const changed = () =>
  new AppError("This transport contract has changed in the meantime", 409, "CONTRACT_CHANGED");
const noRoom = () => new AppError("The goods do not fit in there", 409, "CAPACITY_EXCEEDED");
const round = (value: number) => Math.round(value * 10) / 10;

/**
 * Goods that travel with the ship of another player. Goods, reward and deposit wait in escrow, so
 * neither side has to trust the other. The courier only has sealed cargo units aboard.
 */
export class TransportContractService {
  constructor(
    private readonly sql: Sql,
    private readonly inventory: InventoryService,
    private readonly money: MoneyService,
    private readonly travel: TravelService,
    private readonly trade: TradeService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<TransportContractsView> {
    const travel = await this.travel.overview(playerId);
    const places = travel.ships.filter((ship) => !ship.trip).map((ship) => ship.location);
    const now = this.now();
    const since = new Date(now.getTime() - contractConfig.historyDays * 86_400_000);
    const rows = await this.sql<ContractRow[]>`${this.select()}
      WHERE contract.status = 'open'
        OR (${playerId} IN (contract.sender_id, contract.courier_id)
          AND (contract.status IN ('accepted', 'delivered')
            OR contract.finished_at > ${since.toISOString()}))
      ORDER BY contract.created_at DESC, contract.id`;
    const isHere = (location: SystemLocation) =>
      places.some((place) => place.systemId === location.systemId);
    const toView = (row: ContractRow): TransportContractView => ({
      id: row.id,
      senderName: row.sender_name,
      courierName: row.courier_name,
      origin: row.origin,
      target: row.target,
      distance: round(distanceBetween(row.origin, row.target)),
      approach: places.length
        ? round(Math.min(...places.map((place) => distanceBetween(place, row.origin))))
        : null,
      itemName: row.item_name,
      quantity: row.quantity,
      cargoUnits: row.cargo_units,
      rewardMinorUnits: row.reward,
      depositMinorUnits: row.deposit,
      days: row.days,
      status: row.status,
      dueAt: row.due_at ? new Date(row.due_at).toISOString() : null,
      overdue: row.status === "accepted" && new Date(row.due_at!) <= now,
      atOrigin: isHere(row.origin),
      atTarget: isHere(row.target),
    });
    const destinations = await this.sql<Array<{ id: string; name: string; system: string }>>`
      SELECT station.id, station.name, note.location->>'name' AS system
      FROM trade_book note JOIN stations station ON station.id = note.station_id
      WHERE note.player_id = ${playerId} ORDER BY station.name, station.id`;
    return {
      currency: tradeConfig.currency,
      maxDays: contractConfig.maxDays,
      maxActive: contractConfig.maxActive,
      open: rows
        .filter((row) => row.status === "open" && row.sender_id !== playerId)
        .map(toView)
        .sort((a, b) => (a.approach ?? 0) - (b.approach ?? 0))
        .slice(0, contractConfig.shown),
      sent: rows.filter((row) => row.sender_id === playerId).map(toView),
      carried: rows.filter((row) => row.courier_id === playerId).map(toView),
      destinations: destinations.map(({ id, name, system }) => ({
        stationId: id,
        stationName: name,
        systemName: system,
      })),
    };
  }

  /** Hands goods and reward over to the station. */
  async create(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly containerId: string;
    readonly itemId: string;
    readonly quantity: number;
    readonly targetId: string;
    readonly rewardMinorUnits: string;
    readonly depositMinorUnits: string;
    readonly days: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, stationId, containerId, itemId, quantity, targetId, days } = input;
    const reward = amount(input.rewardMinorUnits);
    const deposit = amount(input.depositMinorUnits);
    if (reward === 0n) throw new AppError("The reward is missing", 400, "VALIDATION_FAILED");
    if (days > contractConfig.maxDays) {
      throw new AppError("The time for the delivery is too long", 400, "VALIDATION_FAILED");
    }
    if (targetId === stationId) {
      throw new AppError("Origin and destination must differ", 400, "VALIDATION_FAILED");
    }
    await this.trade.openWallet(playerId);
    const { station, location } = await this.trade.assertDocked(playerId, stationId, containerId);
    if (station.operatorType !== "npc") {
      throw new AppError("This station does not take transports", 409, "SERVICE_UNAVAILABLE");
    }
    const [target] = await this.sql<Array<{ location: SystemLocation }>>`SELECT location
      FROM trade_book WHERE player_id = ${playerId} AND station_id = ${targetId}::uuid`;
    if (!target) {
      throw new AppError("You have not visited the destination yet", 409, "STATION_UNKNOWN");
    }
    await this.money.createAccount("system", marketEscrowId, tradeConfig.currency.code);
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
      const [known] = await tx`SELECT 1 FROM transport_contracts
        WHERE idempotency_key = ${input.idempotencyKey}`;
      if (known) return;
      await this.assertFree(tx, playerId, "sender");
      const [item] = await tx<Array<{ share: number }>>`SELECT greatest(
          unit_weight_grams::float8 / ${storageConfig.cargoUnitWeightGrams},
          unit_volume_cm3::float8 / ${storageConfig.cargoUnitVolumeCm3}) AS share
        FROM item_definitions WHERE item_id = ${itemId} AND active
          AND item_id NOT LIKE 'mission.%' AND item_id NOT LIKE 'contract.%'`;
      if (!item) throw new AppError("Item definition not found", 404, "ITEM_NOT_FOUND");
      const id = randomUUID();
      const taken = await this.inventory.take(tx, {
        containerId,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        operationKey: `contract:${id}:goods`,
        eventType: "contract.sent",
        metadata: { contractId: id },
        personal: true,
      });
      if (!taken) throw new AppError("Not enough goods", 409, "INSUFFICIENT_ITEMS");
      await tx`INSERT INTO transport_contracts
        (id, idempotency_key, sender_id, origin_id, origin, target_id, target, item_id, quantity,
         cargo_units, reward_minor_units, deposit_minor_units, days, created_at)
        VALUES (${id}::uuid, ${input.idempotencyKey}, ${playerId}, ${stationId}::uuid,
          ${JSON.stringify(location)}::text::jsonb, ${targetId}::uuid,
          ${JSON.stringify(target.location)}::text::jsonb, ${itemId}, ${quantity},
          ${Math.max(1, Math.ceil(item.share * quantity - 1e-9))}, ${String(reward)},
          ${String(deposit)}, ${days}, ${this.now().toISOString()})`;
      await this.pay(tx, playerId, "escrow", reward, `contract:${id}:reward`);
    });
  }

  /** Loads the sealed cargo into the hold of an own ship. */
  async accept(input: {
    readonly playerId: string;
    readonly contractId: string;
    readonly containerId: string;
  }): Promise<void> {
    const { playerId, contractId, containerId } = input;
    await this.trade.openWallet(playerId);
    const found = await this.find(this.sql, contractId);
    await this.trade.assertDocked(playerId, found.origin_id, containerId);
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
      const contract = await this.find(tx, contractId, true);
      if (contract.status === "accepted" && contract.courier_id === playerId) return;
      if (contract.status !== "open") throw changed();
      if (contract.sender_id === playerId) {
        throw new AppError("You cannot take your own transport", 409, "OWN_CONTRACT");
      }
      await this.assertFree(tx, playerId, "courier");
      const [ship] = await tx<Array<{ id: string }>>`SELECT owner_id AS id
        FROM inventory_containers WHERE id = ${containerId}::uuid AND owner_type = 'ship'`;
      if (!ship) throw new AppError("The cargo needs the hold of a ship", 409, "NOT_A_SHIP");
      if (await crewOfHold(tx, containerId)) throw crewCargo();
      const attempt = randomUUID();
      await this.load(tx, {
        playerId,
        containerId,
        itemId: sealedCargoId,
        quantity: contract.cargo_units,
        key: `contract:${contractId}:load:${attempt}`,
        contractId,
      });
      const now = this.now();
      const due = new Date(now.getTime() + contract.days * 86_400_000);
      await tx`UPDATE transport_contracts SET status = 'accepted', courier_id = ${playerId},
          ship_id = ${ship.id}, accepted_at = ${now.toISOString()}, due_at = ${due.toISOString()}
        WHERE id = ${contractId}::uuid`;
      const deposit = BigInt(contract.deposit);
      await this.pay(tx, playerId, "escrow", deposit, `contract:${contractId}:in:${attempt}`);
      await this.notify(tx, contract.sender_id, "contract.accepted", contract, attempt);
    });
  }

  /** Hands the cargo over at the destination. A late delivery still counts. */
  async deliver(playerId: string, contractId: string): Promise<void> {
    await this.unload(playerId, contractId, "target", async (tx, contract) => {
      await this.finish(tx, contractId, "delivered");
      const total = BigInt(contract.reward) + BigInt(contract.deposit);
      await this.pay(tx, "escrow", playerId, total, `contract:${contractId}:paid`);
      await this.notify(tx, contract.sender_id, "contract.delivered", contract, contractId);
    });
  }

  /** Brings the cargo back to its origin, where it waits for someone else. */
  async giveBack(playerId: string, contractId: string): Promise<void> {
    await this.unload(playerId, contractId, "origin", async (tx, contract) => {
      await this.reopen(tx, contract);
      await this.notify(tx, contract.sender_id, "contract.returned", contract, randomUUID());
    });
  }

  /** The cargo is gone. The sender receives the deposit and gets the reward back. */
  async declareLost(playerId: string, contractId: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      const contract = await this.find(tx, contractId, true);
      const courier = contract.courier_id === playerId;
      if (!courier && contract.sender_id !== playerId) throw notFound();
      if (contract.status === "lost") return;
      if (contract.status !== "accepted") throw changed();
      if (!courier && new Date(contract.due_at!) > this.now()) {
        throw new AppError("The courier still has time", 409, "CONTRACT_NOT_DUE");
      }
      await this.finish(tx, contractId, "lost");
      await this.seize(tx, contract);
      const total = BigInt(contract.reward) + BigInt(contract.deposit);
      await this.pay(tx, "escrow", contract.sender_id, total, `contract:${contractId}:lost`);
      const other = courier ? contract.sender_id : contract.courier_id!;
      await this.notify(tx, other, "contract.lost", contract, contractId);
    });
  }

  /** Takes goods back that nobody has picked up yet, or collects them at the destination. */
  async collect(input: {
    readonly playerId: string;
    readonly contractId: string;
    readonly containerId: string;
  }): Promise<void> {
    const { playerId, contractId, containerId } = input;
    const found = await this.find(this.sql, contractId);
    if (found.sender_id !== playerId) throw notFound();
    const place = found.status === "open" ? found.origin_id : found.target_id;
    await this.trade.assertDocked(playerId, place, containerId);
    await this.sql.begin(async (tx) => {
      const contract = await this.find(tx, contractId, true);
      if (contract.status === "collected" || contract.status === "cancelled") return;
      if (contract.status !== found.status) throw changed();
      if (contract.status !== "open" && contract.status !== "delivered") throw changed();
      if (await crewOfHold(tx, containerId)) throw crewCargo();
      await this.load(tx, {
        playerId,
        containerId,
        itemId: contract.item_id,
        quantity: contract.quantity,
        key: `contract:${contractId}:collect`,
        contractId,
      });
      if (contract.status === "open") {
        const reward = BigInt(contract.reward);
        await this.pay(tx, "escrow", playerId, reward, `contract:${contractId}:refund`);
      }
      await this.finish(tx, contractId, contract.status === "open" ? "cancelled" : "collected");
    });
  }

  /**
   * Settles everything before an account is deleted. A courier who is on the way for the player is
   * paid at once. Cargo that the player carries waits at its origin again.
   */
  async release(tx: TransactionSql, playerId: string): Promise<void> {
    const rows = await tx<ContractRow[]>`${this.select()}
      WHERE ${playerId} IN (contract.sender_id, contract.courier_id)
      ORDER BY contract.id FOR UPDATE OF contract`;
    for (const contract of rows) {
      if (contract.sender_id !== playerId) {
        if (contract.status === "accepted") await this.reopen(tx, contract);
        await tx`UPDATE transport_contracts SET courier_id = NULL
          WHERE id = ${contract.id}::uuid AND status <> 'accepted'`;
        continue;
      }
      const key = `contract:${contract.id}:released`;
      const reward = BigInt(contract.reward);
      if (contract.status === "open") await this.pay(tx, "escrow", playerId, reward, key);
      if (contract.status === "accepted") {
        await this.seize(tx, contract);
        const total = reward + BigInt(contract.deposit);
        await this.pay(tx, "escrow", contract.courier_id!, total, key);
      }
      await tx`DELETE FROM transport_contracts WHERE id = ${contract.id}::uuid`;
    }
  }

  private select() {
    return this.sql`SELECT contract.id, contract.sender_id, contract.courier_id,
        COALESCE(sender.player_name, '–') AS sender_name, courier.player_name AS courier_name,
        contract.origin_id, contract.origin, contract.target_id, contract.target,
        contract.item_id, contract.quantity, contract.cargo_units,
        COALESCE((SELECT display_name FROM item_definitions
          WHERE item_id = contract.item_id AND active), contract.item_id) AS item_name,
        contract.reward_minor_units::text AS reward, contract.deposit_minor_units::text AS deposit,
        contract.days, contract.status, contract.due_at
      FROM transport_contracts contract
      LEFT JOIN accounts sender ON sender.id::text = contract.sender_id
      LEFT JOIN accounts courier ON courier.id::text = contract.courier_id`;
  }

  private async find(sql: Sql | TransactionSql, id: string, lock = false): Promise<ContractRow> {
    const [row] = await sql<ContractRow[]>`${this.select()} WHERE contract.id = ${id}::uuid
      ${lock ? sql`FOR UPDATE OF contract` : sql``}`;
    if (!row) throw notFound();
    return row;
  }

  private async assertFree(
    tx: TransactionSql,
    playerId: string,
    role: "sender" | "courier",
  ): Promise<void> {
    const [active] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
      FROM transport_contracts WHERE status IN ('open', 'accepted')
        AND ${role === "sender" ? tx`sender_id` : tx`courier_id`} = ${playerId}`;
    if (active!.count >= contractConfig.maxActive) {
      throw new AppError("Too many transports at the same time", 409, "TOO_MANY_CONTRACTS");
    }
  }

  /** Takes the sealed cargo from a hold of the courier at one of the two stations. */
  private async unload(
    playerId: string,
    contractId: string,
    end: "origin" | "target",
    then: (tx: TransactionSql, contract: ContractRow) => Promise<void>,
  ): Promise<void> {
    const found = await this.find(this.sql, contractId);
    if (found.courier_id !== playerId) throw notFound();
    if (end === "target" && (found.status === "delivered" || found.status === "collected")) return;
    const { systemId } = found[end];
    const present = await this.travel.overview(playerId);
    const shipIds = present.ships
      .filter((ship) => !ship.trip && ship.location.systemId === systemId)
      .map((ship) => ship.shipId);
    if (shipIds.length === 0) {
      throw new AppError("Your ship must be docked at this station", 409, "NOT_DOCKED");
    }
    await this.sql.begin(async (tx) => {
      const contract = await this.find(tx, contractId, true);
      if (contract.status !== "accepted" || contract.courier_id !== playerId) throw changed();
      if (!(await this.takeCargo(tx, contract, shipIds, contract.cargo_units))) {
        throw new AppError("No ship here carries the sealed cargo", 409, "INSUFFICIENT_ITEMS");
      }
      await then(tx, contract);
    });
  }

  private async takeCargo(
    tx: TransactionSql,
    contract: ContractRow,
    shipIds: readonly string[],
    quantity: number,
  ): Promise<boolean> {
    const holds = await tx<Array<{ id: string }>>`SELECT container.id
      FROM inventory_containers container
      WHERE container.owner_type = 'ship' AND container.owner_id = ANY(${[...shipIds]}::text[])
        AND NOT EXISTS (SELECT 1 FROM crew_ships WHERE ship_id = container.owner_id)
      ORDER BY container.id`;
    for (const { id } of holds) {
      const taken = await this.inventory.take(tx, {
        containerId: id,
        actor: { type: "player", id: contract.courier_id! },
        itemId: sealedCargoId,
        quantity,
        operationKey: `contract:${contract.id}:unload:${randomUUID()}`,
        eventType: "contract.unloaded",
        metadata: { contractId: contract.id },
      });
      if (taken) return true;
    }
    return false;
  }

  /** Removes cargo that no longer belongs to a contract, if it still exists. */
  private async seize(tx: TransactionSql, contract: ContractRow): Promise<void> {
    const ships = await tx<Array<{ id: string }>>`SELECT ship->>'id' AS id
      FROM player_states, jsonb_array_elements(state->'ships') ship
      WHERE player_id::text = ${contract.courier_id}`;
    const ids = ships.map((ship) => ship.id);
    await this.takeCargo(tx, contract, ids, contract.cargo_units);
  }

  private async reopen(tx: TransactionSql, contract: ContractRow): Promise<void> {
    await tx`UPDATE transport_contracts SET status = 'open', courier_id = NULL, ship_id = NULL,
        accepted_at = NULL, due_at = NULL WHERE id = ${contract.id}::uuid`;
    const deposit = BigInt(contract.deposit);
    const key = `contract:${contract.id}:out:${randomUUID()}`;
    await this.pay(tx, "escrow", contract.courier_id!, deposit, key);
  }

  private async finish(tx: TransactionSql, id: string, status: ContractStatus): Promise<void> {
    await tx`UPDATE transport_contracts SET status = ${status},
        finished_at = ${this.now().toISOString()} WHERE id = ${id}::uuid`;
  }

  private async load(
    tx: TransactionSql,
    input: {
      readonly playerId: string;
      readonly containerId: string;
      readonly itemId: string;
      readonly quantity: number;
      readonly key: string;
      readonly contractId: string;
    },
  ): Promise<void> {
    const { playerId, containerId, itemId, quantity, key, contractId } = input;
    const stored = await this.inventory.addFitting(tx, {
      containerId,
      actor: { type: "player", id: playerId },
      itemId,
      quantity,
      operationKey: key,
      eventType: "contract.loaded",
      metadata: { contractId },
    });
    if (stored < quantity) throw noRoom();
  }

  /** Moves money between a player and the escrow. */
  private async pay(
    tx: TransactionSql,
    from: string,
    to: string,
    sum: bigint,
    key: string,
  ): Promise<void> {
    if (sum === 0n) return;
    const player = from === "escrow" ? to : from;
    const accounts = await tx<Array<{ id: string; owner_type: string }>>`
      SELECT id, owner_type FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = 'system' AND owner_id = ${marketEscrowId})
          OR (owner_type = 'player' AND owner_id = ${player}))`;
    const escrow = accounts.find((account) => account.owner_type === "system");
    const wallet = accounts.find((account) => account.owner_type === "player");
    if (!escrow || !wallet) throw new Error("Money accounts are missing");
    const [source, target, actor] =
      from === "escrow"
        ? [escrow, wallet, { type: "system", id: marketEscrowId } as const]
        : [wallet, escrow, { type: "player", id: player } as const];
    await this.money.transferWithin(tx, source.id, target.id, actor, String(sum), key);
  }

  private async notify(
    tx: TransactionSql,
    playerId: string,
    type: "contract.accepted" | "contract.delivered" | "contract.returned" | "contract.lost",
    contract: ContractRow,
    key: string,
  ): Promise<void> {
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      SELECT 'player', ${playerId}, ${type}, jsonb_build_object('stationName', station.name,
          'itemName', ${contract.item_name}::text, 'quantity', ${contract.quantity}::int),
        ${`${type}:${key}`}, ${this.now().toISOString()}
      FROM stations station WHERE station.id = ${contract.target_id}::uuid`;
  }
}

function amount(input: string): bigint {
  if (!/^[0-9]{1,15}$/.test(input)) {
    throw new AppError("Invalid amount", 400, "VALIDATION_FAILED");
  }
  return BigInt(input);
}

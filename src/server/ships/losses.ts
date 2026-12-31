import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { handOverShip, lockPlayerShips, savePlayerShips } from "../crews/fleet.js";
import type { CrewService } from "../crews/service.js";
import { notifyCrew } from "../crews/notices.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { SystemLocation } from "../navigation/travel.js";
import { isProtected, lossConfig } from "./lossRules.js";
import { buildShip, shipModules, type ManagedShip } from "./service.js";
import { shipPrices } from "./shipyard.js";
import { eachDue } from "../dueWork.js";

interface LostShipRow {
  id: string;
  ship_id: string;
  player_id: string | null;
  crew_id: string | null;
  state: ManagedShip;
  system_name: string;
  cost: string;
  expires_at: Date | string;
}

const minorUnits = (credits: number) => credits * 10 ** tradeConfig.currency.fractionDigits;

/** What rebuilding a ship with its modules costs, in the smallest unit of the currency. */
export function rebuildCost(ship: Pick<ManagedShip, "class" | "modules">): number {
  const modules = Object.values(ship.modules).reduce(
    (sum, id) => sum + (shipModules.find((module) => module.id === id)?.cost ?? 0),
    0,
  );
  return Math.ceil(minorUnits(shipPrices[ship.class] + modules) * lossConfig.rebuildShare);
}

/**
 * Removes a destroyed ship. Call it with the crew row (for a crew ship) and the player row locked.
 * Returns the remaining ships. The last own ship is replaced by a simple one, free of charge.
 */
export async function destroyShip(
  tx: TransactionSql,
  inventory: InventoryService,
  input: {
    readonly playerId: string;
    readonly ships: readonly ManagedShip[];
    readonly ship: ManagedShip;
    readonly crewId: string | null;
    /** The hold of the ship and the personal inventory. */
    readonly holdId: string;
    readonly personalId: string;
    readonly encounterId: string;
    readonly now: Date;
  },
): Promise<ManagedShip[]> {
  const { playerId, ship, crewId, holdId, personalId, encounterId, now } = input;
  // On a route the crew has no personal inventory, so nothing can be saved there.
  const onRoute = crewId === playerId;
  const first = !onRoute && input.ships[0]?.id === ship.id;
  const [position] = await tx<Array<{ location: SystemLocation }>>`SELECT location
    FROM ship_positions WHERE ship_id = ${ship.id} FOR UPDATE`;
  const location = position!.location;
  await tx`DELETE FROM crafting_jobs WHERE ship_id = ${ship.id} AND status = 'running'`;
  // The personal inventory travels with the first ship and is lost with it.
  const containers = first ? [holdId, personalId] : [holdId];
  await tx`SELECT 1 FROM inventory_containers WHERE id = ANY(${containers}::uuid[])
    ORDER BY id FOR UPDATE`;
  const cargo = await tx<
    Array<{ container_id: string; item_id: string; quantity: number; category: string }>
  >`SELECT stack.container_id, stack.item_id, sum(stack.quantity)::int AS quantity, item.category
    FROM inventory_stacks stack JOIN item_definitions item
      ON item.item_id = stack.item_id AND item.version = stack.definition_version
    WHERE stack.container_id = ANY(${containers}::uuid[]) AND stack.attributes = '{}'::jsonb
    GROUP BY 1, 2, 4 ORDER BY 1, 2`;
  const secured: Array<{ itemId: string; quantity: number }> = [];
  const vault = !onRoute && Object.values(ship.modules).includes(lossConfig.vaultModuleId);
  for (const { container_id: containerId, item_id: itemId, quantity, category } of cargo) {
    await inventory.take(tx, {
      containerId,
      actor: { type: "player", id: playerId },
      itemId,
      quantity,
      operationKey: `encounter:${encounterId}:sunk:${first && containerId === personalId ? "own" : "hold"}:${itemId}`,
      eventType: "encounter.cargo_lost",
      metadata: { encounterId },
    });
    if (vault && isProtected(category)) secured.push({ itemId, quantity });
  }
  for (const [index, { itemId, quantity }] of secured.entries()) {
    // What does not fit into the personal inventory is lost all the same.
    await inventory.addFitting(tx, {
      containerId: personalId,
      actor: { type: "player", id: playerId },
      itemId,
      quantity,
      operationKey: `encounter:${encounterId}:saved:${index}`,
      eventType: "encounter.cargo_saved",
      metadata: { encounterId },
    });
  }
  await tx`DELETE FROM inventory_access WHERE container_id = ${holdId}::uuid`;
  if (crewId) {
    await handOverShip(tx, ship.id, crewId);
    await tx`DELETE FROM crew_ships WHERE ship_id = ${ship.id}`;
  }
  const rebuilt: ManagedShip = {
    ...ship,
    hull: ship.maxHull,
    shield: ship.maxShield,
    fuel: ship.maxFuel,
    damageZones: [],
    wear: 0,
    status: "operational",
  };
  await tx`INSERT INTO lost_ships
    (id, ship_id, player_id, crew_id, state, system_name, cost_minor_units, lost_at, expires_at)
    VALUES (${randomUUID()}::uuid, ${ship.id}, ${crewId ? null : playerId}::uuid,
      ${crewId}::uuid, ${JSON.stringify(rebuilt)}::text::jsonb, ${location.name},
      ${rebuildCost(ship)}, ${now.toISOString()},
      ${new Date(now.getTime() + lossConfig.rebuildDays * 86_400_000).toISOString()})`;
  const payload = {
    shipName: ship.name,
    systemId: location.systemId,
    systemName: location.name,
    sector: location.sector,
  };
  await tx`INSERT INTO world_events
    (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
    VALUES ('player', ${playerId}, 'ship.lost', ${JSON.stringify(payload)}::text::jsonb,
      ${"ship.lost:" + encounterId}, ${now.toISOString()})`;
  if (onRoute) {
    await notifyCrew(tx, playerId, "crew.route", ship.name, now);
    return input.ships.filter((entry) => entry.id !== ship.id);
  }
  const remaining = input.ships
    .filter((entry) => entry.id !== ship.id)
    .sort((left, right) => Number(Boolean(left.crewId)) - Number(Boolean(right.crewId)));
  if (remaining.some((entry) => !entry.crewId)) return remaining;
  const substitute = buildShip(playerId, [], "scout", lossConfig.substituteName);
  await tx`INSERT INTO ship_positions (ship_id, player_id, location)
    VALUES (${substitute.id}, ${playerId}, ${JSON.stringify(location)}::text::jsonb)`;
  return [substitute, ...remaining];
}

/** Destroyed ships that can still be rebuilt at the place where they were last docked. */
export class LostShipService {
  constructor(
    private readonly sql: Sql,
    private readonly trade: TradeService,
    private readonly crews: CrewService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async own(playerId: string) {
    const rows = await this.sql<LostShipRow[]>`${this.columns(this.sql)}
      WHERE player_id = ${playerId}::uuid AND expires_at > ${this.now().toISOString()}
      ORDER BY lost_at DESC`;
    return { currency: tradeConfig.currency, ships: rows.map((row) => toView(row, [])) };
  }

  /** Pays the full price. The ship comes back with its modules, but without cargo. */
  async rebuild(playerId: string, lostShipId: string): Promise<void> {
    await this.trade.openWallet(playerId);
    await this.sql.begin(async (tx) => {
      const state = await lockPlayerShips(tx, playerId);
      const row = await this.lock(tx, lostShipId);
      if (!row || row.player_id !== playerId) throw notFound();
      if (state.ships.length >= lossConfig.maxShips) {
        throw new AppError("Fleet ship limit reached", 409, "SHIP_LIMIT");
      }
      await tx`DELETE FROM lost_ships WHERE id = ${row.id}::uuid`;
      const own = state.ships.filter((ship) => !ship.crewId);
      const others = state.ships.filter((ship) => ship.crewId);
      await savePlayerShips(tx, playerId, state, [...own, row.state, ...others]);
      await this.trade.charge(tx, playerId, row.cost, "rebuild:" + row.id);
    });
  }

  async ofCrew(playerId: string) {
    return this.crews.act(playerId, async (tx, actor) => {
      const rows = await tx<LostShipRow[]>`${this.columns(tx)}
        WHERE crew_id = ${actor.crew.id}::uuid AND expires_at > ${this.now().toISOString()}
        ORDER BY lost_at DESC`;
      const payments = await tx<Array<{ id: string; name: string | null; amount: string }>>`
        SELECT payment.lost_ship_id AS id, account.player_name AS name,
          payment.amount_minor_units::text AS amount
        FROM lost_ship_payments payment LEFT JOIN accounts account ON account.id = payment.player_id
        WHERE payment.lost_ship_id = ANY(${rows.map((row) => row.id)}::uuid[])
        ORDER BY payment.amount_minor_units DESC`;
      return {
        currency: tradeConfig.currency,
        mayUseTreasury: actor.rights.has("ships_trade"),
        ships: rows.map((row) =>
          toView(
            row,
            payments.filter((payment) => payment.id === row.id),
          ),
        ),
      };
    });
  }

  /**
   * Members share the price from their own money. With the right to trade ships the treasury can
   * pay the whole rest. The ship returns as soon as everything is paid.
   */
  async contribute(
    playerId: string,
    input: {
      readonly lostShipId: string;
      readonly source: "wallet" | "treasury";
      readonly credits: number;
      readonly idempotencyKey: string;
    },
  ): Promise<void> {
    if (input.source !== "wallet" && input.source !== "treasury") {
      throw new AppError("Invalid source", 400, "VALIDATION_FAILED");
    }
    if (!Number.isSafeInteger(input.credits) || input.credits < 1) {
      throw new AppError("Invalid amount", 400, "VALIDATION_FAILED");
    }
    await this.trade.openWallet(playerId);
    await this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const key = `${input.idempotencyKey}:rebuild:${input.lostShipId}`;
      const [done] = await tx`SELECT 1 FROM money_operations WHERE idempotency_key = ${key}`;
      if (done) return;
      const row = await this.lock(tx, input.lostShipId);
      if (!row || row.crew_id !== crewId) throw notFound();
      const [paid] = await tx<Array<{ amount: string }>>`
        SELECT COALESCE(sum(amount_minor_units), 0)::text AS amount FROM lost_ship_payments
        WHERE lost_ship_id = ${row.id}::uuid`;
      const open = BigInt(row.cost) - BigInt(paid!.amount);
      if (input.source === "treasury") {
        if (!actor.rights.has("ships_trade")) {
          throw new AppError("Missing crew right", 403, "CREW_FORBIDDEN");
        }
        await this.restore(tx, row, crewId);
        await this.crews.log(tx, crewId, "action", "ship.rebuilt", actor.name, row.state.name);
        await this.crews.pay(tx, crewId, playerId, open.toString(), key, "ship");
        return;
      }
      const wanted = BigInt(minorUnits(input.credits));
      const amount = wanted < open ? wanted : open;
      if (amount === open) {
        await this.restore(tx, row, crewId);
        await this.crews.log(tx, crewId, "action", "ship.rebuilt", actor.name, row.state.name);
      } else {
        await tx`INSERT INTO lost_ship_payments (lost_ship_id, player_id, amount_minor_units)
          VALUES (${row.id}::uuid, ${playerId}::uuid, ${amount.toString()})
          ON CONFLICT (lost_ship_id, player_id) DO UPDATE
            SET amount_minor_units = lost_ship_payments.amount_minor_units
              + excluded.amount_minor_units`;
      }
      await this.trade.charge(tx, playerId, amount.toString(), key);
    });
  }

  /** Gives up ships after the deadline and pays back what members have given. */
  async settle(): Promise<void> {
    const due = await this.sql<Array<{ id: string }>>`SELECT id FROM lost_ships
      WHERE expires_at <= ${this.now().toISOString()} ORDER BY expires_at, id LIMIT 100`;
    await eachDue(
      this.sql,
      "lost-ship",
      due,
      ({ id }) => id,
      async ({ id }) => {
        await this.sql.begin(async (tx) => {
          const row = await this.lock(tx, id, true);
          if (row) await refundPayments(tx, this.trade, [row.id]);
          await tx`DELETE FROM lost_ships WHERE id = ${id}::uuid`;
        });
      },
    );
  }

  private async restore(tx: TransactionSql, row: LostShipRow, crewId: string): Promise<void> {
    await tx`DELETE FROM lost_ships WHERE id = ${row.id}::uuid`;
    await tx`INSERT INTO crew_ships (ship_id, crew_id, state)
      VALUES (${row.ship_id}, ${crewId}::uuid, ${JSON.stringify(row.state)}::text::jsonb)`;
  }

  private columns(sql: Sql | TransactionSql) {
    return sql`SELECT id, ship_id, player_id, crew_id, state, system_name,
      cost_minor_units::text AS cost, expires_at FROM lost_ships`;
  }

  private async lock(
    tx: TransactionSql,
    id: string,
    expired = false,
  ): Promise<LostShipRow | undefined> {
    const [row] = await tx<LostShipRow[]>`${this.columns(tx)} WHERE id = ${id}::uuid FOR UPDATE`;
    if (!row) return undefined;
    return expired || new Date(row.expires_at).getTime() > this.now().getTime() ? row : undefined;
  }
}

/** Money of members goes back to them if a ship is not rebuilt. */
export async function refundPayments(
  tx: TransactionSql,
  trade: TradeService,
  lostShipIds: readonly string[],
): Promise<void> {
  const payments = await tx<Array<{ id: string; player_id: string; amount: string }>>`
    DELETE FROM lost_ship_payments WHERE lost_ship_id = ANY(${[...lostShipIds]}::uuid[])
    RETURNING lost_ship_id AS id, player_id, amount_minor_units::text AS amount`;
  for (const { id, player_id: playerId, amount } of payments) {
    const [wallet] = await tx`SELECT 1 FROM currency_accounts
      WHERE owner_type = 'player' AND owner_id = ${playerId}`;
    // A deleted account has no wallet any more.
    if (wallet) await trade.payReward(tx, playerId, amount, `rebuild-refund:${id}:${playerId}`);
  }
}

function toView(
  row: LostShipRow,
  payments: ReadonlyArray<{ readonly name: string | null; readonly amount: string }>,
) {
  const paid = payments.reduce((sum, payment) => sum + BigInt(payment.amount), 0n);
  return {
    id: row.id,
    name: row.state.name,
    class: row.state.class,
    systemName: row.system_name,
    costMinorUnits: row.cost,
    openMinorUnits: (BigInt(row.cost) - paid).toString(),
    expiresAt: new Date(row.expires_at).toISOString(),
    payments: payments.map(({ name, amount }) => ({ name, amountMinorUnits: amount })),
  };
}

const notFound = () => new AppError("Lost ship not found", 404, "SHIP_NOT_FOUND");

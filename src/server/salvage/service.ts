import type { Sql, TransactionSql } from "postgres";
import type { CrewService } from "../crews/service.js";
import { closeBooks, openBooks } from "../crews/trading.js";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { ManagedShip, PersonalShipService } from "../ships/service.js";
import { buybackPrice, salvageConfig, type LostGoods } from "./rules.js";

/**
 * What a player can do with lost cargo right now: take it aboard, secure it for its owner, buy it
 * back or collect it because the owner did not want it.
 */
export type SalvageAction = "recover" | "secure" | "buyback" | "collect";

export interface LostCargoView {
  readonly id: string;
  readonly systemId: string;
  readonly systemName: string;
  readonly ownerName: string | null;
  readonly own: boolean;
  readonly salvager: boolean;
  readonly goods: ReadonlyArray<{ readonly itemName: string; readonly quantity: number }>;
  readonly protectedUntil: string;
  readonly custodyUntil: string | null;
  readonly expiresAt: string;
  readonly buybackMinorUnits: string;
  /** Null if this player has to wait for somebody else or for time to pass. */
  readonly action: SalvageAction | null;
  /** Own ships on site that are able to do it. */
  readonly ships: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

interface CargoRow {
  id: string;
  owner_type: "player" | "crew";
  owner_id: string;
  system_id: string;
  location: SystemLocation;
  goods: LostGoods[];
  protected_until: Date | string;
  expires_at: Date | string;
  salvager_id: string | null;
  custody_until: Date | string | null;
}

interface Membership {
  readonly crewId: string | null;
  readonly goods: boolean;
}

/** Recovers cargo that was lost in fights. Everything happens at the place of the loss. */
export class SalvageService {
  constructor(
    private readonly sql: Sql,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly money: MoneyService,
    private readonly crews: CrewService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    const { ships: places } = await this.travel.overview(playerId);
    const { ships } = await this.ships.overview(playerId);
    const member = await this.member(playerId);
    const docked = places.filter((ship) => !ship.trip);
    const now = this.now().toISOString();
    const rows = await this.sql<
      Array<CargoRow & { owner_name: string | null; mine: boolean }>
    >`SELECT cargo.*, coalesce(account.player_name, crew.name) AS owner_name,
        ${this.mine(playerId, member)} AS mine
      FROM lost_cargo cargo
      LEFT JOIN accounts account
        ON cargo.owner_type = 'player' AND account.id::text = cargo.owner_id
      LEFT JOIN crews crew ON cargo.owner_type = 'crew' AND crew.id::text = cargo.owner_id
      WHERE cargo.expires_at > ${now} AND (${this.mine(playerId, member)}
        OR cargo.salvager_id = ${playerId}
        OR (cargo.salvager_id IS NULL AND cargo.protected_until <= ${now}
          AND cargo.system_id = ANY(${docked.map((ship) => ship.location.systemId)}::text[])))
      ORDER BY cargo.expires_at, cargo.id LIMIT 50`;
    const names = new Map(
      (
        await this.sql<Array<{ item_id: string; display_name: string }>>`
          SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
          ORDER BY item_id, version DESC`
      ).map((row) => [row.item_id, row.display_name]),
    );
    const cargo = rows.map((row): LostCargoView => {
      const action = this.actionFor(playerId, member, row, row.mine);
      const usable = docked
        .filter((ship) => ship.location.systemId === row.system_id)
        .flatMap((place) => ships.find((ship) => ship.id === place.shipId) ?? [])
        .filter((ship) => !needsArm(action) || hasArm(ship));
      return {
        id: row.id,
        systemId: row.system_id,
        systemName: row.location.name,
        ownerName: row.owner_name,
        own: row.mine,
        salvager: row.salvager_id === playerId,
        goods: row.goods.map(({ itemId, quantity }) => ({
          itemName: names.get(itemId) ?? itemId,
          quantity,
        })),
        protectedUntil: iso(row.protected_until),
        custodyUntil: row.custody_until ? iso(row.custody_until) : null,
        expiresAt: iso(row.expires_at),
        buybackMinorUnits: buybackPrice(row.goods).toString(),
        action,
        ships: usable.map(({ id, name }) => ({ id, name })),
      };
    });
    return { currency: tradeConfig.currency, cargo };
  }

  /** `action` is what the player has seen. If the situation has changed, nothing happens. */
  async act(
    playerId: string,
    input: { readonly id: string; readonly shipId: string; readonly action: string },
  ): Promise<void> {
    // Opens the wallet and completes due journeys.
    await this.trade.overview(playerId);
    const { ships } = await this.ships.overview(playerId);
    const hold = (await this.storage.list(playerId, ships)).find(
      (entry) => entry.ownerType === "ship" && entry.ownerId === input.shipId,
    );
    const member = await this.member(playerId);
    await this.sql.begin(async (tx) => {
      // A crew is always locked before the player.
      const [found] = await tx<Array<{ crew_id: string }>>`SELECT owner_id AS crew_id
        FROM lost_cargo WHERE id = ${input.id}::uuid AND owner_type = 'crew'`;
      const crewId = found && found.crew_id === member.crewId ? found.crew_id : null;
      const books = await openBooks(tx, crewId && input.action === "buyback" ? [crewId] : []);
      const [player] = await tx<Array<{ state: { ships: ManagedShip[] } }>>`
        SELECT state FROM player_states WHERE player_id = ${playerId}::uuid FOR UPDATE`;
      const [row] = await tx<Array<CargoRow & { mine: boolean }>>`
        SELECT cargo.*, ${this.mine(playerId, member)} AS mine FROM lost_cargo cargo
        WHERE cargo.id = ${input.id}::uuid AND cargo.expires_at > ${this.now().toISOString()}
        FOR UPDATE`;
      if (!row) throw new AppError("This cargo is gone", 404, "CARGO_NOT_FOUND");
      const action = this.actionFor(playerId, member, row, row.mine);
      // A repeated request to secure the cargo has nothing left to do.
      if (input.action === "secure" && row.salvager_id === playerId) return;
      if (action === null || action !== input.action) {
        throw new AppError("Somebody else may recover this cargo now", 409, "CARGO_PROTECTED");
      }
      const ship = player?.state.ships.find((entry) => entry.id === input.shipId);
      const present = await this.travel.shipsInSystem(tx, playerId, row.system_id);
      if (!ship || !hold || !present.includes(ship.id)) {
        throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
      }
      if (needsArm(action) && !hasArm(ship)) {
        throw new AppError("A salvage arm is required", 409, "MODULE_REQUIRED");
      }
      if (action === "secure") {
        await this.secure(tx, playerId, row);
        return;
      }
      const rest = await this.load(tx, playerId, hold.id, row, action);
      if (action === "buyback") {
        if (rest.length) {
          throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
        }
        await this.payFinder(tx, row);
        await closeBooks(tx, books, crewId ? { crewId, playerId } : undefined);
      }
      if (rest.length) {
        await tx`UPDATE lost_cargo SET goods = ${JSON.stringify(rest)}::text::jsonb
          WHERE id = ${row.id}::uuid`;
      } else {
        await tx`DELETE FROM lost_cargo WHERE id = ${row.id}::uuid`;
      }
    });
  }

  /** Removes what nobody has recovered in time. */
  async settle(): Promise<void> {
    await this.sql`DELETE FROM lost_cargo WHERE expires_at <= ${this.now().toISOString()}`;
  }

  private actionFor(
    playerId: string,
    member: Membership,
    row: CargoRow,
    mine: boolean,
  ): SalvageAction | null {
    const now = this.now();
    // Goods of the crew need the same right as its storage.
    const allowed = mine && (row.owner_type === "player" || member.goods);
    if (row.salvager_id === null) {
      if (mine) return allowed ? "recover" : null;
      return new Date(row.protected_until) <= now ? "secure" : null;
    }
    if (new Date(row.custody_until!) <= now) {
      return row.salvager_id === playerId ? "collect" : null;
    }
    const owner = row.owner_type === "crew" ? allowed : row.owner_id === playerId;
    return owner ? "buyback" : null;
  }

  private async secure(tx: TransactionSql, playerId: string, row: CargoRow): Promise<void> {
    const now = this.now();
    const { buybackHours, collectionHours } = salvageConfig;
    const until = new Date(now.getTime() + buybackHours * 3_600_000);
    const end = new Date(until.getTime() + collectionHours * 3_600_000);
    await tx`UPDATE lost_cargo SET salvager_id = ${playerId}, custody_until = ${until.toISOString()},
      expires_at = ${end.toISOString()} WHERE id = ${row.id}::uuid`;
    const payload = {
      systemId: row.system_id,
      systemName: row.location.name,
      sector: row.location.sector,
    };
    const members =
      row.owner_type === "crew"
        ? await tx<Array<{ id: string }>>`SELECT player_id::text AS id FROM crew_members
            WHERE crew_id = ${row.owner_id}::uuid`
        : [{ id: row.owner_id }];
    for (const { id } of members) {
      await tx`INSERT INTO world_events
        (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        VALUES ('player', ${id}, 'cargo.secured', ${JSON.stringify(payload)}::text::jsonb,
          ${`cargo.secured:${row.id}:${id}`}, ${now.toISOString()})
        ON CONFLICT (idempotency_key) DO NOTHING`;
    }
  }

  /** Returns what does not fit into the hold. */
  private async load(
    tx: TransactionSql,
    playerId: string,
    containerId: string,
    row: CargoRow,
    action: SalvageAction,
  ): Promise<LostGoods[]> {
    const rest: LostGoods[] = [];
    let moved = 0;
    for (const { itemId, quantity } of row.goods) {
      const stored = await this.inventory.addFitting(tx, {
        containerId,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        // The open amount makes the key unique if the rest is fetched later.
        operationKey: `salvage:${row.id}:${itemId}:${quantity}`,
        eventType: "cargo.recovered",
        metadata: { cargoId: row.id, action },
      });
      moved += stored;
      if (stored < quantity) rest.push({ itemId, quantity: quantity - stored });
    }
    if (moved === 0) {
      throw new AppError("Not enough room in the ship's hold", 409, "CAPACITY_EXCEEDED");
    }
    return rest;
  }

  private async payFinder(tx: TransactionSql, row: CargoRow): Promise<void> {
    const accounts = await tx<Array<{ id: string; owner_id: string; balance: string }>>`
      SELECT id, owner_id, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${tradeConfig.currency.code}
        AND ((owner_type = ${row.owner_type} AND owner_id = ${row.owner_id})
          OR (owner_type = 'player' AND owner_id = ${row.salvager_id}))
      ORDER BY id FOR UPDATE`;
    const payer = accounts.find((account) => account.owner_id === row.owner_id);
    const finder = accounts.find((account) => account.owner_id === row.salvager_id);
    if (!payer || !finder) throw new Error("Money accounts are missing");
    const price = buybackPrice(row.goods);
    if (BigInt(payer.balance) < price) {
      throw new AppError("Insufficient funds", 409, "INSUFFICIENT_FUNDS");
    }
    await this.money.transferWithin(
      tx,
      payer.id,
      finder.id,
      { type: row.owner_type, id: row.owner_id },
      price.toString(),
      `salvage:${row.id}:buyback`,
    );
  }

  private async member(playerId: string): Promise<Membership> {
    const crew = await this.crews.membership(playerId);
    return { crewId: crew?.id ?? null, goods: crew?.rights.has("storage_goods") ?? false };
  }

  /** Own cargo, cargo of the crew and cargo of other members of the crew. */
  private mine(playerId: string, { crewId }: Membership) {
    return this.sql`(cargo.owner_id = ${playerId} OR cargo.owner_id = ${crewId ?? ""}
      OR cargo.owner_id IN (SELECT player_id::text FROM crew_members
        WHERE crew_id = ${crewId}::uuid))`;
  }
}

const needsArm = (action: SalvageAction | null) => action === "recover" || action === "secure";
const hasArm = (ship: Pick<ManagedShip, "modules">) =>
  Object.values(ship.modules).includes(salvageConfig.moduleId);
const iso = (value: Date | string) => new Date(value).toISOString();

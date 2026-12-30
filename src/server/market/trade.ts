import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { adjustedPay, controllingFaction } from "../factions/factions.js";
import type { FactionService } from "../factions/service.js";
import type { MoneyService } from "../economy/service.js";
import { AppError } from "../errors.js";
import type { PlayerStorageService, PlayerStorageView } from "../inventory/storage.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { StationService, StationView } from "../stations/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import type { MarketOfferView, MarketService } from "./service.js";

/**
 * Provisional economy values (roadmap section 23). All amounts are in the smallest unit of the
 * currency: 100 equal one credit. Changing `startingBalance` only affects new players.
 */
export const tradeConfig = {
  currency: { code: "CREDITS", name: "Credits", fractionDigits: 2 },
  startingBalance: "100000",
  /** Total money supply. It is held by the treasury and enters the game from there. */
  treasuryId: "galactic-treasury",
  treasuryBalance: "1000000000000000",
  /** Average price that stations pay per unit. */
  stationPrices: {
    "resource.iron-ore": 200,
    "resource.titanium-ore": 700,
    "resource.water-ice": 120,
    "resource.crystal": 4_500,
    "resource.deuterium": 300,
    "resource.helium-3": 900,
    "discovery.artifact": 25_000,
  } as Readonly<Record<string, number>>,
  /** Each station deviates by up to this share from the average price. */
  stationPriceSpread: 0.25,
} as const;

export interface TradeOfferView extends MarketOfferView {
  readonly own: boolean;
}

export interface TradeStationView {
  readonly id: string;
  readonly name: string;
  readonly systemName: string;
  readonly factionName: string;
  /** Storages of ships docked here. Only these can take part in trade. */
  readonly containerIds: readonly string[];
  readonly purchasePrices: Readonly<Record<string, string>>;
  readonly offers: readonly TradeOfferView[];
  /** Open buy offers of players. */
  readonly requests: readonly TradeOfferView[];
}

export interface OwnOfferView {
  readonly id: string;
  readonly stationId: string;
  readonly stationName: string;
  readonly itemName: string;
  readonly unitPriceMinorUnits: string;
  readonly remainingQuantity: number;
}

export interface OwnRequestView extends OwnOfferView {
  /** Delivered and paid items that wait at the station. */
  readonly deliveredQuantity: number;
}

export interface TradeOverview {
  readonly currency: { code: string; name: string; fractionDigits: number };
  readonly balanceMinorUnits: string;
  readonly stations: readonly TradeStationView[];
  readonly containers: readonly PlayerStorageView[];
  readonly ownOffers: readonly OwnOfferView[];
  /** Own buy offers that are open or still hold delivered items. */
  readonly ownRequests: readonly OwnRequestView[];
  /** Items that can be requested with a buy offer. */
  readonly items: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** Stable purchase price of one station, or null if stations do not buy the item. */
export function stationPrice(stationSystemId: string, itemId: string): string | null {
  const average = tradeConfig.stationPrices[itemId];
  if (average === undefined) return null;
  const digest = createHash("sha256").update(`station-price/${stationSystemId}/${itemId}`);
  const position = Number.parseInt(digest.digest("hex").slice(0, 8), 16) / 0xffffffff;
  const factor = 1 + (position * 2 - 1) * tradeConfig.stationPriceSpread;
  return String(Math.max(1, Math.round(average * factor)));
}

/** Player-facing trade: wallet, station markets and the rule that a ship must be docked. */
export class TradeService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly stations: StationService,
    private readonly money: MoneyService,
    private readonly market: MarketService,
    private readonly factions: FactionService,
  ) {}

  async overview(playerId: string): Promise<TradeOverview> {
    const { balance } = await this.wallet(playerId);
    const { containers, docked } = await this.docked(playerId);
    const ownRows = await this.sql<
      Array<{
        id: string;
        station_id: string;
        station_name: string;
        item_name: string;
        unit_price: string;
        remaining_quantity: number;
        side: "sell" | "buy";
        delivered: number;
      }>
    >`SELECT offer.id, offer.offer_side AS side, shop.station_id, station.name AS station_name,
        definition.display_name AS item_name, offer.unit_price_minor_units::text AS unit_price,
        offer.remaining_quantity, COALESCE(escrow.quantity, 0) AS delivered
      FROM market_offers offer
      LEFT JOIN market_offer_escrow escrow ON escrow.offer_id = offer.id
      JOIN market_shops shop ON shop.id = offer.shop_id
      JOIN stations station ON station.id = shop.station_id
      JOIN item_definitions definition
        ON definition.item_id = offer.item_id AND definition.version = offer.definition_version
      WHERE shop.owner_type = 'player' AND shop.owner_id = ${playerId}
        AND (offer.status = 'open' OR (offer.offer_side = 'buy' AND escrow.quantity > 0))
      ORDER BY offer.created_at, offer.id`;
    const own = new Set(ownRows.map((offer) => offer.id));
    const marked = async (stationId: string, side: "sell" | "buy") =>
      (await this.market.listOffers(stationId, side)).map((offer) => ({
        ...offer,
        own: own.has(offer.id),
      }));
    const items = await this.sql<Array<{ id: string; name: string }>>`
      SELECT DISTINCT ON (item_id) item_id AS id, display_name AS name
      FROM item_definitions WHERE item_id NOT LIKE 'mission.%' ORDER BY item_id, version DESC`;
    const toOwn = (offer: (typeof ownRows)[number]): OwnOfferView => ({
      id: offer.id,
      stationId: offer.station_id,
      stationName: offer.station_name,
      itemName: offer.item_name,
      unitPriceMinorUnits: offer.unit_price,
      remainingQuantity: offer.remaining_quantity,
    });
    const reputations = await this.factions.reputations(playerId);
    const stations: TradeStationView[] = [];
    for (const { location, containerIds } of docked) {
      const faction = controllingFaction(location);
      for (const station of await this.tradeStations(location)) {
        stations.push({
          id: station.id,
          name: station.name,
          systemName: location.name,
          factionName: faction.name,
          containerIds,
          purchasePrices: this.purchasePrices(station, reputations.get(faction.id) ?? 0),
          offers: await marked(station.id, "sell"),
          requests: await marked(station.id, "buy"),
        });
      }
    }
    return {
      currency: tradeConfig.currency,
      balanceMinorUnits: balance,
      stations,
      containers,
      ownOffers: ownRows.filter((offer) => offer.side === "sell").map(toOwn),
      ownRequests: ownRows
        .filter((offer) => offer.side === "buy")
        .map((offer) => ({ ...toOwn(offer), deliveredQuantity: offer.delivered })),
      items: [...items],
    };
  }

  async sellToStation(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly containerId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { treasuryAccountId } = await this.wallet(input.playerId);
    const { station, location } = await this.assertDocked(
      input.playerId,
      input.stationId,
      input.containerId,
    );
    if (station.operatorType !== "npc") {
      throw new AppError("This station does not buy goods itself", 409, "ITEM_NOT_WANTED");
    }
    const points =
      (await this.factions.reputations(input.playerId)).get(controllingFaction(location).id) ?? 0;
    await this.market.sellToStation({
      stationId: input.stationId,
      inventoryContainerId: input.containerId,
      stackId: input.stackId,
      quantity: input.quantity,
      currencyCode: tradeConfig.currency.code,
      treasuryAccountId,
      unitPrice: (itemId) => {
        const price = stationPrice(station.systemId, itemId);
        return price === null ? null : adjustedPay(price, points);
      },
      onSold: (tx, total) => this.factions.goodsSold(tx, input.playerId, location, total),
      actor: { type: "player", id: input.playerId },
      idempotencyKey: input.idempotencyKey,
    });
  }

  async createOffer(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly containerId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly unitPriceMinorUnits: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    await this.wallet(input.playerId);
    await this.assertDocked(input.playerId, input.stationId, input.containerId);
    await this.market.createSellOffer({
      shopId: await this.ownShop(input.playerId, input.stationId),
      inventoryContainerId: input.containerId,
      stackId: input.stackId,
      quantity: input.quantity,
      currencyCode: tradeConfig.currency.code,
      unitPriceMinorUnits: input.unitPriceMinorUnits,
      actor: { type: "player", id: input.playerId },
      idempotencyKey: input.idempotencyKey,
    });
  }

  async purchase(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly containerId: string;
    readonly quantity: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    await this.wallet(input.playerId);
    const stationId = await this.offerStation(input.offerId);
    await this.assertDocked(input.playerId, stationId, input.containerId);
    await this.market.purchaseSellOffer({
      offerId: input.offerId,
      buyerInventoryId: input.containerId,
      quantity: input.quantity,
      actor: { type: "player", id: input.playerId },
      idempotencyKey: input.idempotencyKey,
    });
  }

  async cancelOffer(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly containerId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const stationId = await this.offerStation(input.offerId);
    await this.assertDocked(input.playerId, stationId, input.containerId);
    await this.market.cancelSellOffer({
      offerId: input.offerId,
      destinationInventoryId: input.containerId,
      actor: { type: "player", id: input.playerId },
      idempotencyKey: input.idempotencyKey,
    });
  }

  /** Buy offers need a visit to the station, because they belong to its market. */
  async createRequest(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly itemId: string;
    readonly quantity: number;
    readonly unitPriceMinorUnits: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, stationId, ...offer } = input;
    await this.wallet(playerId);
    await this.assertDocked(playerId, stationId);
    await this.market.createBuyOffer({
      ...offer,
      shopId: await this.ownShop(playerId, stationId),
      currencyCode: tradeConfig.currency.code,
      actor: { type: "player", id: playerId },
    });
  }

  async fulfilRequest(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly containerId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, containerId, ...delivery } = input;
    await this.wallet(playerId);
    await this.assertDocked(playerId, await this.offerStation(input.offerId), containerId);
    await this.market.fulfilBuyOffer({
      ...delivery,
      inventoryContainerId: containerId,
      actor: { type: "player", id: playerId },
    });
  }

  async collectRequest(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly containerId: string;
    readonly quantity: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, containerId, ...collection } = input;
    await this.assertDocked(playerId, await this.offerStation(input.offerId), containerId);
    await this.market.collectBuyOffer({
      ...collection,
      destinationInventoryId: containerId,
      actor: { type: "player", id: playerId },
    });
  }

  /** Works from everywhere, because only money moves. */
  async cancelRequest(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, ...offer } = input;
    await this.market.cancelBuyOffer({ ...offer, actor: { type: "player", id: playerId } });
  }

  /** Pays from the treasury, once per key. The wallet must exist, see `overview`. */
  async payReward(
    tx: TransactionSql,
    playerId: string,
    amountMinorUnits: string,
    key: string,
  ): Promise<void> {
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
      amountMinorUnits,
      key,
    );
  }

  /** Counterpart of `payReward`: the player pays the treasury, once per key. */
  async charge(
    tx: TransactionSql,
    playerId: string,
    amountMinorUnits: string,
    key: string,
  ): Promise<void> {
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
      wallet.id,
      treasury.id,
      { type: "player", id: playerId },
      amountMinorUnits,
      key,
    );
  }

  /** Opens the player's account on first use and pays the starting balance exactly once. */
  private async wallet(playerId: string): Promise<{ balance: string; treasuryAccountId: string }> {
    const { code, name, fractionDigits } = tradeConfig.currency;
    const accounts = () => this.sql<Array<{ id: string; owner_type: string; balance: string }>>`
      SELECT id, owner_type, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${code}
        AND ((owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type = 'player' AND owner_id = ${playerId}))`;
    const grantKey = "starting-balance:" + playerId;
    const [granted] = await this.sql`SELECT 1 FROM money_operations
      WHERE idempotency_key = ${grantKey}`;
    if (!granted) {
      await this.money.defineCurrency({ code, name, kind: "galactic", fractionDigits });
      await this.sql`INSERT INTO currency_accounts
        (id, owner_type, owner_id, currency_code, balance_minor_units)
        VALUES (${randomUUID()}::uuid, 'treasury', ${tradeConfig.treasuryId}, ${code},
          ${tradeConfig.treasuryBalance})
        ON CONFLICT (owner_type, owner_id, currency_code) DO NOTHING`;
      const account = await this.money.createAccount("player", playerId, code);
      const treasury = (await accounts()).find((entry) => entry.owner_type === "treasury");
      if (!treasury) throw new Error("Treasury account is missing");
      await this.money.transfer(
        treasury.id,
        account.id,
        { type: "system", id: tradeConfig.treasuryId },
        tradeConfig.startingBalance,
        grantKey,
      );
    }
    const rows = await accounts();
    const treasury = rows.find((entry) => entry.owner_type === "treasury");
    const player = rows.find((entry) => entry.owner_type === "player");
    if (!treasury || !player) throw new Error("Money accounts are missing");
    return { balance: player.balance, treasuryAccountId: treasury.id };
  }

  /** Groups the player's storages by the system in which their ship is docked. */
  private async docked(playerId: string) {
    const travel = await this.travel.overview(playerId);
    const { ships } = await this.ships.overview(playerId);
    const containers = await this.storage.list(playerId, ships);
    const docked = new Map<string, { location: SystemLocation; containerIds: string[] }>();
    for (const [index, ship] of travel.ships.entries()) {
      if (ship.trip) continue;
      const entry = docked.get(ship.location.systemId) ?? {
        location: ship.location,
        containerIds: [],
      };
      for (const container of containers) {
        // The personal inventory is carried aboard the player's first ship.
        const aboard =
          container.ownerType === "ship" ? container.ownerId === ship.shipId : index === 0;
        if (aboard) entry.containerIds.push(container.id);
      }
      docked.set(ship.location.systemId, entry);
    }
    return { containers, docked: [...docked.values()] };
  }

  /** Inhabited systems have one trading station, created when a ship first docks there. */
  private async tradeStations(location: SystemLocation): Promise<StationView[]> {
    const list = async () =>
      (await this.stations.listInSystem(location.systemId)).filter(
        (station) => station.status === "operational" && station.services.includes("trade"),
      );
    const existing = await this.stations.listInSystem(location.systemId);
    if (existing.some((station) => station.operatorType === "npc")) return list();
    const system = this.galaxy
      .previewSector(location.sector, location.generatorVersion)
      .systems.find((entry) => entry.id === location.systemId);
    if (!system?.npcPresence) return list();
    try {
      await this.galaxy.materializeSystem(location.sector, location.systemId);
      await this.stations.create({
        systemId: location.systemId,
        name: "Handelsstation " + location.name,
        type: "orbital",
        operatorType: "npc",
        services: ["trade", "refuel", "crafting", "repair"],
      });
    } catch (error) {
      // Another request may have created the station at the same moment.
      if (!(error instanceof AppError) || error.code !== "STATION_EXISTS") throw error;
    }
    return list();
  }

  private purchasePrices(station: StationView, points: number): Record<string, string> {
    if (station.operatorType !== "npc") return {};
    return Object.fromEntries(
      Object.keys(tradeConfig.stationPrices).map((itemId) => [
        itemId,
        adjustedPay(stationPrice(station.systemId, itemId)!, points),
      ]),
    );
  }

  private async offerStation(offerId: string): Promise<string> {
    const [row] = await this.sql<Array<{ station_id: string }>>`SELECT shop.station_id
      FROM market_offers offer JOIN market_shops shop ON shop.id = offer.shop_id
      WHERE offer.id = ${offerId}::uuid`;
    if (!row) throw new AppError("Market offer not found", 404, "OFFER_NOT_FOUND");
    return row.station_id;
  }

  private async assertDocked(
    playerId: string,
    stationId: string,
    containerId?: string,
  ): Promise<{ station: StationView; location: SystemLocation }> {
    const station = await this.stations.get(stationId);
    const { docked } = await this.docked(playerId);
    const here = docked.find((entry) => entry.location.systemId === station.systemId);
    if (!here || (containerId !== undefined && !here.containerIds.includes(containerId))) {
      throw new AppError("Your ship must be docked at this station", 409, "NOT_DOCKED");
    }
    return { station, location: here.location };
  }

  private async ownShop(playerId: string, stationId: string): Promise<string> {
    const find = async () => {
      const [shop] = await this.sql<Array<{ id: string }>>`SELECT id FROM market_shops
        WHERE station_id = ${stationId}::uuid AND owner_type = 'player' AND owner_id = ${playerId}
        ORDER BY created_at, id LIMIT 1`;
      return shop?.id;
    };
    const existing = await find();
    if (existing) return existing;
    const [account] = await this.sql<Array<{ player_name: string }>>`SELECT player_name
      FROM accounts WHERE id = ${playerId}::uuid`;
    try {
      const shop = await this.market.createShop(
        stationId,
        { type: "player", id: playerId },
        account?.player_name ?? "Shop",
        "shop:" + randomUUID(),
      );
      return shop.id;
    } catch (error) {
      const created = await find();
      if (created) return created;
      throw error;
    }
  }
}

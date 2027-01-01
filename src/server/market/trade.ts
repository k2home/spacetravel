import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import {
  standing,
  stationView,
  type StationKind,
  stationKindOf,
  type ReputationLevel,
} from "../factions/factions.js";
import type { FactionService } from "../factions/service.js";
import type { MoneyService } from "../economy/service.js";
import type { RegionService } from "../economy/regions.js";
import { goods, targetStock } from "../economy/simulation.js";
import { marketPrice } from "../../shared/pricing.js";
import { crewOfHold, hasCrewRight } from "../crews/rights.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService, PlayerStorageView } from "../inventory/storage.js";
import type { SystemLocation, TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { StationService, StationView } from "../stations/service.js";
import type { GalaxyWorldService } from "../world/service.js";
import { distanceBetween, toLocation } from "../navigation/space.js";
import type { SectorCoordinates } from "../world/generator.js";
import {
  purchaseBase,
  purchasePrices,
  regionView,
  reserve,
  saleBase,
  suggestPrices,
  type RegionView,
} from "./advice.js";
import type { GoodsCosts, TradeBookView } from "./book.js";
import type { MarketActor, MarketFee, MarketOfferView, MarketService } from "./service.js";
import {
  stationStorageConfig,
  type StationStorageService,
  type StationStorageView,
} from "./stores.js";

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
  /** Average price that stations pay per unit while the region has its usual stock. */
  stationPrices: Object.fromEntries(
    Object.entries(goods).map(([itemId, good]) => [itemId, good.price]),
  ) as Readonly<Record<string, number>>,
  /** Stations sell at a higher price than they buy. */
  saleMarkup: 1.3,
  /** Share of the usual regional stock that stations do not sell. */
  reserveShare: 0.1,
  /** Sales between players within this time count for the suggested price. */
  adviceDays: 7,
  /** Suggested above the buying price where no station sells, and below the cheapest offer. */
  advice: { markup: 1.1, undercut: 0.99 },
  /** Each station deviates by up to this share from the average price. */
  stationPriceSpread: 0.25,
  /**
   * Share that a station keeps of sales between players, in hundredths of a percent. The seller
   * pays it. It depends on the seller's standing with the faction of the territory.
   */
  feeBasisPoints: {
    allied: 100,
    friendly: 200,
    neutral: 300,
    unfriendly: 500,
    hostile: 800,
  } satisfies Record<ReputationLevel, number> as Readonly<Record<ReputationLevel, number>>,
} as const;

/** Follows changes of the usual prices. */
export function refreshStationPrices(): void {
  for (const [itemId, good] of Object.entries(goods)) {
    Object.assign(tradeConfig.stationPrices, { [itemId]: good.price });
  }
}

export interface TradeOfferView extends MarketOfferView {
  readonly own: boolean;
  /** Offered or wanted by the player's crew. */
  readonly crew: boolean;
}

export interface TradeStationView {
  readonly id: string;
  readonly name: string;
  readonly systemId: string;
  readonly systemName: string;
  readonly factionName: string;
  /** Markets of bases belong to a player or a crew. They only offer trade between players. */
  readonly operatorType: StationView["operatorType"];
  /** What stations of this faction are specialised in, or null at markets of bases. */
  readonly kind: (StationKind & ReturnType<typeof stationView>) | null;
  /** What the station keeps of the player's own sales to other players. */
  readonly feeBasisPoints: number;
  /** Price for opening an own storage here, or null if there is one or none is offered. */
  readonly storageOpeningMinorUnits: string | null;
  /** Storages of ships docked here. Only these can take part in trade. */
  readonly containerIds: readonly string[];
  /** What the station pays for the first unit. More units lower the price. */
  readonly purchasePrices: Readonly<Record<string, string>>;
  /** Regional economy, or null at stations of players. */
  readonly region: RegionView | null;
  /** Suggested prices for own offers. */
  readonly suggestions: Readonly<Record<string, string>>;
  readonly offers: readonly TradeOfferView[];
  /** Open buy offers of players. */
  readonly requests: readonly TradeOfferView[];
}

export interface OwnOfferView {
  readonly id: string;
  readonly shopId: string;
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

/** An own shop. It can be managed from everywhere. */
export interface ShopView {
  readonly id: string;
  /** Belongs to the crew instead of the player. */
  readonly crew: boolean;
  readonly name: string;
  readonly stationId: string;
  readonly stationName: string;
  readonly systemName: string;
  /** Light units to the closest own ship that is docked somewhere. */
  readonly distance: number | null;
  readonly docked: boolean;
  readonly suggestions: Readonly<Record<string, string>>;
  readonly storage:
    | (Omit<StationStorageView, "stationId" | "container"> & {
        readonly containerId: string;
      })
    | null;
}

/** The market of one station, as seen from afar. */
export interface RemoteMarketView {
  readonly currency: { code: string; name: string; fractionDigits: number };
  readonly systemName: string;
  readonly factionName: string;
  readonly distance: number | null;
  /** One entry per trading station of the system. */
  readonly stations: ReadonlyArray<{
    readonly name: string;
    readonly region: RegionView | null;
    readonly offers: readonly TradeOfferView[];
    readonly requests: readonly TradeOfferView[];
  }>;
  readonly items: ReadonlyArray<{ readonly id: string; readonly name: string }>;
}

/** What the player may do for the own crew. */
export interface CrewTradeView {
  readonly id: string;
  readonly name: string;
  readonly balanceMinorUnits: string;
  readonly mayTrade: boolean;
  readonly mayManageOffers: boolean;
}

export interface TradeOverview {
  readonly crew: CrewTradeView | null;
  readonly currency: { code: string; name: string; fractionDigits: number };
  readonly balanceMinorUnits: string;
  readonly stations: readonly TradeStationView[];
  /** Storages of the player, including those at stations. */
  readonly containers: ReadonlyArray<PlayerStorageView & { readonly crew: boolean }>;
  readonly shops: readonly ShopView[];
  readonly ownOffers: readonly OwnOfferView[];
  /** Own buy offers that are open or still hold delivered items. */
  readonly ownRequests: readonly OwnRequestView[];
  /** Items that can be requested with a buy offer. */
  readonly items: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  /** What the goods have cost that the player and the crew have bought. */
  readonly costs: { readonly player: GoodsCosts; readonly crew: GoodsCosts };
}

/** What a station has paid for one unit in the last days. */
export interface PriceHistoryView {
  readonly points: ReadonlyArray<{
    readonly at: string;
    readonly prices: Readonly<Record<string, string>>;
  }>;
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

const stationName = (location: Pick<SystemLocation, "name">) => "Handelsstation " + location.name;

/** The market may move between the display and the trade. */
function assertPrice(expected: string | undefined, acceptable: (price: bigint) => boolean): void {
  if (expected !== undefined && !(/^[0-9]{1,19}$/.test(expected) && acceptable(BigInt(expected)))) {
    throw new AppError("The price of the station has changed", 409, "PRICE_CHANGED");
  }
}

/** At stations of the factions the fee depends on the standing and on the kind of the station. */
const npcFee = (points: number, factionId: string) =>
  Math.round(
    tradeConfig.feeBasisPoints[standing(points).level] * stationKindOf(factionId).marketFeeFactor,
  );

function distanceTo(target: SystemLocation, places: readonly SystemLocation[]): number | null {
  if (places.length === 0) return null;
  return Math.round(Math.min(...places.map((place) => distanceBetween(place, target))) * 10) / 10;
}

interface ShopOwner {
  readonly owner_type: string;
  readonly owner_id: string;
}

/** Offers and shops of a crew are managed for it. The market checks membership and rights. */
const ownerActor = (playerId: string, owner: ShopOwner | undefined): MarketActor =>
  owner?.owner_type === "crew"
    ? { type: "crew", id: owner.owner_id, memberId: playerId }
    : { type: "player", id: playerId };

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
    private readonly stores: StationStorageService,
    private readonly inventory: InventoryService,
    private readonly regions: RegionService,
    private readonly seed: string,
  ) {}

  async overview(playerId: string): Promise<TradeOverview> {
    const { balance } = await this.wallet(playerId);
    const { containers, docked, crewShipIds } = await this.docked(playerId);
    const crew = await this.crewOf(playerId);
    const ownRows = await this.sql<
      Array<{
        id: string;
        shop_id: string;
        station_id: string;
        station_name: string;
        item_name: string;
        unit_price: string;
        remaining_quantity: number;
        side: "sell" | "buy";
        delivered: number;
      }>
    >`SELECT offer.id, offer.shop_id, offer.offer_side AS side, shop.station_id, station.name AS station_name,
        definition.display_name AS item_name, offer.unit_price_minor_units::text AS unit_price,
        offer.remaining_quantity, COALESCE(escrow.quantity, 0) AS delivered
      FROM market_offers offer
      LEFT JOIN market_offer_escrow escrow ON escrow.offer_id = offer.id
      JOIN market_shops shop ON shop.id = offer.shop_id
      JOIN stations station ON station.id = shop.station_id
      JOIN item_definitions definition
        ON definition.item_id = offer.item_id AND definition.version = offer.definition_version
      WHERE ${this.owned(playerId, crew)}
        AND (offer.status = 'open' OR (offer.offer_side = 'buy' AND escrow.quantity > 0))
      ORDER BY offer.created_at, offer.id`;
    const items = await this.items();
    const toOwn = (offer: (typeof ownRows)[number]): OwnOfferView => ({
      id: offer.id,
      shopId: offer.shop_id,
      stationId: offer.station_id,
      stationName: offer.station_name,
      itemName: offer.item_name,
      unitPriceMinorUnits: offer.unit_price,
      remainingQuantity: offer.remaining_quantity,
    });
    const reputations = await this.factions.reputations(playerId);
    const stores = await this.stores.list(playerId);
    const stations: TradeStationView[] = [];
    const controller = await this.factions.territories(
      docked.map((entry) => entry.location.sector),
    );
    for (const { location, containerIds } of docked) {
      const faction = controller(location);
      const points = reputations.get(faction.id) ?? 0;
      for (const station of await this.tradeStations(location)) {
        const store = stores.find((entry) => entry.stationId === station.id);
        const market = await this.marketOf(playerId, crew, station, location, points, true);
        const npc = station.operatorType === "npc";
        if (market.region)
          await this.market.book.note(playerId, station.id, location, market.region);
        stations.push({
          id: station.id,
          name: station.name,
          systemId: location.systemId,
          systemName: location.name,
          factionName: faction.name,
          operatorType: station.operatorType,
          kind: npc ? { ...stationKindOf(faction.id), ...stationView(faction.id) } : null,
          feeBasisPoints: npc
            ? npcFee(points, faction.id)
            : await this.operatorFee(station, playerId),
          storageOpeningMinorUnits:
            !store && station.services.includes("storage")
              ? String(stationStorageConfig.openingMinorUnits)
              : null,
          containerIds: [...(store ? [store.container.id] : []), ...containerIds],
          purchasePrices: market.region ? purchasePrices(market.region) : {},
          ...market,
        });
      }
    }
    const shops = await this.shops(
      playerId,
      crew,
      reputations,
      stations,
      docked.map((entry) => entry.location),
      stores,
    );
    return {
      crew,
      currency: tradeConfig.currency,
      balanceMinorUnits: balance,
      stations,
      containers: [
        ...stores.map((store) => ({
          ...store.container,
          crew: false,
          name: shops.find((shop) => shop.stationId === store.stationId)?.stationName ?? null,
        })),
        ...containers.map((container) => ({
          ...container,
          crew: crewShipIds.includes(container.ownerId),
        })),
      ],
      shops,
      ownOffers: ownRows.filter((offer) => offer.side === "sell").map(toOwn),
      ownRequests: ownRows
        .filter((offer) => offer.side === "buy")
        .map((offer) => ({ ...toOwn(offer), deliveredQuantity: offer.delivered })),
      items: [...items],
      costs: {
        player: await this.market.book.costs({ type: "player", id: playerId }),
        crew: crew ? await this.market.book.costs({ type: "crew", id: crew.id }) : {},
      },
    };
  }

  /** Prices at visited stations and own trades. */
  async book(playerId: string): Promise<TradeBookView> {
    const travel = await this.travel.overview(playerId);
    const crew = await this.crewOf(playerId);
    const places = travel.ships.filter((ship) => !ship.trip).map((ship) => ship.location);
    return this.market.book.view(playerId, crew?.id ?? null, places);
  }

  /** The course of prices at the station where one of the ships is. */
  async priceHistory(playerId: string, stationId: string): Promise<PriceHistoryView> {
    const { station, location } = await this.assertDocked(playerId, stationId);
    if (station.operatorType !== "npc") return { points: [] };
    const points = await this.reputation(playerId, location);
    const history = await this.regions.history(location.sector);
    return {
      points: history.map(({ at, stocks }) => ({
        at,
        prices: Object.fromEntries(
          Object.entries(stocks).flatMap(([itemId, stock]) => {
            const base = purchaseBase(station.systemId, itemId, points);
            return base === null
              ? []
              : [[itemId, marketPrice(base, stock + 1, targetStock(itemId))]];
          }),
        ),
      })),
    };
  }

  /** Shows a market without a visit. Trading there still needs a ship or an own storage. */
  async remoteMarket(
    playerId: string,
    sector: SectorCoordinates,
    systemId: string,
  ): Promise<RemoteMarketView> {
    const system = this.galaxy.getSystem(sector, systemId);
    const location = toLocation(sector, system);
    const { docked } = await this.docked(playerId);
    const crew = await this.crewOf(playerId);
    const faction = await this.factions.controller(location);
    const points = (await this.factions.reputations(playerId)).get(faction.id) ?? 0;
    // Looking does not create the station. It appears with the first visit.
    const known = (await this.stations.listInSystem(systemId)).filter(
      (station) => station.status === "operational" && station.services.includes("trade"),
    );
    if (!system.npcPresence && known.length === 0) {
      throw new AppError("There is no trading station in this system", 404, "STATION_NOT_FOUND");
    }
    const stations = await Promise.all(
      known.map(async (station) => {
        const market = await this.marketOf(playerId, crew, station, location, points, false);
        const { region, offers, requests } = market;
        return { name: station.name, region, offers, requests };
      }),
    );
    if (system.npcPresence && !known.some((station) => station.operatorType === "npc")) {
      const { region, tick } = await this.regions.region(sector, false);
      const view = regionView(this.seed, region, tick, systemId, points);
      stations.push({ name: stationName(location), region: view, offers: [], requests: [] });
    }
    return {
      currency: tradeConfig.currency,
      systemName: location.name,
      factionName: faction.name,
      distance: distanceTo(
        location,
        docked.map((entry) => entry.location),
      ),
      stations,
      items: await this.items(),
    };
  }

  async openStorage(input: {
    readonly playerId: string;
    readonly stationId: string;
  }): Promise<void> {
    const { playerId, stationId } = input;
    await this.openWallet(playerId);
    const { station } = await this.assertDocked(playerId, stationId);
    if (!station.services.includes("storage")) {
      throw new AppError("This station offers no storage", 409, "STATION_SERVICE_UNAVAILABLE");
    }
    await this.ownShop({ type: "player", id: playerId }, stationId);
    await this.stores.open(playerId, stationId, (...payment) => this.charge(...payment));
  }

  async expandStorage(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly expansions: number;
  }): Promise<void> {
    await this.stores.expand(input.playerId, input.stationId, input.expansions, (...payment) =>
      this.charge(...payment),
    );
  }

  /** Moves goods between the storages the player has at one place. */
  async moveGoods(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly sourceId: string;
    readonly targetId: string;
    readonly stackId: string;
    readonly quantity: number;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, stationId, sourceId, targetId, stackId, quantity } = input;
    await this.assertDocked(playerId, stationId, sourceId);
    await this.assertDocked(playerId, stationId, targetId);
    await this.inventory.transfer(
      sourceId,
      targetId,
      { type: "player", id: playerId },
      stackId,
      quantity,
      input.idempotencyKey,
    );
  }

  async renameShop(input: {
    readonly playerId: string;
    readonly shopId: string;
    readonly name: string;
  }): Promise<void> {
    const { playerId, shopId } = input;
    const [shop] = await this.sql<Array<{ owner_type: string; owner_id: string }>>`
      SELECT owner_type, owner_id FROM market_shops WHERE id = ${shopId}::uuid`;
    await this.market.renameShop(shopId, input.name, ownerActor(playerId, shop));
  }

  async changePrice(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly unitPriceMinorUnits: string;
  }): Promise<void> {
    const { owner } = await this.offerPlace(input.offerId);
    const actor = ownerActor(input.playerId, owner);
    await this.market.changePrice(input.offerId, input.unitPriceMinorUnits, actor);
  }

  async sellToStation(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly containerId: string;
    readonly stackId: string;
    readonly quantity: number;
    /** Lowest price the player accepts. */
    readonly expectedUnitPrice?: string | undefined;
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
    const points = await this.reputation(input.playerId, location);
    await this.regions.region(location.sector, true);
    const actor = await this.trader(input.playerId, input.containerId);
    await this.market.sellToStation({
      stationId: input.stationId,
      inventoryContainerId: input.containerId,
      stackId: input.stackId,
      quantity: input.quantity,
      currencyCode: tradeConfig.currency.code,
      treasuryAccountId,
      unitPrice: async (tx, itemId, quantity) => {
        const base = purchaseBase(station.systemId, itemId, points);
        if (base === null) return null;
        const stock = await this.regions.change(tx, location.sector, itemId, quantity);
        const price = marketPrice(base, stock, targetStock(itemId));
        assertPrice(input.expectedUnitPrice, (expected) => BigInt(price) >= expected);
        return price;
      },
      onSold: async (tx, total) => {
        if (actor.type === "crew" && !actor.memberId) return;
        await this.factions.goodsSold(tx, input.playerId, location, total);
      },
      actor,
      idempotencyKey: input.idempotencyKey,
    });
  }

  /**
   * Sells several stacks one after another. Each sale stands on its own: if a price has changed,
   * everything before stays sold, and repeating the request sells only the rest.
   */
  async sellCargo(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly sales: ReadonlyArray<{
      readonly containerId: string;
      readonly stackId: string;
      readonly quantity: number;
      readonly expectedUnitPrice?: string | undefined;
    }>;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, stationId, idempotencyKey } = input;
    for (const sale of input.sales) {
      const digest = createHash("sha256").update(`${idempotencyKey}/${sale.stackId}`);
      await this.sellToStation({
        ...sale,
        playerId,
        stationId,
        idempotencyKey: "cargo:" + digest.digest("hex"),
      });
    }
  }

  /** Buys from the regional stock at the price after the purchase. */
  async buyFromStation(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly containerId: string;
    readonly itemId: string;
    readonly quantity: number;
    /** Highest price the player accepts. */
    readonly expectedUnitPrice?: string | undefined;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, stationId, containerId } = input;
    const { accountId, treasuryAccountId } = await this.wallet(playerId);
    const { station, location } = await this.assertDocked(playerId, stationId, containerId);
    const points = await this.reputation(playerId, location);
    await this.regions.region(location.sector, true);
    const actor = await this.trader(playerId, containerId);
    await this.market.buyFromStation({
      stationId,
      inventoryContainerId: containerId,
      itemId: input.itemId,
      quantity: input.quantity,
      buyerAccountId: actor.type === "crew" ? await this.crewAccount(actor.id) : accountId,
      treasuryAccountId,
      unitPrice: async (tx, itemId, quantity) => {
        const base =
          station.operatorType === "npc" ? saleBase(station.systemId, itemId, points) : null;
        if (base === null) return null;
        const { sector } = location;
        const stock = await this.regions.change(tx, sector, itemId, -quantity, reserve(itemId));
        const price = marketPrice(base, stock, targetStock(itemId));
        assertPrice(input.expectedUnitPrice, (expected) => BigInt(price) <= expected);
        return price;
      },
      actor,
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
    await this.assertManaged(input.playerId, input.stationId, input.containerId);
    const actor = await this.trader(input.playerId, input.containerId);
    await this.market.createSellOffer({
      shopId: await this.ownShop(actor, input.stationId),
      inventoryContainerId: input.containerId,
      stackId: input.stackId,
      quantity: input.quantity,
      currencyCode: tradeConfig.currency.code,
      unitPriceMinorUnits: input.unitPriceMinorUnits,
      actor,
      idempotencyKey: input.idempotencyKey,
    });
  }

  async purchase(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly containerId: string;
    readonly quantity: number;
    readonly expectedUnitPrice?: string | undefined;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { treasuryAccountId } = await this.wallet(input.playerId);
    const { stationId, owner } = await this.offerPlace(input.offerId);
    const place = await this.assertDocked(input.playerId, stationId, input.containerId);
    await this.market.purchaseSellOffer({
      offerId: input.offerId,
      buyerInventoryId: input.containerId,
      quantity: input.quantity,
      expectedUnitPrice: input.expectedUnitPrice,
      fee: await this.fee(treasuryAccountId, owner.owner_id, place),
      actor: await this.trader(input.playerId, input.containerId),
      idempotencyKey: input.idempotencyKey,
    });
  }

  async cancelOffer(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly containerId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { stationId, owner } = await this.offerPlace(input.offerId);
    await this.assertManaged(input.playerId, stationId, input.containerId);
    await this.market.cancelSellOffer({
      offerId: input.offerId,
      destinationInventoryId: input.containerId,
      actor: ownerActor(input.playerId, owner),
      idempotencyKey: input.idempotencyKey,
    });
  }

  /** Needs a docked ship or an own storage at the station, because offers belong to its market. */
  async createRequest(input: {
    readonly playerId: string;
    readonly stationId: string;
    readonly itemId: string;
    readonly quantity: number;
    readonly unitPriceMinorUnits: string;
    /** The treasury of the crew reserves the money, and the goods belong to the crew. */
    readonly forCrew: boolean;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, stationId, forCrew, ...offer } = input;
    await this.wallet(playerId);
    await this.assertManaged(playerId, stationId);
    const crew = forCrew ? await this.crewOf(playerId) : null;
    if (forCrew && !crew) {
      throw new AppError("You are not in a crew", 409, "NOT_IN_CREW");
    }
    const actor: MarketActor = crew
      ? { type: "crew", id: crew.id, memberId: playerId }
      : { type: "player", id: playerId };
    await this.market.createBuyOffer({
      ...offer,
      shopId: await this.ownShop(actor, stationId),
      currencyCode: tradeConfig.currency.code,
      actor,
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
    const { treasuryAccountId } = await this.wallet(playerId);
    const { stationId } = await this.offerPlace(input.offerId);
    const place = await this.assertDocked(playerId, stationId, containerId);
    const actor = await this.trader(playerId, containerId);
    await this.market.fulfilBuyOffer({
      ...delivery,
      fee: await this.fee(treasuryAccountId, actor.id, place),
      inventoryContainerId: containerId,
      actor,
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
    const { stationId, owner } = await this.offerPlace(input.offerId);
    await this.assertManaged(playerId, stationId, containerId);
    await this.market.collectBuyOffer({
      ...collection,
      destinationInventoryId: containerId,
      actor: ownerActor(playerId, owner),
    });
  }

  /** Works from everywhere, because only money moves. */
  async cancelRequest(input: {
    readonly playerId: string;
    readonly offerId: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, ...offer } = input;
    const { owner } = await this.offerPlace(input.offerId);
    await this.market.cancelBuyOffer({ ...offer, actor: ownerActor(playerId, owner) });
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

  /** Makes sure that the player has an account. */
  async openWallet(playerId: string): Promise<void> {
    await this.wallet(playerId);
  }

  /** Storages aboard the player's docked ships, by system. */
  async dockedStorages(playerId: string) {
    return (await this.docked(playerId)).docked;
  }

  private items() {
    return this.sql<Array<{ id: string; name: string }>>`
      SELECT DISTINCT ON (item_id) item_id AS id, display_name AS name
      FROM item_definitions WHERE item_id NOT LIKE 'mission.%'
        AND item_id NOT LIKE 'contract.%' ORDER BY item_id, version DESC`;
  }

  /** Offers and shops of the player and, if there is one, of the crew. */
  private owned(playerId: string, crew: CrewTradeView | null) {
    return this.sql`(shop.owner_type = 'player' AND shop.owner_id = ${playerId}
      OR shop.owner_type = 'crew' AND shop.owner_id = ${crew?.id ?? null})`;
  }

  private async crewOf(playerId: string): Promise<CrewTradeView | null> {
    const [crew] = await this.sql<Array<{ id: string; name: string; balance: string }>>`
      SELECT crew.id, crew.name, account.balance_minor_units::text AS balance
      FROM crew_members member JOIN crews crew ON crew.id = member.crew_id
      JOIN currency_accounts account
        ON account.owner_type = 'crew' AND account.owner_id = crew.id::text
      WHERE member.player_id = ${playerId}::uuid`;
    if (!crew) return null;
    const { id, name, balance } = crew;
    return {
      id,
      name,
      balanceMinorUnits: balance,
      mayTrade: await hasCrewRight(this.sql, id, playerId, "trade"),
      mayManageOffers: await hasCrewRight(this.sql, id, playerId, "trade_offers"),
    };
  }

  /** The hold of a crew ship trades for the crew, every other storage for the player. */
  private async trader(playerId: string, containerId: string): Promise<MarketActor> {
    const crewId = await crewOfHold(this.sql, containerId);
    // On a route the crew acts itself.
    if (crewId === playerId) return { type: "crew", id: crewId };
    return crewId
      ? { type: "crew", id: crewId, memberId: playerId }
      : { type: "player", id: playerId };
  }

  private async crewAccount(crewId: string): Promise<string> {
    const [account] = await this.sql<Array<{ id: string }>>`SELECT id FROM currency_accounts
      WHERE owner_type = 'crew' AND owner_id = ${crewId}
        AND currency_code = ${tradeConfig.currency.code}`;
    if (!account) throw new Error("The crew has no money account");
    return account.id;
  }

  private async shops(
    playerId: string,
    crew: CrewTradeView | null,
    reputations: ReadonlyMap<string, number>,
    stations: readonly TradeStationView[],
    places: readonly SystemLocation[],
    stores: readonly StationStorageView[],
  ): Promise<ShopView[]> {
    const rows = await this.sql<
      Array<{
        id: string;
        owner_type: "player" | "crew";
        shop_name: string;
        station_id: string;
        station_name: string;
        system_id: string;
        operator_type: StationView["operatorType"];
        sector: SectorCoordinates;
      }>
    >`SELECT shop.id, shop.owner_type, shop.shop_name, shop.station_id, station.name AS station_name,
        station.system_id, station.operator_type,
        json_build_object('x', world.sector_x, 'y', world.sector_y, 'z', world.sector_z) AS sector
      FROM market_shops shop JOIN stations station ON station.id = shop.station_id
      JOIN world_systems world ON world.system_id = station.system_id
      WHERE ${this.owned(playerId, crew)}
      ORDER BY shop.created_at, shop.id`;
    return Promise.all(
      rows.map(async (row) => {
        const location = toLocation(row.sector, this.galaxy.getSystem(row.sector, row.system_id));
        const store =
          row.owner_type === "player"
            ? stores.find((entry) => entry.stationId === row.station_id)
            : undefined;
        const points = reputations.get((await this.factions.controller(location)).id) ?? 0;
        const station = {
          id: row.station_id,
          systemId: row.system_id,
          operatorType: row.operator_type,
        };
        const { suggestions } =
          stations.find((entry) => entry.id === row.station_id) ??
          (await this.marketOf(playerId, crew, station, location, points, false));
        return {
          suggestions,
          id: row.id,
          crew: row.owner_type === "crew",
          name: row.shop_name,
          stationId: row.station_id,
          stationName: row.station_name,
          systemName: location.name,
          distance: distanceTo(location, places),
          docked: places.some((place) => place.systemId === row.system_id),
          storage: store
            ? {
                containerId: store.container.id,
                expansions: store.expansions,
                expansionMinorUnits: store.expansionMinorUnits,
              }
            : null,
        };
      }),
    );
  }

  private async reputation(playerId: string, location: SystemLocation): Promise<number> {
    const { id } = await this.factions.controller(location);
    return (await this.factions.reputations(playerId)).get(id) ?? 0;
  }

  /** Offers, regional economy and price suggestions of one station. */
  private async marketOf(
    playerId: string,
    crew: CrewTradeView | null,
    station: Pick<StationView, "id" | "systemId" | "operatorType">,
    location: SystemLocation,
    points: number,
    keep: boolean,
  ) {
    const list = async (side: "sell" | "buy") => {
      const offers = await this.market.listOffers(station.id, side);
      const own = await this.sql<Array<{ id: string; owner_type: string }>>`
        SELECT id, owner_type FROM market_shops shop
        WHERE station_id = ${station.id}::uuid AND ${this.owned(playerId, crew)}`;
      const ownedBy = (shopId: string, type: string) =>
        own.some((shop) => shop.id === shopId && shop.owner_type === type);
      return offers.map((offer) => ({
        ...offer,
        own: ownedBy(offer.shopId, "player"),
        crew: ownedBy(offer.shopId, "crew"),
      }));
    };
    const { sector } = location;
    const [offers, requests, state, recent] = await Promise.all([
      list("sell"),
      list("buy"),
      station.operatorType === "npc" ? this.regions.region(sector, keep) : null,
      this.sql<Array<{ item_id: string; price: number }>>`SELECT sale.item_id,
          (SUM(sale.total_price_minor_units) / SUM(sale.quantity))::float8 AS price
        FROM world_systems world JOIN stations station ON station.system_id = world.system_id
        JOIN market_shops shop ON shop.station_id = station.id
        JOIN market_offers offer ON offer.shop_id = shop.id
        JOIN market_transactions sale ON sale.offer_id = offer.id
        WHERE world.sector_x = ${sector.x} AND world.sector_y = ${sector.y}
          AND world.sector_z = ${sector.z}
          AND sale.occurred_at > now() - make_interval(days => ${tradeConfig.adviceDays})
        GROUP BY sale.item_id`,
    ]);
    const region = state
      ? regionView(this.seed, state.region, state.tick, station.systemId, points)
      : null;
    const prices = new Map(recent.map((row) => [row.item_id, row.price]));
    const suggestions = suggestPrices({ region, offers, requests, recent: prices });
    return { region, offers, requests, suggestions };
  }

  private async fee(
    treasuryAccountId: string,
    sellerId: string,
    { station, location }: { station: StationView; location: SystemLocation },
  ): Promise<MarketFee> {
    if (station.operatorType === "npc") {
      const { id } = await this.factions.controller(location);
      const points = (await this.factions.reputations(sellerId)).get(id) ?? 0;
      return { accountId: treasuryAccountId, basisPoints: npcFee(points, id) };
    }
    const { operatorType, operatorId } = station;
    const [account] = await this.sql<Array<{ id: string }>>`SELECT id FROM currency_accounts
      WHERE owner_type = ${operatorType} AND owner_id = ${operatorId}
        AND currency_code = ${tradeConfig.currency.code}`;
    if (!account) return { accountId: treasuryAccountId, basisPoints: 0 };
    return {
      accountId: account.id,
      crewId: operatorType === "crew" ? operatorId! : undefined,
      basisPoints: await this.operatorFee(station, sellerId),
    };
  }

  /** The operator of a market sets its fee and does not pay it. */
  private async operatorFee(station: StationView, sellerId: string): Promise<number> {
    if (station.operatorId === sellerId) return 0;
    const [service] = await this.sql<Array<{ fee: number | null }>>`
      SELECT (configuration->>'feeBasisPoints')::int AS fee FROM station_services
      WHERE station_id = ${station.id}::uuid AND service_type = 'trade'`;
    return service?.fee ?? 0;
  }

  /**
   * Opens the player's account on first use and pays the starting balance exactly once. A crew on
   * a route uses its treasury.
   */
  private async wallet(
    playerId: string,
  ): Promise<{ balance: string; accountId: string; treasuryAccountId: string }> {
    const { code, name, fractionDigits } = tradeConfig.currency;
    const accounts = () => this.sql<Array<{ id: string; owner_type: string; balance: string }>>`
      SELECT id, owner_type, balance_minor_units::text AS balance FROM currency_accounts
      WHERE currency_code = ${code}
        AND ((owner_type = 'treasury' AND owner_id = ${tradeConfig.treasuryId})
          OR (owner_type IN ('player', 'crew') AND owner_id = ${playerId}))`;
    const grantKey = "starting-balance:" + playerId;
    const [granted] = await this.sql`SELECT 1 FROM money_operations
      WHERE idempotency_key = ${grantKey}`;
    if (!granted && !(await accounts()).some((entry) => entry.owner_type === "crew")) {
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
    const player = rows.find((entry) => entry.owner_type !== "treasury");
    if (!treasury || !player) throw new Error("Money accounts are missing");
    return { balance: player.balance, accountId: player.id, treasuryAccountId: treasury.id };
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
    const crewShipIds = ships.filter((ship) => ship.crewId).map((ship) => ship.id);
    return { containers, docked: [...docked.values()], crewShipIds };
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
        name: stationName(location),
        type: "orbital",
        operatorType: "npc",
        services: ["trade", "storage", "refuel", "crafting", "repair"],
      });
    } catch (error) {
      // Another request may have created the station at the same moment.
      if (!(error instanceof AppError) || error.code !== "STATION_EXISTS") throw error;
    }
    return list();
  }

  private async offerPlace(offerId: string): Promise<{ stationId: string; owner: ShopOwner }> {
    const [row] = await this.sql<Array<ShopOwner & { station_id: string }>>`
      SELECT shop.station_id, shop.owner_type, shop.owner_id
      FROM market_offers offer JOIN market_shops shop ON shop.id = offer.shop_id
      WHERE offer.id = ${offerId}::uuid`;
    if (!row) throw new AppError("Market offer not found", 404, "OFFER_NOT_FOUND");
    return { stationId: row.station_id, owner: row };
  }

  async assertDocked(
    playerId: string,
    stationId: string,
    containerId?: string,
  ): Promise<{ station: StationView; location: SystemLocation }> {
    const station = await this.stations.get(stationId);
    const { docked } = await this.docked(playerId);
    const here = docked.find((entry) => entry.location.systemId === station.systemId);
    const reachable =
      here &&
      (containerId === undefined ||
        here.containerIds.includes(containerId) ||
        (await this.storeAt(playerId, stationId)) === containerId);
    if (!reachable) {
      throw new AppError("Your ship must be docked at this station", 409, "NOT_DOCKED");
    }
    return { station, location: here.location };
  }

  /** Like `assertDocked`, but an own storage at the station also counts. */
  private async assertManaged(
    playerId: string,
    stationId: string,
    containerId?: string,
  ): Promise<void> {
    const store = await this.storeAt(playerId, stationId);
    if (store && (containerId === undefined || containerId === store)) return;
    await this.assertDocked(playerId, stationId, containerId);
  }

  private async storeAt(playerId: string, stationId: string): Promise<string | undefined> {
    const [store] = await this.sql<Array<{ id: string }>>`SELECT container_id AS id
      FROM station_storages WHERE station_id = ${stationId}::uuid AND player_id = ${playerId}`;
    return store?.id;
  }

  private async ownShop(actor: MarketActor, stationId: string): Promise<string> {
    const find = async () => {
      const [shop] = await this.sql<Array<{ id: string }>>`SELECT id FROM market_shops
        WHERE station_id = ${stationId}::uuid AND owner_type = ${actor.type}
          AND owner_id = ${actor.id}
        ORDER BY created_at, id LIMIT 1`;
      return shop?.id;
    };
    const existing = await find();
    if (existing) return existing;
    const [owner] =
      actor.type === "crew"
        ? await this.sql<Array<{ name: string }>>`SELECT name FROM crews
            WHERE id = ${actor.id}::uuid`
        : await this.sql<Array<{ name: string }>>`SELECT player_name AS name
            FROM accounts WHERE id = ${actor.id}::uuid`;
    try {
      const shop = await this.market.createShop(
        stationId,
        actor,
        owner?.name ?? "Shop",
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

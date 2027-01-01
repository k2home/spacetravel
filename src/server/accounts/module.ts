import { SalvageService } from "../salvage/service.js";
import type { Sql } from "postgres";
import { AuditLogger } from "../audit.js";
import { systemClock } from "../clock.js";
import type { ModuleContext, ServerModule } from "../modules.js";
import type { ServerConfig } from "../config.js";
import type { HttpRouter } from "../router.js";
import { PostgresAuditSink } from "../persistence/audit.js";
import type { SettingsService } from "../settings/service.js";
import { AdminService } from "../admin/service.js";
import { BalanceService } from "../admin/balance.js";
import { FeedbackService } from "../feedback/service.js";
import type { ServerMonitor } from "../monitor.js";
import { AccountDeletionService } from "./deletion.js";
import { RetentionService } from "./retention.js";
import { AccountService } from "./service.js";
import { WebhookAccountMailer } from "./mailer.js";
import { MailStatusService } from "./mailStatus.js";
import { SmtpAccountMailer } from "./smtpMailer.js";
import { cookieValue, sessionCookieName } from "../http.js";
import { registerAccountRoutes } from "./routes.js";
import type { GalaxyWorldService } from "../world/service.js";
import type { PlayerStateRepository } from "../persistence/repositories.js";
import { PersonalShipService } from "../ships/service.js";
import { TripEvents } from "../navigation/events.js";
import { secureRandom, TravelService } from "../navigation/travel.js";
import { PersonalStorageService } from "../inventory/expansion.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { MiningService } from "../resources/mining.js";
import type { MoneyService } from "../economy/service.js";
import type { MarketService } from "../market/service.js";
import { RegionService } from "../economy/regions.js";
import { TransportContractService } from "../market/contracts.js";
import { DirectTradeService } from "../market/direct.js";
import { StationStorageService } from "../market/stores.js";
import { tradeConfig, TradeService } from "../market/trade.js";
import { BookmarkService } from "../world/bookmarks.js";
import { NamingService } from "../world/naming.js";
import { GuideService } from "../guide/service.js";
import { ResearchService } from "../research/service.js";
import { CraftingService } from "../crafting/service.js";
import { CombatService } from "../combat/service.js";
import { RaidService } from "../bases/raids.js";
import { BaseService } from "../bases/service.js";
import { CrewDevelopmentService } from "../crews/development.js";
import { CrewPlanningService } from "../crews/planning.js";
import { CrewShipService } from "../crews/ships.js";
import { CrewService } from "../crews/service.js";
import { ExplorationService } from "../exploration/service.js";
import { LiveHub } from "../live/hub.js";
import { rateLimit } from "../security.js";
import { IncidentService } from "../factions/incidents.js";
import { FactionService } from "../factions/service.js";
import { MissionService } from "../missions/service.js";
import { LostShipService } from "../ships/losses.js";
import { CrewDefenseService } from "../crews/defense.js";
import { CrewOperationService } from "../crews/operations.js";
import { CrewRouteService } from "../crews/routes.js";
import { OrderService } from "../ships/orders.js";
import { ShipyardService } from "../ships/shipyard.js";
import { LoadoutService } from "../ships/loadouts.js";
import { SupplyService } from "../ships/supplies.js";
import { UpkeepService } from "../ships/upkeep.js";
import { AchievementService } from "../social/achievements.js";
import { SocialService } from "../social/service.js";
import { PushSender } from "../alerts/push.js";
import { AlertService } from "../alerts/service.js";
import { NewsService } from "../world/news.js";
import type { StationService } from "../stations/service.js";

export function createAccountModule(
  config: ServerConfig,
  router: HttpRouter,
  monitor: ServerMonitor,
): ServerModule {
  return {
    name: "accounts-and-sessions",
    register(context: ModuleContext) {
      const sql = context.resolve<Sql>("persistence.client");
      const audit = new AuditLogger(new PostgresAuditSink(sql), systemClock);
      const smtpMailer = config.smtp ? new SmtpAccountMailer(config.smtp) : undefined;
      const mailer =
        smtpMailer ??
        (config.mailWebhookUrl && config.mailWebhookToken
          ? new WebhookAccountMailer(config.mailWebhookUrl, config.mailWebhookToken)
          : undefined);
      const service = new AccountService(
        sql,
        audit,
        mailer,
        config.publicAppUrl,
        config.totpEncryptionKey,
        systemClock,
        config.previousTotpEncryptionKey,
      );
      context.provide("accounts.service", service);
      const galaxy = context.resolve<GalaxyWorldService>("world.galaxy");
      const playerStates = context.resolve<PlayerStateRepository>("persistence.playerStates");
      const ships = new PersonalShipService(playerStates);
      const stations = context.resolve<StationService>("stations.service");
      context.provide("ships.personal", ships);
      const random = config.random ?? secureRandom;
      const inventory = context.resolve<InventoryService>("inventory.service");
      const events = new TripEvents(galaxy, inventory, random);
      const travel = new TravelService(sql, galaxy, ships, undefined, random, events);
      context.provide("navigation.travel", travel);
      const storage = context.resolve<PlayerStorageService>("inventory.storage");
      const mining = new MiningService(sql, galaxy, ships, travel, inventory, storage);
      context.provide("resources.mining", mining);
      const factions = new FactionService(sql, galaxy, travel);
      ships.friendlyFactions = (playerId) => factions.friendly(playerId);
      context.provide("factions.service", factions);
      const regions = new RegionService(sql, galaxy.rootSeed);
      context.provide("economy.regions", regions);
      mining.regions = regions;
      const trade = new TradeService(
        sql,
        galaxy,
        ships,
        travel,
        storage,
        stations,
        context.resolve<MoneyService>("money.service"),
        context.resolve<MarketService>("market.service"),
        factions,
        new StationStorageService(sql, inventory),
        inventory,
        regions,
        galaxy.rootSeed,
      );
      context.provide("market.trade", trade);
      events.pay = async (tx, playerId, credits, key) => {
        // Ships on a route of a crew have no wallet.
        const [player] = await tx`SELECT 1 FROM accounts WHERE id = ${playerId}::uuid`;
        if (!player) return false;
        const amount = String(
          Math.round(Math.abs(credits) * 10 ** tradeConfig.currency.fractionDigits),
        );
        if (credits > 0) await trade.payReward(tx, playerId, amount, key);
        else await trade.charge(tx, playerId, amount, key);
        return true;
      };
      const directTrades = new DirectTradeService(
        sql,
        travel,
        inventory,
        context.resolve<MoneyService>("money.service"),
        trade,
      );
      context.provide("market.direct", directTrades);
      const contracts = new TransportContractService(
        sql,
        inventory,
        context.resolve<MoneyService>("money.service"),
        travel,
        trade,
      );
      context.provide("market.contracts", contracts);
      const shipyard = new ShipyardService(
        sql,
        ships,
        storage,
        inventory,
        mining,
        trade,
        context.resolve<MoneyService>("money.service"),
        factions,
        travel,
      );
      context.provide("ships.shipyard", shipyard);
      const crafting = new CraftingService(
        sql,
        ships,
        storage,
        inventory,
        trade,
        undefined,
        random,
      );
      context.provide("crafting.service", crafting);
      const research = new ResearchService(sql, inventory, trade, factions);
      context.provide("research.service", research);
      const guide = new GuideService(sql, ships, travel, trade);
      context.provide("guide.service", guide);
      const incidents = new IncidentService(
        sql,
        galaxy,
        ships,
        travel,
        storage,
        inventory,
        trade,
        factions,
        regions,
      );
      context.provide("factions.incidents", incidents);
      const missions = new MissionService(
        sql,
        galaxy,
        ships,
        travel,
        storage,
        inventory,
        trade,
        factions,
      );
      context.provide("missions.service", missions);
      const combat = new CombatService(
        sql,
        ships,
        storage,
        inventory,
        trade,
        context.resolve<MoneyService>("money.service"),
        random,
      );
      context.provide("combat.service", combat);
      const exploration = new ExplorationService(
        sql,
        galaxy,
        ships,
        travel,
        storage,
        inventory,
        trade,
        factions,
      );
      context.provide("exploration.service", exploration);
      const personalStorage = new PersonalStorageService(sql, trade);
      context.provide("inventory.expansion", personalStorage);
      const crews = new CrewService(
        sql,
        context.resolve<MoneyService>("money.service"),
        trade,
        inventory,
      );
      const deletion = new AccountDeletionService(
        sql,
        service,
        crews,
        context.resolve<MoneyService>("money.service"),
        audit,
      );
      deletion.releaseContracts = (tx, playerId) => contracts.release(tx, playerId);
      context.provide("accounts.deletion", deletion);
      context.provide("accounts.retention", new RetentionService(sql));
      const bases = new BaseService(
        sql,
        galaxy,
        ships,
        travel,
        storage,
        inventory,
        trade,
        context.resolve<MoneyService>("money.service"),
        crews,
        factions,
      );
      context.provide("bases.service", bases);
      const naming = new NamingService(sql, galaxy, undefined, random);
      bases.founded = (tx, playerId, location) => naming.founded(tx, playerId, location);
      context.provide("world.naming", naming);
      const bookmarks = new BookmarkService(sql, galaxy);
      const loadouts = new LoadoutService(sql, ships, shipyard);
      context.provide("ships.loadouts", loadouts);
      const raids = new RaidService(sql, galaxy, inventory, crews, undefined, random);
      context.provide("bases.raids", raids);
      const social = new SocialService(sql, audit);
      context.provide("social.service", social);
      const alerts = new AlertService(
        sql,
        galaxy,
        // Browsers only accept messages from addresses with HTTPS.
        config.publicAppUrl?.startsWith("https:")
          ? new PushSender(sql, new URL(config.publicAppUrl).origin)
          : null,
        config.publicAppUrl ? (mailer ?? null) : null,
        config.publicAppUrl,
      );
      context.provide("alerts.service", alerts);
      const achievements = new AchievementService(sql);
      context.provide("social.achievements", achievements);
      context.provide("crews.service", crews);
      const planning = new CrewPlanningService(sql, crews);
      context.provide("crews.planning", planning);
      const crewShips = new CrewShipService(sql, crews, ships, shipyard);
      context.provide("crews.ships", crewShips);
      const upkeep = new UpkeepService(sql, trade, crews);
      travel.fuelMarket = upkeep;
      context.provide("ships.upkeep", upkeep);
      const supplies = new SupplyService(sql, ships, storage, inventory, travel, trade);
      travel.restock = (tx, playerId, shipIds) => supplies.restock(tx, playerId, shipIds);
      context.provide("ships.supplies", supplies);
      const lostShips = new LostShipService(sql, trade, crews);
      context.provide("ships.lost", lostShips);
      const salvage = new SalvageService(
        sql,
        ships,
        travel,
        storage,
        inventory,
        trade,
        context.resolve<MoneyService>("money.service"),
        crews,
      );
      context.provide("ships.salvage", salvage);
      const orders = new OrderService(sql, galaxy, ships, travel, trade, mining, combat, inventory);
      context.provide("ships.orders", orders);
      const crewRoutes = new CrewRouteService(sql, crews, orders);
      context.provide("crews.routes", crewRoutes);
      const operations = new CrewOperationService(
        sql,
        crews,
        galaxy,
        orders,
        inventory,
        undefined,
        random,
      );
      context.provide("crews.operations", operations);
      const defense = new CrewDefenseService(sql, crews, galaxy, operations);
      context.provide("crews.defense", defense);
      const development = new CrewDevelopmentService(sql, crews, inventory, trade);
      context.provide("crews.development", development);
      const secureCookies = config.secureCookies ?? config.nodeEnv === "production";
      // As for the interface: a wide limit for the address and a narrow one for the session.
      const addressLimit = rateLimit({ capacity: 600, refillPerSecond: 10 });
      const sessionLimit = rateLimit({
        capacity: 30,
        refillPerSecond: 0.5,
        key: (request) => cookieValue(request, sessionCookieName(secureCookies)) ?? "none",
      });
      context.provide(
        "live.hub",
        new LiveHub({
          sql,
          authenticate: async (request) => {
            const token = cookieValue(request, sessionCookieName(secureCookies));
            return token ? service.authenticateSession(token) : null;
          },
          activeSessions: (ids) => service.activeSessions(ids),
          limitHandshake: (request) =>
            addressLimit({ request }, () => sessionLimit({ request }, async () => {})),
          ...(config.publicAppUrl ? { publicAppUrl: config.publicAppUrl } : {}),
        }),
      );
      const admin = new AdminService(
        sql,
        context.resolve<MoneyService>("money.service"),
        incidents,
        regions,
        monitor,
        () => context.resolve<LiveHub>("live.hub").size,
      );
      context.provide("admin.service", admin);
      const balance = new BalanceService(sql);
      context.provide("admin.balance", balance);
      const feedback = new FeedbackService(sql);
      context.provide("feedback.service", feedback);
      registerAccountRoutes(router, service, {
        secureCookies,
        deletion,
        admin,
        balance,
        feedback,
        settings: context.resolve<SettingsService>("settings.service"),
        galaxy,
        ships,
        stations,
        travel,
        mining,
        trade,
        directTrades,
        contracts,
        shipyard,
        crafting,
        research,
        guide,
        naming,
        bookmarks,
        loadouts,
        missions,
        factions,
        incidents,
        combat,
        exploration,
        bases,
        planning,
        crewShips,
        crewRoutes,
        operations,
        defense,
        upkeep,
        supplies,
        lostShips,
        salvage,
        orders,
        development,
        social,
        achievements,
        alerts,
        news: new NewsService(sql),
        crews,
        inventory,
        storage,
        personalStorage,
        mail: new MailStatusService(
          config.smtp,
          smtpMailer,
          config.updateAgentUrl && config.updateAgentToken
            ? { url: config.updateAgentUrl, token: config.updateAgentToken }
            : undefined,
          config.publicAppUrl,
        ),
        ...(config.updateAgentUrl ? { updateAgentUrl: config.updateAgentUrl } : {}),
        ...(config.updateAgentToken ? { updateAgentToken: config.updateAgentToken } : {}),
      });
    },
    close() {
      // The PostgreSQL module owns and closes the shared connection.
    },
  };
}

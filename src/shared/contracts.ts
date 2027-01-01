/**
 * The contract between client and server: what the client reads from which address.
 *
 * It only consists of types. The server may send nothing else (`reply`), and the client can only
 * read a type from an address that really delivers it (`ApiUrl`). A difference between both sides
 * is therefore an error of the type check. Client and server always ship together, so the version of
 * the contract is the version of the release (`x-client-version`).
 */
import type { AccountDeletionService } from "../server/accounts/deletion.js";
import type { MailStatusService } from "../server/accounts/mailStatus.js";
import type { AccountService } from "../server/accounts/service.js";
import type { AdminService } from "../server/admin/service.js";
import type { BalanceService } from "../server/admin/balance.js";
import type { FeedbackService } from "../server/feedback/service.js";
import type { BaseService } from "../server/bases/service.js";
import type { CombatService } from "../server/combat/service.js";
import type { CraftingService } from "../server/crafting/service.js";
import type { CrewDefenseService } from "../server/crews/defense.js";
import type { CrewDevelopmentService } from "../server/crews/development.js";
import type { CrewOperationService } from "../server/crews/operations.js";
import type { CrewPlanningService } from "../server/crews/planning.js";
import type { CrewRouteService } from "../server/crews/routes.js";
import type { CrewService } from "../server/crews/service.js";
import type { CrewShipService } from "../server/crews/ships.js";
import type { ExplorationService } from "../server/exploration/service.js";
import type { IncidentService } from "../server/factions/incidents.js";
import type { FactionService } from "../server/factions/service.js";
import type { codexFigures } from "../server/guide/codex.js";
import type { GuideService } from "../server/guide/service.js";
import type { PlayerStorageService } from "../server/inventory/storage.js";
import type { TransportContractService } from "../server/market/contracts.js";
import type { DirectTradeService } from "../server/market/direct.js";
import type { TradeService } from "../server/market/trade.js";
import type { LoadoutService } from "../server/ships/loadouts.js";
import type { MissionService } from "../server/missions/service.js";
import type { TravelService } from "../server/navigation/travel.js";
import type { ResearchService } from "../server/research/service.js";
import type { MiningService } from "../server/resources/mining.js";
import type { SalvageService } from "../server/salvage/service.js";
import type { LostShipService } from "../server/ships/losses.js";
import type { OrderService } from "../server/ships/orders.js";
import type { PersonalShipService } from "../server/ships/service.js";
import type { ShipyardService } from "../server/ships/shipyard.js";
import type { SupplyService } from "../server/ships/supplies.js";
import type { UpkeepService } from "../server/ships/upkeep.js";
import type { SettingsService } from "../server/settings/service.js";
import type { AlertService } from "../server/alerts/service.js";
import type { AchievementService } from "../server/social/achievements.js";
import type { SocialService } from "../server/social/service.js";
import type { PublicSector, PublicSystem } from "../server/world/public.js";
import type { BookmarkService } from "../server/world/bookmarks.js";
import type { NewsService } from "../server/world/news.js";
import type { NamingService } from "../server/world/naming.js";
import type { GalaxyWorldService } from "../server/world/service.js";

type Result<Service, Method extends keyof Service> = Service[Method] extends (
  ...input: never[]
) => infer Output
  ? Awaited<Output>
  : never;

export interface ApiResponses {
  "/api/account/csrf": { csrfToken: string };
  "/api/account/deletion": Result<AccountDeletionService, "status">;
  "/api/account/me": { account: Result<AccountService, "getProfile"> };
  "/api/account/sessions": { sessions: Result<AccountService, "listSessions"> };
  "/api/admin/audit": { events: Result<AdminService, "audit"> };
  "/api/admin/balance": Result<BalanceService, "overview">;
  "/api/admin/diagnostics": Result<AdminService, "diagnose">;
  "/api/admin/economy": Result<AdminService, "economy">;
  "/api/admin/feedback": { feedback: Result<FeedbackService, "list"> };
  "/api/admin/invites": { invites: Result<AccountService, "listInvites"> };
  "/api/admin/mail": Result<MailStatusService, "status">;
  "/api/admin/player": Result<AdminService, "player">;
  "/api/admin/players": { players: Result<AdminService, "players"> };
  "/api/admin/reports": { reports: Result<AdminService, "reports"> };
  "/api/admin/settings": Result<SettingsService, "overview">;
  "/api/admin/status": Result<AdminService, "status">;
  "/api/admin/world": Result<AdminService, "world">;
  "/api/auth/registration": Result<AccountService, "registrationStatus">;
  "/api/bases": Result<BaseService, "overview">;
  "/api/bases/on-planet": Result<BaseService, "onPlanet">;
  "/api/codex": ReturnType<typeof codexFigures>;
  "/api/crafting": Result<CraftingService, "overview">;
  "/api/crew": Result<CrewService, "overview">;
  "/api/crew/defense": Result<CrewDefenseService, "overview">;
  "/api/crew/development": Result<CrewDevelopmentService, "overview">;
  "/api/crew/operations": Result<CrewOperationService, "overview">;
  "/api/crew/planning": Result<CrewPlanningService, "overview">;
  "/api/crew/ships": Result<CrewShipService, "overview">;
  "/api/crew/ships/lost": Result<LostShipService, "ofCrew">;
  "/api/crew/ships/orders": Result<CrewRouteService, "overview">;
  "/api/crews": { crews: Result<CrewService, "directory"> };
  "/api/ships/loadouts": Result<LoadoutService, "list">;
  "/api/encounters": Result<CombatService, "overview">;
  "/api/encounters/forecast": Result<CombatService, "forecast">;
  "/api/exploration/ground": Result<ExplorationService, "ground">;
  "/api/exploration/hints": Result<ExplorationService, "hints">;
  "/api/exploration/log": Result<ExplorationService, "log">;
  "/api/exploration/system": Result<ExplorationService, "system">;
  "/api/factions": Result<FactionService, "overview">;
  "/api/feedback": { feedback: Result<FeedbackService, "own"> };
  "/api/incidents": Result<IncidentService, "overview">;
  "/api/inventory": {
    containers: Result<PlayerStorageService, "list">;
    expansion: { units: number; added: number; credits: number | null };
  };
  "/api/market": Result<TradeService, "overview">;
  "/api/market/book": Result<TradeService, "book">;
  "/api/market/history": Result<TradeService, "priceHistory">;
  "/api/market/contracts": Result<TransportContractService, "overview">;
  "/api/market/remote": Result<TradeService, "remoteMarket">;
  "/api/mining": { ships: Result<MiningService, "overview"> };
  "/api/missions": Result<MissionService, "overview">;
  "/api/navigation": Result<TravelService, "overview">;
  "/api/navigation/nearby": Result<TravelService, "nearby"> & {
    npcs: Result<FactionService, "npcShips">;
  };
  "/api/navigation/preview": Result<TravelService, "preview">;
  "/api/notifications": Result<GalaxyWorldService, "getNotificationFeed">;
  "/api/overview": Result<GuideService, "overview">;
  "/api/overview/summary": Result<GuideService, "summary">;
  "/api/research": Result<ResearchService, "overview">;
  "/api/alerts": Result<AlertService, "settings">;
  "/api/alerts/waiting": Result<AlertService, "waiting">;
  "/api/news": Result<NewsService, "latest">;
  "/api/rules": Result<SettingsService, "rules">;
  "/api/salvage": Result<SalvageService, "overview">;
  "/api/ships": Result<PersonalShipService, "overview">;
  "/api/ships/configurations": {
    configurations: Result<ShipyardService, "configurations">;
  };
  "/api/ships/costs": Result<UpkeepService, "overview">;
  "/api/ships/lost": Result<LostShipService, "own">;
  "/api/ships/supplies": Result<SupplyService, "overview">;
  "/api/ships/orders": Result<OrderService, "overview">;
  "/api/shipyard": Result<ShipyardService, "overview">;
  "/api/social": Result<SocialService, "overview">;
  "/api/social/achievements": Result<AchievementService, "overview">;
  "/api/social/leaderboards": Result<AchievementService, "leaderboards">;
  "/api/social/messages": { messages: Result<SocialService, "conversation"> };
  "/api/social/player": { player: Result<SocialService, "find"> };
  "/api/social/players": Result<SocialService, "players">;
  "/api/trades": Result<DirectTradeService, "overview">;
  "/api/world/bookmarks": Result<BookmarkService, "list">;
  "/api/world/discoveries/mine": {
    discoveries: Result<GalaxyWorldService, "getPlayerDiscoveries">;
  };
  "/api/world/events/recent": { events: Result<GalaxyWorldService, "getRecentDiscoveries"> };
  "/api/world/names": Result<NamingService, "pending">;
  "/api/world/planets/surface": { surface: Result<GalaxyWorldService, "getPlanetSurface"> };
  "/api/world/sectors/preview": { sector: PublicSector };
  "/api/world/systems/detail": { system: PublicSystem };
  "/api/world/systems/discoveries": {
    discoveries: Result<GalaxyWorldService, "getPublicDiscoveries">;
  };
  "/api/world/systems/discovery": {
    discovery: Result<GalaxyWorldService, "getPublicDiscovery">;
  };
}

/** What is left of a value after its journey as JSON. */
export type Json<T> = T extends Date
  ? string
  : T extends readonly (infer Entry)[]
    ? number extends T["length"]
      ? Json<Entry>[]
      : { -readonly [Key in keyof T]: Json<T[Key]> }
    : T extends object
      ? { -readonly [Key in keyof T]: Json<T[Key]> }
      : T;

export type ApiPath = keyof ApiResponses;
export type ApiResponse<Path extends ApiPath> = Json<ApiResponses[Path]>;

/** Addresses, with or without a query, whose answer can be read as the given type. */
export type ApiUrl<T> = {
  [Path in ApiPath]: ApiResponse<Path> extends T ? Path | `${Path}?${string}` : never;
}[ApiPath];

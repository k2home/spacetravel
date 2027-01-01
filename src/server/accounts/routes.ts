import type { SalvageService } from "../salvage/service.js";
import type { ServerResponse } from "node:http";
import { AppError } from "../errors.js";
import {
  objectSchema,
  quantityField,
  sectorField,
  reply,
  send,
  stringField,
  uuidField,
  cookieValue,
  sessionCookieName,
} from "../http.js";
import type { HttpRouter } from "../router.js";
import {
  readJsonBody,
  rateLimit,
  type HttpContext,
  type JsonSchema,
  type Middleware,
} from "../security.js";
import { registerAdminRoutes } from "../admin/routes.js";
import type { AdminService } from "../admin/service.js";
import type { BalanceService } from "../admin/balance.js";
import type { FeedbackService } from "../feedback/service.js";
import type { SettingsService } from "../settings/service.js";
import type { AccountDeletionService } from "./deletion.js";
import { normalizeEmail, type AccountRole, type AccountService } from "./service.js";
import type { MailStatusService } from "./mailStatus.js";
import type { GalaxyWorldService } from "../world/service.js";
import type { PersonalShipService, ShipClass, ShipSlot } from "../ships/service.js";
import type { TransportContractService } from "../market/contracts.js";
import type { DirectTradeService } from "../market/direct.js";
import type { TradeService } from "../market/trade.js";
import type { MiningService } from "../resources/mining.js";
import type { ShipyardService } from "../ships/shipyard.js";
import { codexFigures } from "../guide/codex.js";
import type { GuideService } from "../guide/service.js";
import type { ResearchService } from "../research/service.js";
import type { CraftingPlace, CraftingService } from "../crafting/service.js";
import type { CombatTarget } from "../combat/rules.js";
import type { CombatService, EncounterAction } from "../combat/service.js";
import {
  leaderboardPeriods,
  leaderboardScopes,
  type AchievementService,
} from "../social/achievements.js";
import type { NewsService } from "../world/news.js";
import type { AlertService } from "../alerts/service.js";
import type { AlertLanguage } from "../../shared/alerts.js";
import type { ContactAction, SocialService } from "../social/service.js";
import type { BaseService } from "../bases/service.js";
import type { CrewDevelopmentService } from "../crews/development.js";
import type { CrewPlanningService } from "../crews/planning.js";
import type { CrewDefenseService } from "../crews/defense.js";
import type { CrewOperationService } from "../crews/operations.js";
import type { CrewRouteService } from "../crews/routes.js";
import type { CrewShipService } from "../crews/ships.js";
import type { LostShipService } from "../ships/losses.js";
import { supplyConfig, type Supply, type SupplyService } from "../ships/supplies.js";
import type { OrderAction, OrderService } from "../ships/orders.js";
import type { UpkeepService } from "../ships/upkeep.js";
import type { CrewService } from "../crews/service.js";
import type { ExplorationService } from "../exploration/service.js";
import type { LoadoutService } from "../ships/loadouts.js";
import type { BookmarkService } from "../world/bookmarks.js";
import type { NamingService } from "../world/naming.js";
import type { IncidentService } from "../factions/incidents.js";
import type { FactionService } from "../factions/service.js";
import type { MissionService } from "../missions/service.js";
import { travelConfig, type TravelService } from "../navigation/travel.js";
import { publicSector, publicSystem } from "../world/public.js";
import type { InventoryService } from "../inventory/service.js";
import { expansionPrice, type PersonalStorageService } from "../inventory/expansion.js";
import {
  storageConfig,
  usedCargoUnits,
  type PlayerStorageService,
  type PlayerStorageView,
} from "../inventory/storage.js";
import type {
  StationService,
  StationServiceType,
  StationStatus,
  StationView,
} from "../stations/service.js";

function stringList(value: unknown, name: string, limit: number): string[] {
  if (!Array.isArray(value) || value.length > limit) {
    throw new AppError(`Invalid ${name}`, 400, "VALIDATION_FAILED");
  }
  return value.map((entry) => stringField(entry, name, 64));
}

function booleanField(value: unknown, name: string): boolean {
  if (typeof value !== "boolean") {
    throw new AppError(`Invalid ${name}`, 400, "VALIDATION_FAILED");
  }
  return value;
}

/** Unlike `stringField` this accepts an empty text. */
function optionalText(value: unknown, name: string, limit: number): string {
  return value === "" ? "" : stringField(value, name, limit);
}

/** Price the player saw. It only protects against changes and is never charged by itself. */
function expectedPrice(value: Record<string, unknown>): string | undefined {
  return value.expectedUnitPrice === undefined
    ? undefined
    : stringField(value.expectedUnitPrice, "expectedUnitPrice", 19);
}

/** Stops of a route before its destination. */
function stopList(value: unknown) {
  if (!Array.isArray(value) || value.length >= travelConfig.maxStops) {
    throw new AppError("Invalid stops", 400, "VALIDATION_FAILED");
  }
  return value.map((entry: unknown) => {
    const stop = (typeof entry === "object" && entry !== null ? entry : {}) as Record<
      string,
      unknown
    >;
    return {
      sector: sectorField((key) => stop[key]),
      systemId: stringField(stop.systemId, "systemId", 40),
    };
  });
}

/** Scopes client keys to the player so nobody can occupy another player's operation keys. */
function playerOperationKey(playerId: string, value: unknown): string {
  const key = stringField(value, "idempotencyKey", 64);
  if (!/^[A-Za-z0-9._-]{8,64}$/.test(key)) {
    throw new AppError("A valid idempotency key is required", 400, "INVALID_IDEMPOTENCY_KEY");
  }
  return "player:" + playerId + ":" + key;
}

function setSessionCookie(
  response: ServerResponse,
  name: string,
  token: string,
  expiresAt: Date,
  secure: boolean,
): void {
  const maxAge = Math.max(0, Math.floor((expiresAt.getTime() - Date.now()) / 1000));
  response.setHeader(
    "set-cookie",
    name +
      "=" +
      token +
      "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
      maxAge +
      (secure ? "; Secure" : ""),
  );
}

function clearSessionCookie(response: ServerResponse, name: string, secure: boolean): void {
  response.setHeader(
    "set-cookie",
    name + "=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0" + (secure ? "; Secure" : ""),
  );
}

function publicStation(station: StationView) {
  return {
    id: station.id,
    systemId: station.systemId,
    name: station.name,
    type: station.type,
    operatorType: station.operatorType,
    status: station.status,
    services: station.services,
    createdAt: station.createdAt,
  };
}

export function registerAccountRoutes(
  router: HttpRouter,
  service: AccountService,
  options: {
    secureCookies: boolean;
    deletion?: AccountDeletionService;
    admin?: AdminService;
    balance?: BalanceService;
    feedback?: FeedbackService;
    galaxy?: GalaxyWorldService;
    ships?: PersonalShipService;
    stations?: StationService;
    travel?: TravelService;
    mining?: MiningService;
    trade?: TradeService;
    directTrades?: DirectTradeService;
    contracts?: TransportContractService;
    shipyard?: ShipyardService;
    crafting?: CraftingService;
    research?: ResearchService;
    guide?: GuideService;
    naming?: NamingService;
    bookmarks?: BookmarkService;
    loadouts?: LoadoutService;
    missions?: MissionService;
    factions?: FactionService;
    incidents?: IncidentService;
    combat?: CombatService;
    exploration?: ExplorationService;
    social?: SocialService;
    achievements?: AchievementService;
    news?: NewsService;
    alerts?: AlertService;
    crews?: CrewService;
    bases?: BaseService;
    planning?: CrewPlanningService;
    crewShips?: CrewShipService;
    crewRoutes?: CrewRouteService;
    operations?: CrewOperationService;
    defense?: CrewDefenseService;
    upkeep?: UpkeepService;
    supplies?: SupplyService;
    lostShips?: LostShipService;
    salvage?: SalvageService;
    orders?: OrderService;
    development?: CrewDevelopmentService;
    inventory?: InventoryService;
    storage?: PlayerStorageService;
    personalStorage?: PersonalStorageService;
    settings?: SettingsService;
    mail?: MailStatusService;
    updateAgentUrl?: string;
    updateAgentToken?: string;
  },
): void {
  const cookieName = sessionCookieName(options.secureCookies);
  const credentialRateLimit = rateLimit({ capacity: 10, refillPerSecond: 0.1, maxBuckets: 5_000 });
  const authenticated: Middleware = async (context, next) => {
    const token = cookieValue(context.request, cookieName);
    if (!token) throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
    const session = await service.authenticateSession(token);
    if (!session) throw new AppError("Session is invalid or expired", 401, "UNAUTHENTICATED");
    context.principal = { subject: session.accountId, permissions: session.permissions };
    context.accountSession = { token, sessionId: session.sessionId };
    const method = (context.request.method ?? "GET").toUpperCase();
    if (!["GET", "HEAD", "OPTIONS"].includes(method)) {
      const csrf = context.request.headers["x-csrf-token"];
      if (Array.isArray(csrf) || !(await service.verifyCsrf(token, csrf))) {
        throw new AppError("CSRF validation failed", 403, "CSRF_INVALID");
      }
    }
    await next();
  };
  const requirePermission =
    (permission: string): Middleware =>
    async (context, next) => {
      if (!context.principal?.permissions.has(permission)) {
        throw new AppError("Insufficient permissions", 403, "FORBIDDEN");
      }
      await next();
    };
  const readBody = <T>(context: HttpContext, schema: JsonSchema<T>) =>
    readJsonBody(context.request, schema, 16_384);

  router.add("GET", "/setup", async ({ response }) => {
    const status = await service.getSetupStatus();
    response.writeHead(200, {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "content-security-policy":
        "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    });
    response.end(
      status.setupRequired
        ? `<!doctype html>
<html lang="de"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>SpaceTravel – Ersteinrichtung</title>
<style>body{font:16px system-ui;background:#0b1220;color:#e8eefc;max-width:560px;margin:10vh auto;padding:24px}main{background:#172238;padding:28px;border-radius:16px}label{display:block;margin:16px 0}input{box-sizing:border-box;width:100%;padding:12px;margin-top:6px;border-radius:8px;border:1px solid #52627d}button{padding:12px 20px;background:#65b5ff;border:0;border-radius:8px;font-weight:bold}#message{white-space:pre-wrap}</style>
<main><h1>SpaceTravel einrichten</h1><p>Lege das erste Administratorkonto an. Die Einrichtung ist nur möglich, solange noch kein Konto existiert.</p>
<form id="setup"><label>E-Mail<input name="email" type="email" required maxlength="254"></label><label>Anzeigename<input name="playerName" required minlength="3" maxlength="24"></label><label>Passwort<input name="password" type="password" required minlength="12" maxlength="128" autocomplete="new-password"></label><button>Administrator anlegen</button></form><p id="message" role="status"></p></main>
<script>document.querySelector('#setup').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target);const m=document.querySelector('#message');const b=e.target.querySelector('button');b.disabled=true;try{const r=await fetch('/api/setup/admin',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(Object.fromEntries(f))});const d=await r.json();if(!r.ok)throw Error(d.error?.message||'Einrichtung fehlgeschlagen');m.textContent='Administrator angelegt. Bitte melde dich über die Spieloberfläche an.';e.target.remove()}catch(err){m.textContent=err.message;b.disabled=false}});</script></html>`
        : "<!doctype html><meta charset=utf-8><title>SpaceTravel</title><p>Die Ersteinrichtung wurde bereits abgeschlossen. <a href='/'>Zur Anwendung</a></p>",
    );
  });

  router.add(
    "POST",
    "/api/admin/update",
    async ({ response }) => {
      if (!options.updateAgentUrl || !options.updateAgentToken)
        throw new AppError("Host update agent is not configured", 503, "UPDATE_AGENT_UNAVAILABLE");
      let result: Response;
      try {
        result = await fetch(options.updateAgentUrl + "/update", {
          method: "POST",
          headers: { Authorization: "Bearer " + options.updateAgentToken },
          signal: AbortSignal.timeout(5_000),
        });
      } catch {
        throw new AppError("Host update agent is unreachable", 503, "UPDATE_AGENT_UNAVAILABLE");
      }
      const payload = (await result.json().catch(() => ({}))) as unknown as {
        status?: string;
        message?: string;
      };
      if (!result.ok)
        throw new AppError(
          payload.message ?? "Update request was rejected",
          result.status,
          "UPDATE_REJECTED",
        );
      send(response, 202, payload);
    },
    [authenticated, requirePermission("server:update")],
  );

  router.add(
    "GET",
    "/api/admin/update/status",
    async ({ response }) => {
      if (!options.updateAgentUrl || !options.updateAgentToken)
        throw new AppError("Host update agent is not configured", 503, "UPDATE_AGENT_UNAVAILABLE");
      let result: Response;
      try {
        result = await fetch(options.updateAgentUrl + "/status", {
          headers: { Authorization: "Bearer " + options.updateAgentToken },
          signal: AbortSignal.timeout(5_000),
        });
      } catch {
        throw new AppError("Host update agent is unreachable", 503, "UPDATE_AGENT_UNAVAILABLE");
      }
      const payload = (await result.json().catch(() => ({}))) as unknown;
      if (!result.ok)
        throw new AppError("Could not read update status", 503, "UPDATE_AGENT_UNAVAILABLE");
      send(response, 200, payload);
    },
    [authenticated, requirePermission("server:update")],
  );

  if (options.mail) {
    const mail = options.mail;
    router.add(
      "GET",
      "/api/admin/mail",
      async ({ response }) => reply(response, "/api/admin/mail", await mail.status()),
      [authenticated, requirePermission("server:update")],
    );
    router.add(
      "POST",
      "/api/admin/mail/test",
      async (context) => {
        const { email } = await readBody(
          context,
          objectSchema((value) => ({ email: stringField(value.email, "email", 254) })),
        );
        await mail.sendTest(normalizeEmail(email));
        send(context.response, 202, { status: "accepted" });
      },
      [authenticated, requirePermission("server:update"), credentialRateLimit],
    );
  }

  router.add("GET", "/api/setup/status", async ({ response }) => {
    const status = await service.getSetupStatus();
    send(response, 200, status);
  });

  router.add(
    "POST",
    "/api/setup/admin",
    async ({ request, response }) => {
      const input = await readJsonBody(
        request,
        objectSchema((value) => ({
          email: stringField(value.email, "email", 254),
          playerName: stringField(value.playerName, "playerName", 64),
          password: stringField(value.password, "password", 128),
        })),
        16_384,
      );
      const accountId = await service.bootstrapAdmin(input);
      send(response, 201, { status: "admin_created", accountId });
    },
    [credentialRateLimit],
  );

  router.add("GET", "/api/auth/registration", async ({ response }) => {
    reply(response, "/api/auth/registration", await service.registrationStatus());
  });

  router.add(
    "POST",
    "/api/auth/register",
    async ({ request, response }) => {
      const input = await readJsonBody(
        request,
        objectSchema((value) => ({
          ...(value.inviteToken === undefined
            ? {}
            : { inviteToken: stringField(value.inviteToken, "inviteToken", 128) }),
          email: stringField(value.email, "email", 254),
          password: stringField(value.password, "password", 128),
          playerName: stringField(value.playerName, "playerName", 64),
        })),
        16_384,
      );
      const credentials = await service.register(input);
      setSessionCookie(
        response,
        cookieName,
        credentials.sessionToken,
        credentials.expiresAt,
        options.secureCookies,
      );
      send(response, 201, {
        account: credentials.account,
        csrfToken: credentials.csrfToken,
        expiresAt: credentials.expiresAt,
      });
    },
    [credentialRateLimit],
  );

  router.add(
    "POST",
    "/api/auth/login",
    async ({ request, response }) => {
      const input = await readJsonBody(
        request,
        objectSchema((value) => ({
          email: stringField(value.email, "email", 254),
          password: stringField(value.password, "password", 128),
          ...(value.totpCode === undefined
            ? {}
            : { totpCode: stringField(value.totpCode, "totpCode", 32) }),
        })),
        16_384,
      );
      const credentials = await service.login(input.email, input.password, input.totpCode);
      setSessionCookie(
        response,
        cookieName,
        credentials.sessionToken,
        credentials.expiresAt,
        options.secureCookies,
      );
      send(response, 200, {
        account: credentials.account,
        csrfToken: credentials.csrfToken,
        expiresAt: credentials.expiresAt,
      });
    },
    [credentialRateLimit],
  );

  router.add(
    "POST",
    "/api/auth/logout",
    async ({ response, accountSession, principal }) => {
      if (!accountSession || !principal)
        throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
      await service.logout(accountSession.token, principal.subject);
      clearSessionCookie(response, cookieName, options.secureCookies);
      send(response, 200, { status: "signed_out" });
    },
    [authenticated],
  );

  router.add(
    "POST",
    "/api/auth/password/forgot",
    async ({ request, response }) => {
      const input = await readJsonBody(
        request,
        objectSchema((value) => ({
          email: stringField(value.email, "email", 254),
        })),
        4096,
      );
      await service.requestPasswordReset(input.email);
      send(response, 202, { status: "if_account_exists_email_sent" });
    },
    [credentialRateLimit],
  );

  router.add(
    "POST",
    "/api/auth/password/reset",
    async ({ request, response }) => {
      const input = await readJsonBody(
        request,
        objectSchema((value) => ({
          token: stringField(value.token, "token", 128),
          password: stringField(value.password, "password", 128),
        })),
        4096,
      );
      await service.resetPassword(input.token, input.password);
      send(response, 200, { status: "password_reset" });
    },
    [credentialRateLimit],
  );

  router.add(
    "POST",
    "/api/admin/invites",
    async (context) => {
      const input = await readBody(
        context,
        objectSchema((value) => {
          const role = stringField(value.role, "role", 16);
          if (!["player", "moderator", "admin"].includes(role))
            throw new AppError("Invalid role", 400, "INVALID_ROLE");
          return { email: stringField(value.email, "email", 254), role: role as AccountRole };
        }),
      );
      const result = await service.issueInvite(input.email, input.role, context.principal!.subject);
      send(context.response, 202, { status: "invitation_sent", expiresAt: result.expiresAt });
    },
    [authenticated, credentialRateLimit, requirePermission("invite:create")],
  );

  if (options.galaxy) {
    router.add("GET", "/api/world/events/recent", async ({ request, response }) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const rawLimit = url.searchParams.get("limit");
      const limit = rawLimit === null ? 20 : Number(rawLimit);
      const events = await options.galaxy!.getRecentDiscoveries(limit);
      reply(response, "/api/world/events/recent", { events });
    });
    router.add(
      "GET",
      "/api/notifications",
      async ({ request, response, principal }) => {
        const url = new URL(request.url ?? "/", "http://localhost");
        const rawLimit = url.searchParams.get("limit");
        const limit = rawLimit === null ? 20 : Number(rawLimit);
        // The client loads this list everywhere, so waiting messages have reached the player.
        await options.social?.markDelivered(principal!.subject);
        const feed = await options.galaxy!.getNotificationFeed(
          principal!.subject,
          limit,
          url.searchParams.get("scope") !== "all",
        );
        reply(response, "/api/notifications", feed);
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/notifications/read",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => {
            const throughEventId = value.throughEventId;
            if (
              typeof throughEventId !== "number" ||
              !Number.isSafeInteger(throughEventId) ||
              throughEventId < 0
            ) {
              throw new AppError("Invalid notification read position", 400, "VALIDATION_FAILED");
            }
            return { throughEventId };
          }),
        );
        const unreadCount = await options.galaxy!.markNotificationsRead(
          context.principal!.subject,
          input.throughEventId,
        );
        send(context.response, 200, { unreadCount });
      },
      [authenticated],
    );

    router.add("GET", "/api/world/systems/discoveries", async ({ request, response }) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const rawIds = url.searchParams.get("ids") ?? "";
      const ids = rawIds === "" ? [] : rawIds.split(",");
      const discoveries = await options.galaxy!.getPublicDiscoveries(ids);
      reply(response, "/api/world/systems/discoveries", { discoveries });
    });
    router.add("GET", "/api/world/sectors/preview", async ({ request, response }) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const coordinates = (["x", "y", "z"] as const).reduce(
        (result, key) => {
          const raw = url.searchParams.get(key);
          const value = raw !== null && /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
          if (!Number.isSafeInteger(value) || Math.abs(value) > 1_000_000) {
            throw new AppError("Invalid sector coordinate", 400, "VALIDATION_FAILED");
          }
          result[key] = value;
          return result;
        },
        { x: 0, y: 0, z: 0 },
      );
      const sector = options.galaxy!.previewSector(coordinates);
      const charted = await options.galaxy!.chartedSystems(sector.systems);
      reply(response, "/api/world/sectors/preview", { sector: publicSector(sector, charted) });
    });

    router.add("GET", "/api/world/planets/surface", async ({ request, response }) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const coordinates = (["x", "y", "z"] as const).reduce(
        (result, key) => {
          const raw = url.searchParams.get(key);
          const value = raw !== null && /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
          if (!Number.isSafeInteger(value) || Math.abs(value) > 1_000_000) {
            throw new AppError("Invalid sector coordinate", 400, "VALIDATION_FAILED");
          }
          result[key] = value;
          return result;
        },
        { x: 0, y: 0, z: 0 },
      );
      const systemId = url.searchParams.get("systemId") ?? "";
      const planetId = url.searchParams.get("planetId") ?? "";
      if (!(await options.galaxy!.isCharted(options.galaxy!.getSystem(coordinates, systemId)))) {
        throw new AppError("This system has not been explored yet", 404, "SYSTEM_UNCHARTED");
      }
      const surface = options.galaxy!.getPlanetSurface(coordinates, systemId, planetId);
      reply(response, "/api/world/planets/surface", { surface });
    });

    router.add("GET", "/api/world/systems/detail", async ({ request, response }) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const coordinates = (["x", "y", "z"] as const).reduce(
        (result, key) => {
          const raw = url.searchParams.get(key);
          const value = raw !== null && /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
          if (!Number.isSafeInteger(value) || Math.abs(value) > 1_000_000) {
            throw new AppError("Invalid sector coordinate", 400, "VALIDATION_FAILED");
          }
          result[key] = value;
          return result;
        },
        { x: 0, y: 0, z: 0 },
      );
      const systemId = url.searchParams.get("systemId") ?? "";
      const system = options.galaxy!.getSystem(coordinates, systemId);
      const charted = await options.galaxy!.isCharted(system);
      reply(response, "/api/world/systems/detail", { system: publicSystem(system, charted) });
    });

    router.add(
      "POST",
      "/api/world/systems/discover",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => {
            const coordinate = (key: string) => {
              const n = value[key];
              if (typeof n !== "number" || !Number.isSafeInteger(n) || Math.abs(n) > 1_000_000)
                throw new AppError("Invalid sector coordinate", 400, "VALIDATION_FAILED");
              return n;
            };
            return {
              coordinates: { x: coordinate("x"), y: coordinate("y"), z: coordinate("z") },
              systemId: stringField(value.systemId, "systemId", 40),
            };
          }),
        );
        if (!/^sys_[a-f0-9]{32}$/.test(input.systemId))
          throw new AppError("Invalid systemId", 400, "VALIDATION_FAILED");
        if (options.travel) {
          const { ships } = await options.travel.overview(context.principal!.subject);
          if (!ships.some((ship) => !ship.trip && ship.location.systemId === input.systemId)) {
            throw new AppError("Your ship must be in this system", 409, "SHIP_NOT_PRESENT");
          }
        }
        const discovery = await options.galaxy!.discoverSystem(
          input.coordinates,
          input.systemId,
          context.principal!.subject,
        );
        send(context.response, 200, {
          systemId: discovery.systemId,
          discoveredAt: discovery.discoveredAt,
          firstDiscoverer: discovery.firstDiscoverer,
          alreadyDiscovered: discovery.alreadyDiscovered,
        });
      },
      [authenticated, requirePermission("world:discover")],
    );
    router.add(
      "GET",
      "/api/world/discoveries/mine",
      async ({ response, principal }) => {
        const discoveries = await options.galaxy!.getPlayerDiscoveries(principal!.subject);
        reply(response, "/api/world/discoveries/mine", { discoveries });
      },
      [authenticated],
    );
    router.add("GET", "/api/world/systems/discovery", async ({ request, response }) => {
      const systemId =
        new URL(request.url ?? "/", "http://localhost").searchParams.get("systemId") ?? "";
      const discovery = await options.galaxy!.getPublicDiscovery(systemId);
      reply(response, "/api/world/systems/discovery", { discovery });
    });
  }

  if (options.stations) {
    router.add(
      "PATCH",
      "/api/stations/manage",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => {
            const status =
              value.status === undefined
                ? undefined
                : (stringField(value.status, "status", 32) as StationStatus);
            let services: StationServiceType[] | undefined;
            if (value.services !== undefined) {
              if (!Array.isArray(value.services) || value.services.length > 6) {
                throw new AppError("Invalid station services", 400, "VALIDATION_FAILED");
              }
              services = value.services.map((service) =>
                stringField(service, "service", 32),
              ) as StationServiceType[];
            }
            if (status === undefined && services === undefined) {
              throw new AppError("No station changes provided", 400, "VALIDATION_FAILED");
            }
            return {
              id: stringField(value.id, "id", 64),
              ...(status === undefined ? {} : { status }),
              ...(services === undefined ? {} : { services }),
            };
          }),
        );
        const station = await options.stations!.update(input.id, context.principal!.subject, {
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.services === undefined ? {} : { services: input.services }),
        });
        send(context.response, 200, { station });
      },
      [authenticated],
    );
    router.add("GET", "/api/world/systems/stations", async ({ request, response }) => {
      const systemId =
        new URL(request.url ?? "/", "http://localhost").searchParams.get("systemId") ?? "";
      const stations = await options.stations!.listInSystem(systemId);
      send(response, 200, { stations: stations.map(publicStation) });
    });
    router.add("GET", "/api/stations/detail", async ({ request, response }) => {
      const id = new URL(request.url ?? "/", "http://localhost").searchParams.get("id") ?? "";
      const station = await options.stations!.get(id);
      send(response, 200, { station: publicStation(station) });
    });
  }

  if (options.ships) {
    router.add(
      "GET",
      "/api/ships/personal",
      async ({ response, principal }) => {
        send(response, 200, { ship: await options.ships!.get(principal!.subject) });
      },
      [authenticated],
    );
    router.add(
      "PATCH",
      "/api/ships/personal/name",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({ name: stringField(value.name, "name", 64) })),
        );
        send(context.response, 200, {
          ship: await options.ships!.rename(context.principal!.subject, input.name),
        });
      },
      [authenticated],
    );

    router.add(
      "GET",
      "/api/ships",
      async ({ response, principal }) => {
        const stored = await options.ships!.overview(principal!.subject);
        const activities = await options.travel?.activities(principal!.subject);
        const mining = await options.mining?.overview(principal!.subject);
        const overview = {
          ...stored,
          ships: stored.ships.map((ship) => ({
            ...ship,
            activity: activities?.get(ship.id) ?? ship.activity,
          })),
        };
        if (!options.storage) {
          reply(response, "/api/ships", overview);
          return;
        }
        const storages = await options.storage.list(principal!.subject, overview.ships);
        const used = new Map(
          storages.map((storage) => [storage.ownerId, usedCargoUnits(storage)] as const),
        );
        reply(response, "/api/ships", {
          ...overview,
          ships: overview.ships.map((ship) => ({
            ...ship,
            cargoUsed: used.get(ship.id) ?? ship.cargoUsed,
            ...(mining?.some(
              (entry) => entry.shipId === ship.id && entry.operation?.status === "running",
            )
              ? {
                  // The hold fills up while mining, so its level is the progress.
                  activity: {
                    label: "Rohstoffabbau",
                    status: "in_progress",
                    progress: Math.min(
                      100,
                      Math.round(
                        ((used.get(ship.id) ?? 0) / Math.max(1, ship.cargoCapacity)) * 100,
                      ),
                    ),
                  },
                }
              : {}),
          })),
        });
      },
      [authenticated],
    );
    router.add(
      "PATCH",
      "/api/ships/name",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            name: stringField(value.name, "name", 64),
          })),
        );
        send(context.response, 200, {
          ship: await options.ships!.renameShip(
            context.principal!.subject,
            input.shipId,
            input.name,
          ),
        });
      },
      [authenticated],
    );
    router.add(
      "PUT",
      "/api/ships/paint",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            colour: stringField(value.colour, "colour", 32),
            pattern: stringField(value.pattern, "pattern", 32),
          })),
        );
        const { shipId, ...paint } = input;
        await options.ships!.paint(context.principal!.subject, shipId, paint);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/fleets",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({ name: stringField(value.name, "name", 64) })),
        );
        send(context.response, 201, {
          fleet: await options.ships!.createFleet(context.principal!.subject, input.name),
        });
      },
      [authenticated],
    );
    router.add(
      "PUT",
      "/api/fleets/membership",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            fleetId: stringField(value.fleetId, "fleetId", 64),
            shipId: stringField(value.shipId, "shipId", 64),
            assigned: value.assigned === true,
          })),
        );
        const { fleetId, shipId, assigned } = input;
        const playerId = context.principal!.subject;
        const fleet = options.travel
          ? await options.travel.changeFleet(playerId, fleetId, shipId, assigned)
          : assigned
            ? await options.ships!.assign(playerId, fleetId, shipId)
            : await options.ships!.unassign(playerId, fleetId, shipId);
        send(context.response, 200, { fleet });
      },
      [authenticated],
    );
    router.add(
      "PUT",
      "/api/fleets/rules",
      async (context) => {
        const { fleetId, ...rules } = await readBody(
          context,
          objectSchema((value) => {
            const speedFactor = Number(value.speedFactor);
            if (!travelConfig.speedFactors.some((entry) => entry === speedFactor)) {
              throw new AppError("Invalid speedFactor", 400, "VALIDATION_FAILED");
            }
            return {
              fleetId: stringField(value.fleetId, "fleetId", 64),
              speedFactor,
              refuel: value.refuel === true,
              shareFuel: value.shareFuel === true,
              useSupplies: value.useSupplies === true,
              restock: value.restock ? quantityField(value.restock, supplyConfig.maxStock) : 0,
            };
          }),
        );
        send(context.response, 200, {
          fleet: await options.ships!.setFleetRules(context.principal!.subject, fleetId, rules),
        });
      },
      [authenticated],
    );
  }

  if (options.travel) {
    const travel = options.travel;
    router.add(
      "GET",
      "/api/navigation",
      async ({ response, principal }) => {
        reply(response, "/api/navigation", await travel.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/navigation/nearby",
      async ({ response, principal }) => {
        const playerId = principal!.subject;
        const { systems } = await travel.nearby(playerId);
        reply(response, "/api/navigation/nearby", {
          systems,
          npcs: (await options.factions?.npcShips(playerId)) ?? [],
        });
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/navigation/preview",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const sector = sectorField((key) => {
          const raw = query.get(key);
          return raw !== null && /^-?\d+$/.test(raw) ? Number(raw) : Number.NaN;
        });
        const fleetId = query.has("fleetId")
          ? stringField(query.get("fleetId"), "fleetId", 64)
          : undefined;
        // One parameter per stop: x,y,z,systemId
        const stops = stopList(
          query.getAll("stop").map((entry) => {
            const [x, y, z, systemId] = entry.split(",");
            return { x: Number(x), y: Number(y), z: Number(z), systemId };
          }),
        );
        const preview = await travel.preview(
          principal!.subject,
          fleetId === undefined ? stringField(query.get("shipId"), "shipId", 64) : "",
          sector,
          stringField(query.get("systemId"), "systemId", 40),
          { fleetId, stops, refuel: query.get("refuel") === "true" },
        );
        reply(response, "/api/navigation/preview", preview);
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/navigation/start",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => {
            if (typeof value.speedFactor !== "number") {
              throw new AppError("Invalid speedFactor", 400, "VALIDATION_FAILED");
            }
            const fleetId =
              value.fleetId === undefined ? undefined : stringField(value.fleetId, "fleetId", 64);
            return {
              fleetId,
              shipId: fleetId === undefined ? stringField(value.shipId, "shipId", 64) : "",
              sector: sectorField((key) => value[key]),
              systemId: stringField(value.systemId, "systemId", 40),
              stops: stopList(value.stops ?? []),
              refuel: value.refuel === true,
              speedFactor: value.speedFactor,
              graphRevision: stringField(value.graphRevision, "graphRevision", 64),
              placeId:
                value.placeId === undefined ? undefined : stringField(value.placeId, "placeId", 64),
              idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
            };
          }),
        );
        const { replayed } = await travel.start({ playerId, ...input });
        send(context.response, replayed ? 200 : 201, await travel.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/navigation/place",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => {
            const fleetId =
              value.fleetId === undefined ? undefined : stringField(value.fleetId, "fleetId", 64);
            return {
              fleetId,
              shipId: fleetId === undefined ? stringField(value.shipId, "shipId", 64) : "",
              placeId: stringField(value.placeId, "placeId", 64),
            };
          }),
        );
        await travel.visit(playerId, input);
        send(context.response, 200, await travel.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/navigation/event",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => {
            const eventId = stringField(value.eventId, "eventId", 36);
            const choice = stringField(value.choice, "choice", 16);
            // The event itself decides which choices exist.
            if (!/^[a-f0-9-]{36}$/.test(eventId) || !/^[a-z]+$/.test(choice)) {
              throw new AppError("Invalid decision", 400, "VALIDATION_FAILED");
            }
            return { eventId, choice };
          }),
        );
        // Opens the wallet, because some decisions cost or earn credits.
        await options.trade?.overview(playerId);
        await travel.decide(playerId, input.eventId, input.choice);
        send(context.response, 200, await travel.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/navigation/resume",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({ shipId: stringField(value.shipId, "shipId", 64) })),
        );
        await travel.resume(playerId, input.shipId);
        send(context.response, 200, await travel.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/navigation/refuel",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({ shipId: stringField(value.shipId, "shipId", 64) })),
        );
        await travel.refuel(playerId, input.shipId);
        send(context.response, 200, await travel.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.trade) {
    const trade = options.trade;
    router.add(
      "GET",
      "/api/market",
      async ({ response, principal }) => {
        reply(response, "/api/market", await trade.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/market/station-sale",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            stationId: uuidField(value.stationId, "stationId"),
            containerId: uuidField(value.containerId, "containerId"),
            stackId: uuidField(value.stackId, "stackId"),
            quantity: quantityField(value.quantity),
            expectedUnitPrice: expectedPrice(value),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await trade.sellToStation({ playerId, ...input });
        send(context.response, 200, await trade.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/market/offers",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            stationId: uuidField(value.stationId, "stationId"),
            containerId: uuidField(value.containerId, "containerId"),
            stackId: uuidField(value.stackId, "stackId"),
            unitPriceMinorUnits: stringField(value.unitPriceMinorUnits, "unitPriceMinorUnits", 19),
            quantity: quantityField(value.quantity),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await trade.createOffer({ playerId, ...input });
        send(context.response, 200, await trade.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/market/purchase",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            offerId: uuidField(value.offerId, "offerId"),
            containerId: uuidField(value.containerId, "containerId"),
            quantity: quantityField(value.quantity),
            expectedUnitPrice: expectedPrice(value),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await trade.purchase({ playerId, ...input });
        send(context.response, 200, await trade.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/market/offers/cancel",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            offerId: uuidField(value.offerId, "offerId"),
            containerId: uuidField(value.containerId, "containerId"),

            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await trade.cancelOffer({ playerId, ...input });
        send(context.response, 200, await trade.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.trade) {
    const trade = options.trade;
    const add = <T extends object>(
      path: string,
      parse: (value: Record<string, unknown>) => T,
      run: (input: T & { playerId: string; idempotencyKey: string }) => Promise<void>,
    ) =>
      router.add(
        "POST",
        path,
        async (context) => {
          const playerId = context.principal!.subject;
          const input = await readBody(
            context,
            objectSchema((value) => ({
              ...parse(value),
              playerId,
              idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
            })),
          );
          await run(input);
          send(context.response, 200, await trade.overview(playerId));
        },
        [authenticated],
      );
    add(
      "/api/market/requests",
      (value) => ({
        stationId: uuidField(value.stationId, "stationId"),
        itemId: stringField(value.itemId, "itemId", 128),
        quantity: quantityField(value.quantity),
        unitPriceMinorUnits: stringField(value.unitPriceMinorUnits, "unitPriceMinorUnits", 19),
        forCrew: value.forCrew === true,
      }),
      (input) => trade.createRequest(input),
    );
    add(
      "/api/market/requests/fulfil",
      (value) => ({
        offerId: uuidField(value.offerId, "offerId"),
        containerId: uuidField(value.containerId, "containerId"),
        stackId: uuidField(value.stackId, "stackId"),
        quantity: quantityField(value.quantity),
      }),
      (input) => trade.fulfilRequest(input),
    );
    add(
      "/api/market/requests/collect",
      (value) => ({
        offerId: uuidField(value.offerId, "offerId"),
        containerId: uuidField(value.containerId, "containerId"),
        quantity: quantityField(value.quantity),
      }),
      (input) => trade.collectRequest(input),
    );
    add(
      "/api/market/requests/cancel",
      (value) => ({ offerId: uuidField(value.offerId, "offerId") }),
      (input) => trade.cancelRequest(input),
    );
    add(
      "/api/market/station-purchase",
      (value) => ({
        stationId: uuidField(value.stationId, "stationId"),
        containerId: uuidField(value.containerId, "containerId"),
        itemId: stringField(value.itemId, "itemId", 128),
        quantity: quantityField(value.quantity),
        expectedUnitPrice: expectedPrice(value),
      }),
      (input) => trade.buyFromStation(input),
    );
    add(
      "/api/market/storage/open",
      (value) => ({ stationId: uuidField(value.stationId, "stationId") }),
      (input) => trade.openStorage(input),
    );
    add(
      "/api/market/storage/expand",
      (value) => ({
        stationId: uuidField(value.stationId, "stationId"),
        // The number of expansions so far, so that zero is valid.
        expansions: value.expansions === 0 ? 0 : quantityField(value.expansions),
      }),
      (input) => trade.expandStorage(input),
    );
    add(
      "/api/market/storage/move",
      (value) => ({
        stationId: uuidField(value.stationId, "stationId"),
        sourceId: uuidField(value.sourceId, "sourceId"),
        targetId: uuidField(value.targetId, "targetId"),
        stackId: uuidField(value.stackId, "stackId"),
        quantity: quantityField(value.quantity),
      }),
      (input) => trade.moveGoods(input),
    );
    add(
      "/api/market/shops/rename",
      (value) => ({
        shopId: uuidField(value.shopId, "shopId"),
        name: stringField(value.name, "name", 64),
      }),
      (input) => trade.renameShop(input),
    );
    add(
      "/api/market/offers/price",
      (value) => ({
        offerId: uuidField(value.offerId, "offerId"),
        unitPriceMinorUnits: stringField(value.unitPriceMinorUnits, "unitPriceMinorUnits", 19),
      }),
      (input) => trade.changePrice(input),
    );
    add(
      "/api/market/station-sale/all",
      (value) => {
        const { sales } = value;
        if (!Array.isArray(sales) || sales.length === 0 || sales.length > 100) {
          throw new AppError("Invalid sales", 400, "VALIDATION_FAILED");
        }
        return {
          stationId: uuidField(value.stationId, "stationId"),
          sales: sales.map((entry) => {
            const sale = (entry ?? {}) as Record<string, unknown>;
            const expected = expectedPrice(sale);
            return {
              containerId: uuidField(sale.containerId, "containerId"),
              stackId: uuidField(sale.stackId, "stackId"),
              quantity: quantityField(sale.quantity),
              ...(expected === undefined ? {} : { expectedUnitPrice: expected }),
            };
          }),
        };
      },
      (input) => trade.sellCargo(input),
    );
    router.add(
      "GET",
      "/api/market/book",
      async ({ response, principal }) =>
        reply(response, "/api/market/book", await trade.book(principal!.subject)),
      [authenticated],
    );
    router.add(
      "GET",
      "/api/market/history",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const stationId = uuidField(query.get("stationId"), "stationId");
        const history = await trade.priceHistory(principal!.subject, stationId);
        reply(response, "/api/market/history", history);
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/market/remote",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const sector = sectorField((key) => Number(query.get(key) ?? NaN));
        const systemId = query.get("systemId") ?? "";
        reply(
          response,
          "/api/market/remote",
          await trade.remoteMarket(principal!.subject, sector, systemId),
        );
      },
      [authenticated],
    );
  }

  if (options.contracts) {
    const { contracts } = options;
    const add = <T extends object>(
      action: string,
      parse: (value: Record<string, unknown>, playerId: string) => T,
      run: (input: T & { playerId: string }) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/market/contracts" + action,
        async (context) => {
          const playerId = context.principal!.subject;
          const input = await readBody(
            context,
            objectSchema((value) => ({ ...parse(value, playerId), playerId })),
          );
          await run(input);
          send(context.response, 200, await contracts.overview(playerId));
        },
        [authenticated],
      );
    const one = (value: Record<string, unknown>) => ({
      contractId: uuidField(value.contractId, "contractId"),
    });
    const stored = (value: Record<string, unknown>) => ({
      ...one(value),
      containerId: uuidField(value.containerId, "containerId"),
    });
    router.add(
      "GET",
      "/api/market/contracts",
      async ({ response, principal }) =>
        reply(response, "/api/market/contracts", await contracts.overview(principal!.subject)),
      [authenticated],
    );
    add(
      "",
      (value, playerId) => ({
        stationId: uuidField(value.stationId, "stationId"),
        containerId: uuidField(value.containerId, "containerId"),
        itemId: stringField(value.itemId, "itemId", 128),
        quantity: quantityField(value.quantity),
        targetId: uuidField(value.targetId, "targetId"),
        rewardMinorUnits: stringField(value.rewardMinorUnits, "rewardMinorUnits", 15),
        depositMinorUnits: stringField(value.depositMinorUnits, "depositMinorUnits", 15),
        days: quantityField(value.days),
        idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
      }),
      (input) => contracts.create(input),
    );
    add("/accept", stored, (input) => contracts.accept(input));
    add("/collect", stored, (input) => contracts.collect(input));
    add("/deliver", one, (input) => contracts.deliver(input.playerId, input.contractId));
    add("/return", one, (input) => contracts.giveBack(input.playerId, input.contractId));
    add("/lost", one, (input) => contracts.declareLost(input.playerId, input.contractId));
  }

  if (options.directTrades) {
    const trades = options.directTrades;
    const goods = (value: unknown) => {
      if (value === null || value === undefined) return null;
      const { itemId, quantity } = value as Record<string, unknown>;
      return { itemId: stringField(itemId, "itemId", 128), quantity: quantityField(quantity) };
    };
    const add = <T extends object>(
      path: string,
      parse: (value: Record<string, unknown>, playerId: string) => T,
      run: (input: T & { playerId: string }) => Promise<void>,
    ) =>
      router.add(
        "POST",
        path,
        async (context) => {
          const playerId = context.principal!.subject;
          const input = await readBody(
            context,
            objectSchema((value) => ({ ...parse(value, playerId), playerId })),
          );
          await run(input);
          send(context.response, 200, await trades.overview(playerId));
        },
        [authenticated],
      );
    router.add(
      "GET",
      "/api/trades",
      async ({ response, principal }) => {
        reply(response, "/api/trades", await trades.overview(principal!.subject));
      },
      [authenticated],
    );
    add(
      "/api/trades",
      (value, playerId) => ({
        partnerId: uuidField(value.partnerId, "partnerId"),
        containerId: uuidField(value.containerId, "containerId"),
        give: goods(value.give),
        giveMinorUnits: stringField(value.giveMinorUnits, "giveMinorUnits", 19),
        want: goods(value.want),
        wantMinorUnits: stringField(value.wantMinorUnits, "wantMinorUnits", 19),
        idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
      }),
      (input) => trades.propose(input),
    );
    add(
      "/api/trades/accept",
      (value) => ({
        tradeId: uuidField(value.tradeId, "tradeId"),
        containerId: uuidField(value.containerId, "containerId"),
      }),
      (input) => trades.accept(input),
    );
    add(
      "/api/trades/refuse",
      (value) => ({ tradeId: uuidField(value.tradeId, "tradeId") }),
      (input) => trades.refuse(input),
    );
  }

  if (options.mining) {
    const mining = options.mining;
    const sendOverview = async (response: ServerResponse, status: number, playerId: string) =>
      send(response, status, { ships: await mining.overview(playerId) });
    router.add(
      "GET",
      "/api/mining",
      ({ response, principal }) => sendOverview(response, 200, principal!.subject),
      [authenticated],
    );
    router.add(
      "POST",
      "/api/mining/start",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            planetId: stringField(value.planetId, "planetId", 40),
            resourceId: stringField(value.resourceId, "resourceId", 64),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await mining.start({ playerId, ...input });
        await sendOverview(context.response, 200, playerId);
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/mining/stop",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({ shipId: stringField(value.shipId, "shipId", 64) })),
        );
        await mining.stop(playerId, input.shipId);
        await sendOverview(context.response, 200, playerId);
      },
      [authenticated],
    );
  }

  if (options.naming) {
    const naming = options.naming;
    const systemOf = (value: Record<string, unknown>) => ({
      systemId: stringField(value.systemId, "systemId", 64),
    });
    router.add(
      "GET",
      "/api/world/names",
      async ({ response, principal }) => {
        reply(response, "/api/world/names", await naming.pending(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/world/names",
      async (context) => {
        const playerId = context.principal!.subject;
        const { systemId, name } = await readBody(
          context,
          objectSchema((value) => ({
            ...systemOf(value),
            name: stringField(value.name, "name", 40),
          })),
        );
        await naming.choose(playerId, systemId, name);
        reply(context.response, "/api/world/names", await naming.pending(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/world/names/suggestions",
      async (context) => {
        const playerId = context.principal!.subject;
        const { systemId } = await readBody(context, objectSchema(systemOf));
        await naming.suggest(playerId, systemId);
        reply(context.response, "/api/world/names", await naming.pending(playerId));
      },
      [authenticated],
    );
  }

  if (options.loadouts) {
    const loadouts = options.loadouts;
    router.add(
      "GET",
      "/api/ships/loadouts",
      async ({ response, principal }) => {
        reply(response, "/api/ships/loadouts", await loadouts.list(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/ships/loadouts",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            name: stringField(value.name, "name", 64),
          })),
        );
        await loadouts.save(playerId, input.shipId, input.name);
        reply(context.response, "/api/ships/loadouts", await loadouts.list(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/ships/loadouts/apply",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            loadoutId: uuidField(value.loadoutId, "loadoutId"),
          })),
        );
        await loadouts.apply(playerId, input.shipId, input.loadoutId);
        reply(context.response, "/api/ships/loadouts", await loadouts.list(playerId));
      },
      [authenticated],
    );
    router.add(
      "DELETE",
      "/api/ships/loadouts",
      async (context) => {
        const playerId = context.principal!.subject;
        const loadoutId = await readBody(
          context,
          objectSchema((value) => uuidField(value.loadoutId, "loadoutId")),
        );
        await loadouts.remove(playerId, loadoutId);
        reply(context.response, "/api/ships/loadouts", await loadouts.list(playerId));
      },
      [authenticated],
    );
  }

  if (options.bookmarks) {
    const bookmarks = options.bookmarks;
    router.add(
      "GET",
      "/api/world/bookmarks",
      async ({ response, principal }) => {
        reply(response, "/api/world/bookmarks", await bookmarks.list(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/world/bookmarks",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            sector: sectorField((key) => value[key]),
            systemId: stringField(value.systemId, "systemId", 64),
            note: typeof value.note === "string" ? value.note : "",
            shared: value.shared === true,
          })),
        );
        await bookmarks.save(playerId, input.sector, input.systemId, input);
        reply(context.response, "/api/world/bookmarks", await bookmarks.list(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/world/bookmarks/remove",
      async (context) => {
        const playerId = context.principal!.subject;
        const { systemId } = await readBody(
          context,
          objectSchema((value) => ({ systemId: stringField(value.systemId, "systemId", 64) })),
        );
        await bookmarks.remove(playerId, systemId);
        reply(context.response, "/api/world/bookmarks", await bookmarks.list(playerId));
      },
      [authenticated],
    );
  }

  if (options.guide) {
    const guide = options.guide;
    router.add(
      "GET",
      "/api/overview",
      async ({ response, principal }) => {
        reply(response, "/api/overview", await guide.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/codex",
      async ({ response }) => {
        reply(response, "/api/codex", codexFigures());
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/overview/summary",
      async ({ response, principal }) => {
        reply(response, "/api/overview/summary", await guide.summary(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/guide/claim",
      async (context) => {
        const playerId = context.principal!.subject;
        const { step } = await readBody(
          context,
          objectSchema((value) => ({ step: stringField(value.step, "step", 32) })),
        );
        await guide.claim(playerId, step);
        send(context.response, 200, await guide.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.research) {
    const research = options.research;
    router.add(
      "GET",
      "/api/research",
      async ({ response, principal }) => {
        reply(response, "/api/research", await research.overview(principal!.subject));
      },
      [authenticated],
    );
    const command = (
      path: string,
      run: (context: HttpContext, playerId: string) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/research/" + path,
        async (context) => {
          const playerId = context.principal!.subject;
          await run(context, playerId);
          send(context.response, 200, await research.overview(playerId));
        },
        [authenticated],
      );
    command("start", async (context, playerId) => {
      const input = await readBody(
        context,
        objectSchema((value) => ({
          shipId: stringField(value.shipId, "shipId", 64),
          technology: stringField(value.technology, "technology", 32),
          idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
        })),
      );
      await research.start({ playerId, ...input });
    });
    command("focus", async (context, playerId) => {
      const { branch } = await readBody(
        context,
        objectSchema((value) => ({ branch: stringField(value.branch, "branch", 32) })),
      );
      await research.specialize(playerId, branch);
    });
    command("blueprints/learn", async (context, playerId) => {
      const { shipId, recipeId } = await readBody(
        context,
        objectSchema((value) => ({
          shipId: stringField(value.shipId, "shipId", 64),
          recipeId: stringField(value.recipeId, "recipeId", 64),
        })),
      );
      await research.learn(playerId, shipId, recipeId);
    });
    command("blueprints/purchase", async (context, playerId) => {
      const input = await readBody(
        context,
        objectSchema((value) => ({
          shipId: stringField(value.shipId, "shipId", 64),
          recipeId: stringField(value.recipeId, "recipeId", 64),
          idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
        })),
      );
      await research.buyBlueprint({ playerId, ...input });
    });
  }

  if (options.crafting) {
    const crafting = options.crafting;
    router.add(
      "GET",
      "/api/crafting",
      async ({ response, principal }) => {
        reply(response, "/api/crafting", await crafting.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/crafting/start",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            recipeId: stringField(value.recipeId, "recipeId", 64),
            place: stringField(value.place, "place", 16) as CraftingPlace,
            runs: quantityField(value.runs),
            withParts: value.withParts === true,
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await crafting.start({ playerId, ...input });
        send(context.response, 200, await crafting.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/crafting/cancel",
      async (context) => {
        const playerId = context.principal!.subject;
        const { jobId } = await readBody(
          context,
          objectSchema((value) => ({ jobId: uuidField(value.jobId, "jobId") })),
        );
        await crafting.cancel(playerId, jobId);
        send(context.response, 200, await crafting.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.alerts) {
    const alerts = options.alerts;
    const language = (value: unknown): AlertLanguage => (value === "en" ? "en" : "de");
    const kinds = (value: unknown): string[] => {
      if (!Array.isArray(value) || value.length > 32) {
        throw new AppError("Invalid notification settings", 400, "VALIDATION_FAILED");
      }
      return value.map((kind) => stringField(kind, "kind", 32));
    };
    router.add(
      "GET",
      "/api/alerts",
      async ({ response, principal }) => {
        reply(response, "/api/alerts", await alerts.settings(principal!.subject));
      },
      [authenticated],
    );
    // A service worker asks for this after the browser was woken.
    router.add(
      "GET",
      "/api/alerts/waiting",
      async ({ response, principal }) => {
        reply(response, "/api/alerts/waiting", await alerts.waiting(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/alerts",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            language: language(value.language),
            push: kinds(value.push),
            mail: kinds(value.mail),
          })),
        );
        send(context.response, 200, await alerts.save(context.principal!.subject, input));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/alerts/code",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({ language: language(value.language) })),
        );
        await alerts.sendCode(context.principal!.subject, input.language);
        send(context.response, 202, { status: "code_sent" });
      },
      [authenticated, credentialRateLimit],
    );
    router.add(
      "POST",
      "/api/alerts/confirm",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({ code: stringField(value.code, "code", 16) })),
        );
        send(
          context.response,
          200,
          await alerts.confirmCode(context.principal!.subject, input.code),
        );
      },
      [authenticated, credentialRateLimit],
    );
    router.add(
      "POST",
      "/api/alerts/browser",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            endpoint: stringField(value.endpoint, "endpoint", 1_024),
            active: value.active === true,
          })),
        );
        const playerId = context.principal!.subject;
        if (input.active) {
          await alerts.subscribe(playerId, context.accountSession!.sessionId, input.endpoint);
        } else {
          await alerts.unsubscribe(playerId, input.endpoint);
        }
        send(context.response, 200, { status: input.active ? "subscribed" : "unsubscribed" });
      },
      [authenticated],
    );
  }

  if (options.news) {
    const news = options.news;
    router.add(
      "GET",
      "/api/news",
      async ({ response }) => {
        reply(response, "/api/news", await news.latest());
      },
      [authenticated],
    );
  }

  if (options.achievements) {
    const achievements = options.achievements;
    router.add(
      "GET",
      "/api/social/achievements",
      async ({ response, principal }) => {
        const overview = await achievements.overview(principal!.subject);
        reply(response, "/api/social/achievements", overview);
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/social/leaderboards",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const period = leaderboardPeriods.find((entry) => entry === query.get("period"));
        const scope = leaderboardScopes.find((entry) => entry === query.get("scope"));
        if (!period || !scope) {
          throw new AppError("Invalid leaderboard", 400, "VALIDATION_FAILED");
        }
        reply(
          response,
          "/api/social/leaderboards",
          await achievements.leaderboards(principal!.subject, period, scope),
        );
      },
      [authenticated],
    );
  }

  if (options.social) {
    const social = options.social;
    const actions: readonly string[] = ["request", "accept", "remove", "block", "unblock"];
    const lookupRateLimit = rateLimit({ capacity: 20, refillPerSecond: 0.5 });
    router.add(
      "GET",
      "/api/social",
      async ({ response, principal }) => {
        reply(response, "/api/social", await social.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/social/player",
      async ({ request, response }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const id = query.get("id");
        const player = await social.find(
          id === null
            ? { name: stringField(query.get("name"), "name", 64) }
            : { id: uuidField(id, "id") },
        );
        reply(response, "/api/social/player", { player });
      },
      [authenticated, lookupRateLimit],
    );
    router.add(
      "GET",
      "/api/social/players",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const page = Number(query.get("page") ?? 1);
        const search = query.get("search") ?? "";
        if (!Number.isInteger(page) || page < 1 || page > 10_000 || search.length > 64) {
          throw new AppError("Invalid page", 400, "VALIDATION_FAILED");
        }
        reply(
          response,
          "/api/social/players",
          await social.players(principal!.subject, search, page),
        );
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/social/profile",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => {
            if (typeof value.hideOnline !== "boolean" || typeof value.unlisted !== "boolean") {
              throw new AppError("Invalid profile", 400, "VALIDATION_FAILED");
            }
            return {
              avatar: stringField(value.avatar, "avatar", 32),
              hideOnline: value.hideOnline,
              unlisted: value.unlisted,
              title: value.title === null ? null : stringField(value.title, "title", 32),
            };
          }),
        );
        await social.updateProfile(context.principal!.subject, input);
        send(context.response, 200, { status: "saved" });
      },
      [authenticated, requirePermission("profile:write")],
    );
    router.add(
      "POST",
      "/api/social/contacts",
      async (context) => {
        const { playerId, action } = await readBody(
          context,
          objectSchema((value) => {
            const action = stringField(value.action, "action", 16);
            if (!actions.includes(action)) {
              throw new AppError("Invalid action", 400, "VALIDATION_FAILED");
            }
            return {
              playerId: uuidField(value.playerId, "playerId"),
              action: action as ContactAction,
            };
          }),
        );
        await social.contact(context.principal!.subject, playerId, action);
        send(context.response, 200, { status: "saved" });
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/social/messages",
      async ({ request, response, principal }) => {
        const partner = new URL(request.url ?? "/", "http://localhost").searchParams.get("with");
        const messages =
          partner === null
            ? await social.globalMessages()
            : partner === "crew"
              ? await social.crewMessages(principal!.subject)
              : await social.conversation(principal!.subject, uuidField(partner, "with"));
        reply(response, "/api/social/messages", { messages });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/social/messages",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            id: uuidField(value.id, "id"),
            recipientId:
              value.to === undefined || value.to === "crew" ? null : uuidField(value.to, "to"),
            toCrew: value.to === "crew",
            text: stringField(value.text, "text", 500),
          })),
        );
        await social.send({ ...input, senderId: context.principal!.subject });
        send(context.response, 200, { status: "sent" });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/admin/chat/remove",
      async (context) => {
        const messageId = await readBody(
          context,
          objectSchema((value) => uuidField(value.messageId, "messageId")),
        );
        await social.removeGlobal(context.principal!.subject, messageId);
        send(context.response, 200, { status: "removed" });
      },
      [authenticated, requirePermission("chat:moderate")],
    );
  }

  if (options.crews) {
    const crews = options.crews;
    router.add(
      "GET",
      "/api/crew",
      async ({ response, principal }) => {
        reply(response, "/api/crew", await crews.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/crews",
      async ({ request, response }) => {
        const search = new URL(request.url ?? "/", "http://localhost").searchParams.get("name");
        reply(response, "/api/crews", {
          crews: await crews.directory((search ?? "").slice(0, 32)),
        });
      },
      [authenticated],
    );
    /** Every action answers with the new state of the crew page. */
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/crew/" + name,
        async (context) => {
          const playerId = context.principal!.subject;
          await run(playerId, await readBody(context, objectSchema(parse)));
          send(context.response, 200, await crews.overview(playerId));
        },
        [authenticated],
      );
    const playerIn = (value: Record<string, unknown>) => uuidField(value.playerId, "playerId");
    const crewIn = (value: Record<string, unknown>) => uuidField(value.crewId, "crewId");
    const idIn = (value: Record<string, unknown>) => uuidField(value.id, "id");
    const booking = (value: Record<string, unknown>) => ({
      id: idIn(value),
      amount: stringField(value.amountMinorUnits, "amountMinorUnits", 15),
    });
    action(
      "found",
      (value) => ({
        name: stringField(value.name, "name", 64),
        emblem: stringField(value.emblem, "emblem", 32),
      }),
      (playerId, input) => crews.found(playerId, input),
    );
    action(
      "edit",
      (value) => ({
        ...(value.name === undefined ? {} : { name: stringField(value.name, "name", 64) }),
        ...(value.emblem === undefined ? {} : { emblem: stringField(value.emblem, "emblem", 32) }),
        ...(value.description === undefined
          ? {}
          : { description: optionalText(value.description, "description", 1000) }),
        ...(value.internalRules === undefined
          ? {}
          : { internalRules: optionalText(value.internalRules, "internalRules", 2000) }),
        ...(value.acceptsApplications === undefined
          ? {}
          : {
              acceptsApplications: booleanField(value.acceptsApplications, "acceptsApplications"),
            }),
      }),
      (playerId, input) => crews.edit(playerId, input),
    );
    action("invite", playerIn, (playerId, target) => crews.invite(playerId, target));
    action("reject", playerIn, (playerId, target) => crews.rejectRequest(playerId, target));
    action("lead", playerIn, (playerId, target) => crews.appointLeader(playerId, target));
    action("apply", crewIn, (playerId, crewId) => crews.apply(playerId, crewId));
    action("decline", crewIn, (playerId, crewId) => crews.withdrawRequest(playerId, crewId));
    action(
      "exclude",
      (value) => ({ target: playerIn(value), reason: stringField(value.reason, "reason", 300) }),
      (playerId, input) => crews.exclude(playerId, input.target, input.reason),
    );
    action(
      "appeal",
      (value) => ({ id: idIn(value), appeal: stringField(value.appeal, "appeal", 500) }),
      (playerId, input) => crews.appeal(playerId, input.id, input.appeal),
    );
    action(
      "decide",
      (value) => ({ id: idIn(value), accept: booleanField(value.accept, "accept") }),
      (playerId, input) => crews.decideAppeal(playerId, input.id, input.accept),
    );
    action(
      "leave",
      () => null,
      (playerId) => crews.leave(playerId),
    );
    action(
      "assign",
      (value) => ({
        target: playerIn(value),
        rankId: uuidField(value.rankId, "rankId"),
        roleIds: stringList(value.roleIds, "roleIds", 20).map((id) => uuidField(id, "roleIds")),
      }),
      (playerId, input) => crews.assign(playerId, input.target, input.rankId, input.roleIds),
    );
    action(
      "position",
      (value) => {
        if (value.kind !== "rank" && value.kind !== "role") {
          throw new AppError("Invalid kind", 400, "VALIDATION_FAILED");
        }
        return {
          kind: value.kind as "rank" | "role",
          id: value.id === undefined ? null : idIn(value),
          position: {
            name: stringField(value.name, "name", 32),
            rights: stringList(value.rights, "rights", 50),
            dailyLimitMinorUnits: stringField(
              value.dailyLimitMinorUnits,
              "dailyLimitMinorUnits",
              15,
            ),
            researchLimitMinorUnits: stringField(
              value.researchLimitMinorUnits ?? "0",
              "researchLimitMinorUnits",
              15,
            ),
            share: Number(value.share),
          },
        };
      },
      (playerId, input) => crews.savePosition(playerId, input.kind, input.id, input.position),
    );
    action("raise", idIn, (playerId, id) => crews.raiseRank(playerId, id));
    action("remove-position", idIn, (playerId, id) => crews.deletePosition(playerId, id));
    action(
      "status",
      (value) => optionalText(value.status, "status", 80),
      (playerId, status) => crews.setStatus(playerId, status),
    );
    action(
      "announce",
      (value) => stringField(value.message, "message", 500),
      (playerId, message) => crews.announce(playerId, message),
    );
    action(
      "pin",
      (value) => ({ id: idIn(value), pinned: booleanField(value.pinned, "pinned") }),
      (playerId, input) => crews.pin(playerId, input.id, input.pinned),
    );
    action("deposit", booking, (playerId, input) =>
      crews.deposit(playerId, input.id, input.amount),
    );
    action("withdraw", booking, (playerId, input) =>
      crews.withdraw(playerId, input.id, input.amount),
    );
    const goods = (value: Record<string, unknown>) => ({
      id: idIn(value),
      containerId: uuidField(value.containerId, "containerId"),
      stackId: uuidField(value.stackId, "stackId"),
      quantity: quantityField(value.quantity),
    });
    action("store", goods, (playerId, input) => crews.storeGoods(playerId, input));
    action("take", goods, (playerId, input) => crews.takeGoods(playerId, input));
    action(
      "extend-storage",
      (value) => quantityField(value.fromUnits),
      (playerId, fromUnits) => crews.extendStorage(playerId, fromUnits),
    );
    action(
      "dissolve",
      (value) => stringField(value.name, "name", 64),
      (playerId, name) => crews.dissolve(playerId, name),
    );
  }

  if (options.upkeep) {
    const upkeep = options.upkeep;
    router.add(
      "GET",
      "/api/ships/costs",
      async ({ response, principal }) => {
        reply(response, "/api/ships/costs", await upkeep.overview(principal!.subject));
      },
      [authenticated],
    );
  }
  if (options.supplies) {
    const supplies = options.supplies;
    router.add(
      "GET",
      "/api/ships/supplies",
      async ({ response, principal }) => {
        reply(response, "/api/ships/supplies", await supplies.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/ships/supplies",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            supply: stringField(value.supply, "supply", 32) as Supply,
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await supplies.use(playerId, input.shipId, input.supply, input.idempotencyKey);
        send(context.response, 200, await supplies.overview(playerId));
      },
      [authenticated],
    );
  }
  // Ships of the crew follow the same kind of order as own ones.
  for (const [path, orders] of [
    ["/api/ships/orders", options.orders],
    ["/api/crew/ships/orders", options.crewRoutes],
  ] as const) {
    if (!orders) continue;
    router.add(
      "GET",
      path,
      async ({ response, principal }) => {
        reply(response, path, await orders.overview(principal!.subject));
      },
      [authenticated],
    );
    const wholeNumber = (value: unknown) => {
      if (!Number.isSafeInteger(value)) {
        throw new AppError("Invalid coordinate", 400, "VALIDATION_FAILED");
      }
      return value as number;
    };
    const step = objectSchema((value) => ({
      sector: {
        x: wholeNumber(value.x),
        y: wholeNumber(value.y),
        z: wholeNumber(value.z),
      },
      systemId: stringField(value.systemId, "systemId", 64),
      action: stringField(value.action, "action", 8) as OrderAction,
      itemId: value.itemId == null ? null : stringField(value.itemId, "itemId", 100),
      quantity: value.quantity == null ? null : Number(value.quantity),
      limitMinorUnits:
        value.limitMinorUnits == null
          ? null
          : stringField(value.limitMinorUnits, "limitMinorUnits", 15),
    }));
    router.add(
      "PUT",
      path,
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => {
            if (!Array.isArray(value.steps) || value.steps.length > 20) {
              throw new AppError("Invalid steps", 400, "VALIDATION_FAILED");
            }
            return {
              shipId: stringField(value.shipId, "shipId", 64),
              steps: value.steps.map((entry) => step.parse(entry)),
              repeating: value.repeating === true,
              autoCombat: value.autoCombat === true,
            };
          }),
        );
        await orders.save(playerId, input);
        send(context.response, 200, await orders.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      path,
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            action: stringField(value.action, "action", 8) as "pause" | "resume" | "cancel",
          })),
        );
        await orders.change(playerId, input.shipId, input.action);
        send(context.response, 200, await orders.overview(playerId));
      },
      [authenticated],
    );
  }
  if (options.salvage) {
    const salvage = options.salvage;
    router.add(
      "GET",
      "/api/salvage",
      async ({ response, principal }) => {
        reply(response, "/api/salvage", await salvage.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/salvage",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            id: uuidField(value.id, "id"),
            shipId: stringField(value.shipId, "shipId", 64),
            action: stringField(value.action, "action", 16),
          })),
        );
        await salvage.act(context.principal!.subject, input);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
  }
  if (options.lostShips) {
    const lostShips = options.lostShips;
    const lists = [
      ["/api/ships/lost", (playerId: string) => lostShips.own(playerId)],
      ["/api/crew/ships/lost", (playerId: string) => lostShips.ofCrew(playerId)],
    ] as const;
    for (const [path, list] of lists) {
      router.add(
        "GET",
        path,
        async ({ response, principal }) => {
          reply(response, path, await list(principal!.subject));
        },
        [authenticated],
      );
    }
    router.add(
      "POST",
      "/api/ships/lost",
      async (context) => {
        const { id } = await readBody(
          context,
          objectSchema((value) => ({ id: uuidField(value.id, "id") })),
        );
        await lostShips.rebuild(context.principal!.subject, id);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/crew/ships/lost",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            lostShipId: uuidField(value.id, "id"),
            source: stringField(value.source, "source", 16) as "wallet" | "treasury",
            credits: Number(value.credits),
            idempotencyKey: uuidField(value.idempotencyKey, "idempotencyKey"),
          })),
        );
        await lostShips.contribute(context.principal!.subject, input);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
  }
  if (options.operations) {
    const operations = options.operations;
    router.add(
      "GET",
      "/api/crew/operations",
      async ({ response, principal }) => {
        reply(response, "/api/crew/operations", await operations.overview(principal!.subject));
      },
      [authenticated],
    );
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/crew/operations/" + name,
        async (context) => {
          await run(context.principal!.subject, await readBody(context, objectSchema(parse)));
          send(context.response, 200, { ok: true });
        },
        [authenticated],
      );
    const byId = (value: Record<string, unknown>) => ({ id: uuidField(value.id, "id") });
    const list = <T>(value: unknown, name: string, entry: (item: unknown) => T): T[] => {
      if (!Array.isArray(value) || value.length > 50) {
        throw new AppError("Invalid " + name, 400, "VALIDATION_FAILED");
      }
      return value.map(entry);
    };
    const coordinate = (value: unknown) => {
      if (!Number.isSafeInteger(value)) {
        throw new AppError("Invalid coordinate", 400, "VALIDATION_FAILED");
      }
      return value as number;
    };
    action(
      "fleet",
      (value) => ({
        ...byId(value),
        name: stringField(value.name, "name", 40),
        shipIds: list(value.shipIds, "shipIds", (item) => stringField(item, "shipId", 64)),
        positionIds: list(value.positionIds, "positionIds", (item) =>
          uuidField(item, "positionId"),
        ),
      }),
      (playerId, input) => operations.saveFleet(playerId, input),
    );
    action("remove-fleet", byId, (playerId, input) => operations.removeFleet(playerId, input.id));
    action(
      "plan",
      (value) => ({
        ...byId(value),
        fleetId: uuidField(value.fleetId, "fleetId"),
        kind: stringField(value.kind, "kind", 16),
        sector: { x: coordinate(value.x), y: coordinate(value.y), z: coordinate(value.z) },
        systemId: stringField(value.systemId, "systemId", 64),
      }),
      (playerId, input) => operations.plan(playerId, input),
    );
    action(
      "answer",
      (value) => ({ ...byId(value), attending: value.attending === true }),
      (playerId, input) => operations.answer(playerId, input.id, input.attending),
    );
    action("cancel", byId, (playerId, input) => operations.cancel(playerId, input.id));
    action(
      "start",
      (value) => ({
        ...byId(value),
        maxCostMinorUnits: stringField(value.maxCostMinorUnits, "maxCostMinorUnits", 18),
      }),
      (playerId, input) => operations.start(playerId, input.id, input.maxCostMinorUnits),
    );
  }
  if (options.defense) {
    const defense = options.defense;
    router.add(
      "GET",
      "/api/crew/defense",
      async ({ response, principal }) => {
        reply(response, "/api/crew/defense", await defense.overview(principal!.subject));
      },
      [authenticated],
    );
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/crew/defense/" + name,
        async (context) => {
          await run(context.principal!.subject, await readBody(context, objectSchema(parse)));
          send(context.response, 200, { ok: true });
        },
        [authenticated],
      );
    const costIn = (value: Record<string, unknown>) => ({
      maxCostMinorUnits: stringField(value.maxCostMinorUnits, "maxCostMinorUnits", 18),
    });
    action(
      "rules",
      (value) => {
        if (!Array.isArray(value.fleetIds) || value.fleetIds.length > 50) {
          throw new AppError("Invalid fleetIds", 400, "VALIDATION_FAILED");
        }
        return {
          ...costIn(value),
          respond: stringField(value.respond, "respond", 8),
          guards: Number(value.guards),
          fleetIds: value.fleetIds.map((id) => uuidField(id, "fleetId")),
        };
      },
      (playerId, input) => defense.saveRules(playerId, input),
    );
    action(
      "send",
      (value) => ({
        ...costIn(value),
        raidId: uuidField(value.raidId, "raidId"),
        fleetId: uuidField(value.fleetId, "fleetId"),
      }),
      (playerId, input) => defense.send(playerId, input),
    );
  }
  if (options.crewShips) {
    const crewShips = options.crewShips;
    router.add(
      "GET",
      "/api/crew/ships",
      async ({ response, principal }) => {
        reply(response, "/api/crew/ships", await crewShips.overview(principal!.subject));
      },
      [authenticated],
    );
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/crew/ships/" + name,
        async (context) => {
          await run(context.principal!.subject, await readBody(context, objectSchema(parse)));
          send(context.response, 200, { ok: true });
        },
        [authenticated],
      );
    const byShip = (value: Record<string, unknown>) => ({
      shipId: stringField(value.shipId, "shipId", 64),
    });
    const paid = (value: Record<string, unknown>) => ({
      ...byShip(value),
      idempotencyKey: uuidField(value.idempotencyKey, "idempotencyKey"),
    });
    action(
      "buy",
      (value) => ({
        deliveryShipId: stringField(value.deliveryShipId, "deliveryShipId", 64),
        shipClass: stringField(value.shipClass, "shipClass", 16) as ShipClass,
        name: stringField(value.name, "name", 64),
        idempotencyKey: uuidField(value.idempotencyKey, "idempotencyKey"),
      }),
      (playerId, input) => crewShips.buy(playerId, input),
    );
    action("sell", paid, (playerId, input) =>
      crewShips.sell(playerId, input.shipId, input.idempotencyKey),
    );
    action("repair", paid, (playerId, input) =>
      crewShips.repair(playerId, input.shipId, input.idempotencyKey),
    );
    action("take", byShip, (playerId, input) => crewShips.takeControl(playerId, input.shipId));
    action("release", byShip, (playerId, input) => crewShips.release(playerId, input.shipId));
  }
  if (options.development) {
    const development = options.development;
    router.add(
      "GET",
      "/api/crew/development",
      async ({ response, principal }) => {
        reply(response, "/api/crew/development", await development.overview(principal!.subject));
      },
      [authenticated],
    );
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/crew/development/" + name,
        async (context) => {
          await run(context.principal!.subject, await readBody(context, objectSchema(parse)));
          send(context.response, 200, { ok: true });
        },
        [authenticated],
      );
    const byId = (value: Record<string, unknown>) => ({ id: uuidField(value.id, "id") });
    const byTask = (value: Record<string, unknown>) => ({
      projectId: uuidField(value.projectId, "projectId"),
      itemId: stringField(value.itemId, "itemId", 100),
    });
    action(
      "research",
      (value) => ({
        ...byId(value),
        technology: stringField(value.technology, "technology", 40),
        baseId: uuidField(value.baseId, "baseId"),
      }),
      (playerId, input) => development.startResearch(playerId, input),
    );
    action(
      "hire",
      (value) => ({ ...byId(value), role: stringField(value.role, "role", 40) }),
      (playerId, input) => development.hire(playerId, input),
    );
    action("dismiss", byId, (playerId, input) => development.dismiss(playerId, input.id));
    action(
      "assign",
      (value) => {
        if (value.placeType === null) return { ...byId(value), place: null };
        const type = stringField(value.placeType, "placeType", 16);
        const id =
          type === "ship"
            ? stringField(value.placeId, "placeId", 64)
            : uuidField(value.placeId, "placeId");
        return { ...byId(value), place: { type, id } };
      },
      (playerId, input) => development.assign(playerId, input.id, input.place),
    );
    action(
      "project",
      (value) => ({ ...byId(value), kind: stringField(value.kind, "kind", 40) }),
      (playerId, input) => development.startProject(playerId, input),
    );
    action("cancel-project", byId, (playerId, input) =>
      development.cancelProject(playerId, input.id),
    );
    action(
      "task",
      (value) => ({
        ...byTask(value),
        assigneeId: value.assigneeId === null ? null : uuidField(value.assigneeId, "assigneeId"),
      }),
      (playerId, input) => development.assignTask(playerId, input),
    );
    action(
      "deliver",
      (value) => ({
        ...byId(value),
        ...byTask(value),
        quantity: quantityField(value.quantity),
        containerId:
          value.containerId === null ? null : uuidField(value.containerId, "containerId"),
      }),
      (playerId, input) => development.deliver(playerId, input),
    );
  }
  if (options.planning) {
    const planning = options.planning;
    router.add(
      "GET",
      "/api/crew/planning",
      async ({ response, principal }) => {
        reply(response, "/api/crew/planning", await planning.overview(principal!.subject));
      },
      [authenticated],
    );
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/crew/planning/" + name,
        async (context) => {
          await run(context.principal!.subject, await readBody(context, objectSchema(parse)));
          send(context.response, 200, { ok: true });
        },
        [authenticated],
      );
    const byId = (value: Record<string, unknown>) => ({ id: uuidField(value.id, "id") });
    const texts = (value: unknown, name: string, limit: number): string[] => {
      if (!Array.isArray(value) || value.length > limit) {
        throw new AppError("Invalid " + name, 400, "VALIDATION_FAILED");
      }
      return value.map((entry) => stringField(entry, name, 200));
    };
    action(
      "task",
      (value) => ({
        ...byId(value),
        assigneeId: uuidField(value.assigneeId, "assigneeId"),
        title: stringField(value.title, "title", 200),
        note: optionalText(value.note, "note", 1000),
        dueAt: value.dueAt === null ? null : stringField(value.dueAt, "dueAt", 40),
      }),
      (playerId, input) => planning.createTask(playerId, input),
    );
    action(
      "task-status",
      (value) => ({ ...byId(value), status: stringField(value.status, "status", 16) }),
      (playerId, input) => planning.setTaskStatus(playerId, input.id, input.status),
    );
    action("remove-task", byId, (playerId, input) => planning.removeTask(playerId, input.id));
    action(
      "event",
      (value) => ({
        ...byId(value),
        title: stringField(value.title, "title", 200),
        note: optionalText(value.note, "note", 1000),
        startsAt: stringField(value.startsAt, "startsAt", 40),
      }),
      (playerId, input) => planning.saveEvent(playerId, input),
    );
    action("remove-event", byId, (playerId, input) => planning.removeEvent(playerId, input.id));
    action(
      "answer",
      (value) => ({ ...byId(value), attending: booleanField(value.attending, "attending") }),
      (playerId, input) => planning.answerEvent(playerId, input.id, input.attending),
    );
    action(
      "poll",
      (value) => ({
        ...byId(value),
        question: stringField(value.question, "question", 400),
        options: texts(value.options, "options", 6),
        positionIds: texts(value.positionIds, "positionIds", 50).map((id) =>
          uuidField(id, "positionIds"),
        ),
        majority: stringField(value.majority, "majority", 16),
        secret: booleanField(value.secret, "secret"),
        endsAt: stringField(value.endsAt, "endsAt", 40),
      }),
      (playerId, input) => planning.createPoll(playerId, input),
    );
    action(
      "vote",
      (value) => ({ ...byId(value), choice: Number(value.choice) }),
      (playerId, input) => planning.vote(playerId, input.id, input.choice),
    );
    action(
      "deputy",
      (value) => ({
        playerId: uuidField(value.playerId, "playerId"),
        rights: texts(value.rights, "rights", 50),
        endsAt: stringField(value.endsAt, "endsAt", 40),
      }),
      (playerId, input) =>
        planning.appointDeputy(playerId, input.playerId, input.rights, input.endsAt),
    );
    action(
      "dismiss-deputy",
      (value) => ({ playerId: uuidField(value.playerId, "playerId") }),
      (playerId, input) => planning.dismissDeputy(playerId, input.playerId),
    );
  }

  if (options.bases) {
    const bases = options.bases;
    router.add(
      "GET",
      "/api/bases",
      async ({ response, principal }) => {
        reply(response, "/api/bases", await bases.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/bases/on-planet",
      async ({ request, response, principal }) => {
        const planetId =
          new URL(request.url ?? "/", "http://localhost").searchParams.get("planetId") ?? "";
        reply(response, "/api/bases/on-planet", await bases.onPlanet(principal!.subject, planetId));
      },
      [authenticated],
    );
    /** Every action answers with the new state of all bases. */
    const action = <T>(
      name: string,
      parse: (value: Record<string, unknown>) => T,
      run: (playerId: string, input: T) => Promise<void>,
    ) =>
      router.add(
        "POST",
        "/api/bases/" + name,
        async (context) => {
          const playerId = context.principal!.subject;
          await run(playerId, await readBody(context, objectSchema(parse)));
          send(context.response, 200, await bases.overview(playerId));
        },
        [authenticated],
      );
    const shipIn = (value: Record<string, unknown>) => ({
      shipId: stringField(value.shipId, "shipId", 64),
    });
    const planetIn = (value: Record<string, unknown>) => ({
      ...shipIn(value),
      planetId: stringField(value.planetId, "planetId", 64),
    });
    const baseIn = (value: Record<string, unknown>) => ({
      baseId: uuidField(value.baseId, "baseId"),
    });
    const goods = (value: Record<string, unknown>) => ({
      ...baseIn(value),
      id: uuidField(value.id, "id"),
      containerId: uuidField(value.containerId, "containerId"),
      stackId: uuidField(value.stackId, "stackId"),
      quantity: quantityField(value.quantity),
    });
    action(
      "claim",
      (value) => ({
        ...planetIn(value),
        forCrew: value.forCrew === undefined ? false : booleanField(value.forCrew, "forCrew"),
      }),
      (playerId, input) => bases.claim(playerId, input.shipId, input.planetId, input.forCrew),
    );
    action(
      "build",
      (value) => ({
        ...planetIn(value),
        site: stringField(value.site, "site", 64),
        name: stringField(value.name, "name", 64),
      }),
      (playerId, input) => bases.build(playerId, input),
    );
    action(
      "extend",
      (value) => ({
        ...shipIn(value),
        ...baseIn(value),
        id: uuidField(value.id, "id"),
        kind: stringField(value.kind, "kind", 16),
      }),
      (playerId, input) => bases.extend(playerId, input),
    );
    action(
      "demolish",
      (value) => ({ ...baseIn(value), moduleId: uuidField(value.moduleId, "moduleId") }),
      (playerId, input) => bases.demolish(playerId, input.baseId, input.moduleId),
    );
    action(
      "guard",
      (value) => ({
        ...baseIn(value),
        id: uuidField(value.id, "id"),
        guards: quantityField(value.guards),
      }),
      (playerId, input) => bases.guard(playerId, input),
    );
    action(
      "protect",
      (value) => ({ ...baseIn(value), id: uuidField(value.id, "id") }),
      (playerId, input) => bases.protect(playerId, input),
    );
    action("alarm", baseIn, (playerId, input) => bases.alarm(playerId, input.baseId));
    action(
      "produce",
      (value) => ({
        ...baseIn(value),
        id: uuidField(value.id, "id"),
        recipeId: stringField(value.recipeId, "recipeId", 64),
        runs: quantityField(value.runs),
      }),
      (playerId, input) => bases.produce(playerId, input),
    );
    action(
      "operate",
      (value) => ({ ...baseIn(value), operating: booleanField(value.operating, "operating") }),
      (playerId, input) => bases.setOperating(playerId, input.baseId, input.operating),
    );
    action(
      "rename",
      (value) => ({ ...baseIn(value), name: stringField(value.name, "name", 64) }),
      (playerId, input) => bases.rename(playerId, input.baseId, input.name),
    );
    action(
      "market",
      (value) => ({ ...baseIn(value), feeBasisPoints: Number(value.feeBasisPoints) }),
      (playerId, input) => bases.setMarketFee(playerId, input.baseId, input.feeBasisPoints),
    );
    action("store", goods, (playerId, input) => bases.store(playerId, input));
    action("take", goods, (playerId, input) => bases.take(playerId, input));
  }

  if (options.exploration) {
    const exploration = options.exploration;
    const target = (value: Record<string, unknown>) => ({
      sector: sectorField((key) => value[key]),
      systemId: stringField(value.systemId, "systemId", 40),
      shipId: stringField(value.shipId, "shipId", 64),
    });
    router.add(
      "GET",
      "/api/exploration/system",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const sector = sectorField((key) => {
          const raw = query.get(key);
          return raw !== null && /^-?\d+$/.test(raw) ? Number(raw) : undefined;
        });
        const systemId = stringField(query.get("systemId"), "systemId", 40);
        reply(
          response,
          "/api/exploration/system",
          await exploration.system(principal!.subject, sector, systemId),
        );
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/scan",
      async (context) => {
        const playerId = context.principal!.subject;
        const { sector, systemId, shipId } = await readBody(context, objectSchema(target));
        await exploration.scan(playerId, sector, systemId, shipId);
        send(context.response, 200, await exploration.system(playerId, sector, systemId));
      },
      [authenticated, requirePermission("world:discover")],
    );
    router.add(
      "POST",
      "/api/exploration/investigate",
      async (context) => {
        const playerId = context.principal!.subject;
        const { sector, systemId, shipId, locationId } = await readBody(
          context,
          objectSchema((value) => ({
            ...target(value),
            locationId: stringField(value.locationId, "locationId", 64),
          })),
        );
        await exploration.investigate(playerId, sector, systemId, locationId, shipId);
        send(context.response, 200, await exploration.system(playerId, sector, systemId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/solve",
      async (context) => {
        const playerId = context.principal!.subject;
        const { sector, systemId, shipId, locationId } = await readBody(
          context,
          objectSchema((value) => ({
            ...target(value),
            locationId: stringField(value.locationId, "locationId", 64),
          })),
        );
        await exploration.solve(playerId, sector, systemId, locationId, shipId);
        send(context.response, 200, await exploration.system(playerId, sector, systemId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/probe",
      async (context) => {
        const playerId = context.principal!.subject;
        const { sector, systemId, shipId } = await readBody(context, objectSchema(target));
        await exploration.launchProbe(playerId, sector, systemId, shipId);
        send(context.response, 200, await exploration.system(playerId, sector, systemId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/adopt",
      async (context) => {
        const playerId = context.principal!.subject;
        const { sector, systemId } = await readBody(
          context,
          objectSchema((value) => ({
            sector: sectorField((key) => value[key]),
            systemId: stringField(value.systemId, "systemId", 40),
          })),
        );
        await exploration.adopt(playerId, sector, systemId);
        send(context.response, 200, await exploration.system(playerId, sector, systemId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/share",
      async (context) => {
        const playerId = context.principal!.subject;
        const { systemId, friendId } = await readBody(
          context,
          objectSchema((value) => ({
            systemId: stringField(value.systemId, "systemId", 40),
            friendId: stringField(value.friendId, "friendId", 36),
          })),
        );
        await exploration.share(playerId, systemId, friendId);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/publication",
      async (context) => {
        const playerId = context.principal!.subject;
        const systemId = await readBody(
          context,
          objectSchema((value) => stringField(value.systemId, "systemId", 40)),
        );
        await exploration.publish(playerId, systemId);
        send(context.response, 200, await exploration.log(playerId));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/exploration/ground",
      async ({ request, response, principal }) => {
        const query = new URL(request.url ?? "/", "http://localhost").searchParams;
        const sector = sectorField((key) => {
          const raw = query.get(key);
          return raw !== null && /^-?\d+$/.test(raw) ? Number(raw) : undefined;
        });
        const systemId = stringField(query.get("systemId"), "systemId", 40);
        const planetId = stringField(query.get("planetId"), "planetId", 40);
        reply(
          response,
          "/api/exploration/ground",
          await exploration.ground(principal!.subject, sector, systemId, planetId),
        );
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/zone",
      async (context) => {
        const playerId = context.principal!.subject;
        const { sector, systemId, shipId, zoneId } = await readBody(
          context,
          objectSchema((value) => ({
            ...target(value),
            zoneId: stringField(value.zoneId, "zoneId", 64),
          })),
        );
        await exploration.exploreZone(playerId, sector, systemId, zoneId, shipId);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/exploration/hints",
      async ({ response, principal }) => {
        reply(response, "/api/exploration/hints", await exploration.hints(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/exploration/log",
      async ({ response, principal }) => {
        reply(response, "/api/exploration/log", await exploration.log(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/exploration/sale",
      async (context) => {
        const playerId = context.principal!.subject;
        const systemId = await readBody(
          context,
          objectSchema((value) => stringField(value.systemId, "systemId", 40)),
        );
        await exploration.sell(playerId, systemId);
        send(context.response, 200, await exploration.log(playerId));
      },
      [authenticated],
    );
  }

  if (options.combat) {
    const combat = options.combat;
    router.add(
      "GET",
      "/api/encounters",
      async ({ response, principal }) => {
        reply(response, "/api/encounters", await combat.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/encounters/forecast",
      async ({ request, response, principal }) => {
        const shipId = new URL(request.url ?? "/", "http://localhost").searchParams.get("shipId");
        const forecast = await combat.forecast(principal!.subject, shipId ?? "");
        reply(response, "/api/encounters/forecast", forecast);
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/encounters/action",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            encounterId: uuidField(value.encounterId, "encounterId"),
            // Rounds start at zero, quantities at one.
            round: value.round === 0 ? 0 : quantityField(value.round),
            action: stringField(value.action, "action", 16) as EncounterAction,
            target: stringField(value.target ?? "hull", "target", 16) as CombatTarget,
          })),
        );
        await combat.act({ playerId, ...input });
        send(context.response, 200, await combat.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.factions) {
    const factions = options.factions;
    router.add(
      "GET",
      "/api/factions",
      async ({ response, principal }) => {
        reply(response, "/api/factions", await factions.overview(principal!.subject));
      },
      [authenticated],
    );
  }

  if (options.incidents) {
    const incidents = options.incidents;
    router.add(
      "GET",
      "/api/incidents",
      async ({ response, principal }) => {
        reply(response, "/api/incidents", await incidents.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/incidents/contribute",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            incidentId: stringField(value.incidentId, "incidentId", 200),
            shipId: stringField(value.shipId, "shipId", 64),
            side: value.side === undefined ? "" : stringField(value.side, "side", 64),
            quantity: value.quantity === undefined ? 1 : quantityField(value.quantity),
            idempotencyKey: uuidField(value.idempotencyKey, "idempotencyKey"),
          })),
        );
        await incidents.contribute({ playerId, ...input });
        send(context.response, 200, await incidents.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.missions) {
    const missions = options.missions;
    router.add(
      "GET",
      "/api/missions",
      async ({ response, principal }) => {
        reply(response, "/api/missions", await missions.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/missions/accept",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            offerKey: stringField(value.offerKey, "offerKey", 200),
            shipId: stringField(value.shipId, "shipId", 64),
          })),
        );
        await missions.accept(playerId, input.offerKey, input.shipId);
        send(context.response, 200, await missions.overview(playerId));
      },
      [authenticated],
    );
    for (const action of ["complete", "cancel"] as const) {
      router.add(
        "POST",
        "/api/missions/" + action,
        async (context) => {
          const playerId = context.principal!.subject;
          const missionId = await readBody(
            context,
            objectSchema((value) => uuidField(value.missionId, "missionId")),
          );
          await missions[action](playerId, missionId);
          send(context.response, 200, await missions.overview(playerId));
        },
        [authenticated],
      );
    }
  }

  if (options.shipyard) {
    const shipyard = options.shipyard;
    router.add(
      "GET",
      "/api/ships/configurations",
      async ({ request, response, principal }) => {
        const shipId =
          new URL(request.url ?? "/", "http://localhost").searchParams.get("shipId") ?? "";
        const configurations = await shipyard.configurations(principal!.subject, shipId);
        reply(response, "/api/ships/configurations", { configurations });
      },
      [authenticated],
    );
    router.add(
      "GET",
      "/api/shipyard",
      async ({ response, principal }) => {
        reply(response, "/api/shipyard", await shipyard.overview(principal!.subject));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/shipyard/ships",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            deliveryShipId: stringField(value.deliveryShipId, "deliveryShipId", 64),
            shipClass: stringField(value.shipClass, "shipClass", 16) as ShipClass,
            name: stringField(value.name, "name", 64),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await shipyard.buyShip({ playerId, ...input });
        send(context.response, 200, await shipyard.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/navigation/emergency",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await shipyard.callForFuel(playerId, input.shipId, input.idempotencyKey);
        send(context.response, 200, { ok: true });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/shipyard/ships/repair",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await shipyard.repair({ playerId, ...input });
        send(context.response, 200, await shipyard.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/shipyard/ships/sale",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await shipyard.sellShip({ playerId, ...input });
        send(context.response, 200, await shipyard.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/shipyard/modules",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            moduleId: stringField(value.moduleId, "moduleId", 64),
            idempotencyKey: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        await shipyard.buyModule({ playerId, ...input });
        send(context.response, 200, await shipyard.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "PUT",
      "/api/ships/modules",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            moduleId: stringField(value.moduleId, "moduleId", 64),
            slot:
              value.slot === undefined
                ? undefined
                : (stringField(value.slot, "slot", 16) as ShipSlot),
          })),
        );
        await shipyard.installModule(playerId, input.shipId, input.moduleId, input.slot);
        send(context.response, 200, await shipyard.overview(playerId));
      },
      [authenticated],
    );
    router.add(
      "DELETE",
      "/api/ships/modules",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            shipId: stringField(value.shipId, "shipId", 64),
            slot: stringField(value.slot, "slot", 16) as ShipSlot,
          })),
        );
        await shipyard.removeModule(playerId, input.shipId, input.slot);
        send(context.response, 200, await shipyard.overview(playerId));
      },
      [authenticated],
    );
  }

  if (options.ships && options.inventory && options.storage) {
    const { ships, inventory, storage } = options;
    const listStorage = async (playerId: string) =>
      storage.list(playerId, (await ships.overview(playerId)).ships);
    router.add(
      "GET",
      "/api/inventory",
      async ({ response, principal }) => {
        const containers = await listStorage(principal!.subject);
        const own = containers.find((entry) => entry.ownerType === "player");
        const units = (own?.capacityWeightGrams ?? 0) / storageConfig.cargoUnitWeightGrams;
        reply(response, "/api/inventory", {
          containers,
          expansion: {
            units,
            added: storageConfig.personalExpansion.units,
            credits: expansionPrice(units),
          },
        });
      },
      [authenticated],
    );
    if (options.personalStorage) {
      const { personalStorage } = options;
      router.add(
        "POST",
        "/api/inventory/expansion",
        async (context) => {
          const units = await readBody(
            context,
            objectSchema((value) => quantityField(value.units)),
          );
          await personalStorage.expand(context.principal!.subject, units);
          send(context.response, 200, { ok: true });
        },
        [authenticated],
      );
    }
    router.add(
      "POST",
      "/api/inventory/transfer",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            sourceId: uuidField(value.sourceId, "sourceId"),
            targetId: uuidField(value.targetId, "targetId"),
            stackId: uuidField(value.stackId, "stackId"),
            quantity: quantityField(value.quantity),
            key: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        if (options.travel) {
          const containers = await listStorage(playerId);
          const [source, target] = [input.sourceId, input.targetId].map((id) =>
            containers.find((container) => container.id === id),
          );
          // The personal inventory is carried aboard the player's first ship.
          const carrier = (container: PlayerStorageView) =>
            container.ownerType === "ship"
              ? container.ownerId
              : (containers.find((entry) => entry.ownerType === "ship")?.ownerId ?? "");
          // Storages at stations and bases have their own routes, which check the place.
          if (!source || !target) {
            throw new AppError("Inventory access denied", 403, "FORBIDDEN");
          }
          await options.travel.assertSameLocation(playerId, carrier(source), carrier(target));
        }
        await inventory.transfer(
          input.sourceId,
          input.targetId,
          { type: "player", id: playerId },
          input.stackId,
          input.quantity,
          input.key,
        );
        send(context.response, 200, { containers: await listStorage(playerId) });
      },
      [authenticated],
    );
    router.add(
      "POST",
      "/api/inventory/split",
      async (context) => {
        const playerId = context.principal!.subject;
        const input = await readBody(
          context,
          objectSchema((value) => ({
            containerId: uuidField(value.containerId, "containerId"),
            stackId: uuidField(value.stackId, "stackId"),
            quantity: quantityField(value.quantity),
            key: playerOperationKey(playerId, value.idempotencyKey),
          })),
        );
        const stackId = await inventory.split(
          input.containerId,
          { type: "player", id: playerId },
          input.stackId,
          input.quantity,
          input.key,
        );
        send(context.response, 200, { stackId, containers: await listStorage(playerId) });
      },
      [authenticated],
    );
  }

  router.add(
    "GET",
    "/api/account/csrf",
    async ({ response, principal, accountSession }) => {
      if (!principal || !accountSession) {
        throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
      }
      reply(response, "/api/account/csrf", {
        csrfToken: await service.issueCsrfToken(accountSession.token, principal.subject),
      });
    },
    [authenticated],
  );

  router.add(
    "GET",
    "/api/account/me",
    async ({ response, principal }) => {
      reply(response, "/api/account/me", { account: await service.getProfile(principal!.subject) });
    },
    [authenticated, requirePermission("profile:read")],
  );

  router.add(
    "PATCH",
    "/api/account/profile",
    async (context) => {
      const input = await readBody(
        context,
        objectSchema((value) => ({
          playerName: stringField(value.playerName, "playerName", 64),
        })),
      );
      send(context.response, 200, {
        account: await service.updatePlayerName(context.principal!.subject, input.playerName),
      });
    },
    [authenticated, requirePermission("profile:write")],
  );

  router.add(
    "GET",
    "/api/account/sessions",
    async ({ response, principal }) => {
      reply(response, "/api/account/sessions", {
        sessions: await service.listSessions(principal!.subject),
      });
    },
    [authenticated, requirePermission("session:read")],
  );

  router.add(
    "DELETE",
    "/api/account/sessions/revoke",
    async (context) => {
      const input = await readBody(
        context,
        objectSchema((value) => ({
          sessionId: stringField(value.sessionId, "sessionId", 64),
        })),
      );
      await service.revokeSession(context.principal!.subject, input.sessionId);
      if (context.accountSession?.sessionId === input.sessionId)
        clearSessionCookie(context.response, cookieName, options.secureCookies);
      send(context.response, 200, { status: "session_revoked" });
    },
    [authenticated, requirePermission("session:revoke")],
  );

  router.add(
    "POST",
    "/api/account/2fa/setup",
    async ({ response, principal }) => {
      send(response, 200, await service.setupTotp(principal!.subject));
    },
    [authenticated, requirePermission("profile:write")],
  );

  router.add(
    "POST",
    "/api/account/2fa/enable",
    async (context) => {
      const input = await readBody(
        context,
        objectSchema((value) => ({
          code: stringField(value.code, "code", 32),
        })),
      );
      const recoveryCodes = await service.enableTotp(context.principal!.subject, input.code);
      send(context.response, 200, { status: "enabled", recoveryCodes });
    },
    [authenticated, credentialRateLimit, requirePermission("profile:write")],
  );

  router.add(
    "POST",
    "/api/account/2fa/disable",
    async (context) => {
      const input = await readBody(
        context,
        objectSchema((value) => ({
          password: stringField(value.password, "password", 128),
          code: stringField(value.code, "code", 32),
        })),
      );
      await service.disableTotp(context.principal!.subject, input.password, input.code);
      send(context.response, 200, { status: "disabled" });
    },
    [authenticated, credentialRateLimit, requirePermission("profile:write")],
  );

  const { deletion } = options;
  if (deletion) {
    router.add(
      "GET",
      "/api/account/deletion",
      async ({ response, principal }) => {
        reply(response, "/api/account/deletion", await deletion.status(principal!.subject));
      },
      [authenticated, requirePermission("profile:read")],
    );
    router.add(
      "POST",
      "/api/account/deletion",
      async (context) => {
        const input = await readBody(
          context,
          objectSchema((value) => ({
            playerName: stringField(value.playerName, "playerName", 64),
            password: stringField(value.password, "password", 128),
            ...(value.code === undefined ? {} : { code: stringField(value.code, "code", 32) }),
          })),
        );
        const accountId = context.principal!.subject;
        send(context.response, 200, await deletion.request({ accountId, ...input }));
      },
      [authenticated, credentialRateLimit, requirePermission("profile:write")],
    );
    router.add(
      "DELETE",
      "/api/account/deletion",
      async ({ response, principal }) => {
        await deletion.cancel(principal!.subject);
        send(response, 200, await deletion.status(principal!.subject));
      },
      [authenticated, requirePermission("profile:write")],
    );
  }

  router.add(
    "PATCH",
    "/api/admin/accounts/status",
    async (context) => {
      const input = await readBody(
        context,
        objectSchema((value) => {
          const status = stringField(value.status, "status", 16);
          if (!["active", "suspended", "disabled"].includes(status))
            throw new AppError("Invalid status", 400, "INVALID_ACCOUNT_STATUS");
          return {
            accountId: uuidField(value.accountId, "accountId"),
            status: status as "active" | "suspended" | "disabled",
            reason: stringField(value.reason, "reason", 300),
          };
        }),
      );
      const { accountId, status, reason } = input;
      await service.setAccountStatus(context.principal!.subject, accountId, status, reason);
      send(context.response, 200, { status: input.status });
    },
    [authenticated, requirePermission("account:suspend")],
  );
  const { admin, balance, feedback } = options;
  if (admin && balance && feedback) {
    registerAdminRoutes(router, service, admin, options.settings, balance, feedback, {
      authenticated,
      requirePermission,
    });
  }
}

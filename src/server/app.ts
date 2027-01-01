import { createHash } from "node:crypto";
import { salvageConfig } from "./salvage/rules.js";
import type { SalvageService } from "./salvage/service.js";
import type { RegionService } from "./economy/regions.js";
import { economyConfig } from "./economy/simulation.js";
import type { IncidentService } from "./factions/incidents.js";
import { politicsConfig } from "./factions/politics.js";
import type postgres from "postgres";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { systemClock } from "./clock.js";
import type { ServerConfig } from "./config.js";
import { errorResponse } from "./errors.js";
import { cookieValue, sessionCookieName } from "./http.js";
import { JobRunner, Scheduler } from "./jobs.js";
import { ModuleRegistry } from "./modules.js";
import { HttpRouter } from "./router.js";
import { anonymousPath, log } from "./logger.js";
import {
  clientAddress,
  clientSecurityHeaders,
  rateLimit,
  trustForwardedAddress,
  type HttpContext,
} from "./security.js";
import type { AccountService } from "./accounts/service.js";
import { deletionConfig, type AccountDeletionService } from "./accounts/deletion.js";
import { retentionConfig, type RetentionService } from "./accounts/retention.js";
import type { LiveHub } from "./live/hub.js";
import type { NamingService } from "./world/naming.js";
import { createPersistenceModule } from "./persistence/module.js";
import { researchConfig } from "./research/network.js";
import type { ResearchService } from "./research/service.js";
import { craftingConfig } from "./crafting/recipes.js";
import type { CraftingService } from "./crafting/service.js";
import { miningConfig } from "./resources/deposits.js";
import type { MiningService } from "./resources/mining.js";
import { travelConfig, type TravelService } from "./navigation/travel.js";
import { baseConfig } from "./bases/rules.js";
import { defenseConfig } from "./bases/defense.js";
import type { RaidService } from "./bases/raids.js";
import type { CrewDefenseService } from "./crews/defense.js";
import type { BaseService } from "./bases/service.js";
import { upkeepConfig } from "./ships/costs.js";
import { lossConfig } from "./ships/lossRules.js";
import type { LostShipService } from "./ships/losses.js";
import { operationConfig } from "./crews/operationRules.js";
import type { CrewOperationService } from "./crews/operations.js";
import type { CrewRouteService } from "./crews/routes.js";
import { orderConfig, type OrderService } from "./ships/orders.js";
import { supplyConfig, type SupplyService } from "./ships/supplies.js";
import type { UpkeepService } from "./ships/upkeep.js";
import { crewShipConfig, type CrewShipService } from "./crews/ships.js";
import type { CrewDevelopmentService } from "./crews/development.js";
import { developmentConfig } from "./crews/technology.js";
import { planningConfig, type CrewPlanningService } from "./crews/planning.js";
import { crewConfig, type CrewService } from "./crews/service.js";
import { alertConfig, type AlertService } from "./alerts/service.js";
import { achievementConfig, type AchievementService } from "./social/achievements.js";
import { socialConfig, type SocialService } from "./social/service.js";
import { ServerMonitor } from "./monitor.js";
import { createSettingsModule } from "./settings/module.js";
import { createAccountModule } from "./accounts/module.js";

export interface Application {
  server: Server;
  modules: ModuleRegistry;
  jobs: JobRunner;
  scheduler: Scheduler;
  router: HttpRouter;
  listen(): Promise<void>;
  close(): Promise<void>;
}

function send(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
    "referrer-policy": "no-referrer",
  });
  response.end(JSON.stringify(body));
}

async function databaseAnswers(modules: ModuleRegistry): Promise<boolean> {
  let timer: NodeJS.Timeout | undefined;
  try {
    const client = modules.resolve<postgres.Sql>("persistence.client");
    // Without the database a query waits for a new connection instead of failing.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("Database timeout")), 2_000);
    });
    await Promise.race([client`SELECT 1`, timeout]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/** Identifies the installed client. Its start page names the current files, so it changes with them. */
function installedClientVersion(): string | undefined {
  try {
    const index = readFileSync(resolve(process.cwd(), "dist/client/index.html"));
    return createHash("sha256").update(index).digest("hex").slice(0, 16);
  } catch {
    // Without a build there is nothing to compare, for example during development.
    return undefined;
  }
}

export function createApplication(config: ServerConfig): Application {
  const clientVersion = installedClientVersion();
  const modules = new ModuleRegistry();
  const monitor = new ServerMonitor();
  const jobs = new JobRunner({
    concurrency: config.jobConcurrency,
    retries: 2,
    retryDelayMs: 250,
  });
  const scheduler = new Scheduler(monitor);
  const router = new HttpRouter();
  // Behind a proxy or in one household many players share an address. So each session has its own
  // limit, and the wide one of the address also stops invented sessions.
  const addressRateLimit = rateLimit({ capacity: 2_400, refillPerSecond: 80 });
  const sessionRateLimit = rateLimit({
    capacity: 240,
    refillPerSecond: 4,
    key: (request) =>
      cookieValue(request, sessionCookieName(true)) ??
      cookieValue(request, sessionCookieName(false)) ??
      clientAddress(request),
  });
  let ready = false;
  let live: LiveHub | undefined;

  const handleRequest = async (
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> => {
    if (config.trustProxy) trustForwardedAddress(request);
    if (clientVersion) response.setHeader("x-client-version", clientVersion);
    try {
      if (request.method === "GET" && request.url === "/health") {
        send(response, 200, { status: "ok" });
        return;
      }
      if (request.method === "GET" && request.url === "/time") {
        const now = systemClock.now();
        send(response, 200, {
          iso: now.toISOString(),
          unixMs: now.getTime(),
        });
        return;
      }
      if (request.method === "GET" && request.url === "/ready") {
        const usable = ready && (!config.databaseUrl || (await databaseAnswers(modules)));
        send(response, usable ? 200 : 503, {
          status: usable ? "ready" : "not_ready",
        });
        return;
      }

      if (request.method === "GET" || request.method === "HEAD") {
        const pathname = new URL(request.url ?? "/", "http://localhost").pathname;
        const relative =
          pathname === "/" ? "index.html" : decodeURIComponent(pathname).replace(/^\/+/, "");
        const root = resolve(process.cwd(), "dist/client");
        const file = resolve(root, relative);
        if ((file === root || file.startsWith(root + sep)) && !relative.split("/").includes("..")) {
          try {
            const content = await readFile(file);
            const types: Record<string, string> = {
              ".html": "text/html; charset=utf-8",
              ".js": "text/javascript; charset=utf-8",
              ".css": "text/css; charset=utf-8",
              ".svg": "image/svg+xml",
              ".png": "image/png",
              ".jpg": "image/jpeg",
              ".webp": "image/webp",
              ".ico": "image/x-icon",
              ".woff2": "font/woff2",
              ".webmanifest": "application/manifest+json; charset=utf-8",
            };
            response.writeHead(200, {
              ...clientSecurityHeaders,
              "content-type": types[extname(file)] ?? "application/octet-stream",
              // Only files with a fingerprint in their name never change.
              "cache-control": relative.startsWith("assets/")
                ? "public, max-age=31536000, immutable"
                : "no-cache",
            });
            response.end(request.method === "HEAD" ? undefined : content);
            return;
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
            if (
              !pathname.startsWith("/api/") &&
              !pathname.startsWith("/setup") &&
              !extname(pathname)
            ) {
              try {
                const index = await readFile(resolve(root, "index.html"));
                response.writeHead(200, {
                  ...clientSecurityHeaders,
                  "content-type": "text/html; charset=utf-8",
                  "cache-control": "no-cache",
                });
                response.end(request.method === "HEAD" ? undefined : index);
                return;
              } catch (indexError) {
                if ((indexError as NodeJS.ErrnoException).code !== "ENOENT") throw indexError;
              }
            }
          }
        }
      }

      const context: HttpContext = { request, response };
      await addressRateLimit(context, () =>
        sessionRateLimit(context, () => router.handle(context)),
      );
    } catch (error) {
      if (response.headersSent) {
        response.destroy(error instanceof Error ? error : undefined);
        return;
      }
      const result = errorResponse(error);
      if (result.statusCode === 500) {
        monitor.failed("request", error, {
          method: request.method,
          path: anonymousPath(request.url),
        });
      }
      send(response, result.statusCode, result.body);
    }
  };

  const server = createServer((request, response) => {
    monitor.requestStarted(response);
    void handleRequest(request, response);
  });
  server.on("upgrade", (request, socket, head) => {
    if (live) void live.upgrade(request, socket, head);
    else socket.destroy();
  });

  return {
    server,
    modules,
    jobs,
    scheduler,
    router,
    async listen() {
      if (config.databaseUrl) {
        await modules.register(
          createPersistenceModule(
            config.databaseUrl,
            config.galaxySeed ?? "spacetravel-development-seed-v1",
          ),
        );
        await modules.register(createSettingsModule(() => scheduler.refresh()));
        await modules.register(createAccountModule(config, router, monitor));
        await modules.resolve<NamingService>("world.naming").load();
        live = modules.resolve<LiveHub>("live.hub");
        await live.start();
        const rotated = await modules
          .resolve<AccountService>("accounts.service")
          .rotateTotpSecrets();
        if (config.previousTotpEncryptionKey) {
          log("info", "Second factors use the current key", { rotated });
        }
        const deletion = modules.resolve<AccountDeletionService>("accounts.deletion");
        scheduler.schedule(
          () => deletionConfig.sweepMs,
          { name: "account-deletion", run: () => deletion.settle() },
          jobs,
        );
        const retention = modules.resolve<RetentionService>("accounts.retention");
        scheduler.schedule(
          () => retentionConfig.sweepMs,
          { name: "data-retention", run: () => retention.sweep() },
          jobs,
        );
        const mining = modules.resolve<MiningService>("resources.mining");
        scheduler.schedule(
          () => miningConfig.sweepMs,
          { name: "resource-mining", run: () => mining.settle() },
          jobs,
        );
        const crafting = modules.resolve<CraftingService>("crafting.service");
        scheduler.schedule(
          () => craftingConfig.sweepMs,
          { name: "crafting", run: () => crafting.settle() },
          jobs,
        );
        const research = modules.resolve<ResearchService>("research.service");
        scheduler.schedule(
          () => researchConfig.sweepMs,
          { name: "research", run: () => research.settle() },
          jobs,
        );
        const bases = modules.resolve<BaseService>("bases.service");
        scheduler.schedule(
          () => baseConfig.sweepMs,
          { name: "bases", run: () => bases.settle() },
          jobs,
        );
        const regions = modules.resolve<RegionService>("economy.regions");
        // Also makes up for the hours before the start.
        scheduler.schedule(
          () => economyConfig.sweepMs,
          { name: "regional-economy", run: () => regions.settle() },
          jobs,
        );
        const incidents = modules.resolve<IncidentService>("factions.incidents");
        scheduler.schedule(
          () => politicsConfig.sweepMs,
          { name: "faction-politics", run: () => incidents.settle() },
          jobs,
        );
        const social = modules.resolve<SocialService>("social.service");
        scheduler.schedule(
          () => socialConfig.sweepMs,
          { name: "chat-expiry", run: () => social.sweep() },
          jobs,
        );
        const achievements = modules.resolve<AchievementService>("social.achievements");
        scheduler.schedule(
          () => achievementConfig.sweepMs,
          { name: "achievements", run: () => achievements.sweep() },
          jobs,
        );
        const alerts = modules.resolve<AlertService>("alerts.service");
        scheduler.schedule(
          () => alertConfig.sweepMs,
          { name: "alerts", run: () => alerts.sweep() },
          jobs,
        );
        const crews = modules.resolve<CrewService>("crews.service");
        scheduler.schedule(
          () => crewConfig.sweepMs,
          { name: "crew-log-expiry", run: () => crews.sweep() },
          jobs,
        );
        const crewShips = modules.resolve<CrewShipService>("crews.ships");
        scheduler.schedule(
          () => crewShipConfig.sweepMs,
          { name: "crew-ships", run: () => crewShips.settle() },
          jobs,
        );
        const upkeep = modules.resolve<UpkeepService>("ships.upkeep");
        scheduler.schedule(
          () => upkeepConfig.sweepMs,
          { name: "ship-costs", run: () => upkeep.settle() },
          jobs,
        );
        const supplies = modules.resolve<SupplyService>("ships.supplies");
        scheduler.schedule(
          () => supplyConfig.sweepMs,
          { name: "fleet-supplies", run: () => supplies.settle() },
          jobs,
        );
        const orders = modules.resolve<OrderService>("ships.orders");
        scheduler.schedule(
          () => orderConfig.sweepMs,
          { name: "ship-orders", run: () => orders.settle() },
          jobs,
        );
        const crewRoutes = modules.resolve<CrewRouteService>("crews.routes");
        scheduler.schedule(
          () => orderConfig.sweepMs,
          { name: "crew-routes", run: () => crewRoutes.settle() },
          jobs,
        );
        const operations = modules.resolve<CrewOperationService>("crews.operations");
        scheduler.schedule(
          () => operationConfig.sweepMs,
          { name: "crew-operations", run: () => operations.settle() },
          jobs,
        );
        const raids = modules.resolve<RaidService>("bases.raids");
        scheduler.schedule(
          () => defenseConfig.sweepMs,
          { name: "base-raids", run: () => raids.settle() },
          jobs,
        );
        const defense = modules.resolve<CrewDefenseService>("crews.defense");
        scheduler.schedule(
          () => defenseConfig.sweepMs,
          { name: "crew-defense", run: () => defense.settle() },
          jobs,
        );
        const lostShips = modules.resolve<LostShipService>("ships.lost");
        scheduler.schedule(
          () => lossConfig.sweepMs,
          { name: "lost-ships", run: () => lostShips.settle() },
          jobs,
        );
        const salvage = modules.resolve<SalvageService>("ships.salvage");
        scheduler.schedule(
          () => salvageConfig.sweepMs,
          { name: "lost-cargo", run: () => salvage.settle() },
          jobs,
        );
        const development = modules.resolve<CrewDevelopmentService>("crews.development");
        scheduler.schedule(
          () => developmentConfig.sweepMs,
          { name: "crew-development", run: () => development.settle() },
          jobs,
        );
        const planning = modules.resolve<CrewPlanningService>("crews.planning");
        scheduler.schedule(
          () => planningConfig.sweepMs,
          { name: "crew-planning", run: () => planning.settle() },
          jobs,
        );
        scheduler.schedule(
          () => crewConfig.sweepMs,
          { name: "crew-planning-expiry", run: () => planning.sweep() },
          jobs,
        );
        const travel = modules.resolve<TravelService>("navigation.travel");
        scheduler.schedule(
          () => travelConfig.arrivalSweepMs,
          {
            name: "ship-arrivals",
            run: async () => {
              await travel.settleArrivals();
            },
          },
          jobs,
        );
      }
      await modules.start();
      try {
        await new Promise<void>((resolve, reject) => {
          server.once("error", reject);
          server.listen(config.port, config.host, () => {
            server.off("error", reject);
            ready = true;
            resolve();
          });
        });
      } catch (error) {
        await modules.close();
        throw error;
      }
    },
    async close() {
      ready = false;
      scheduler.close();
      live?.close();
      await new Promise<void>((resolve, reject) => {
        if (!server.listening) {
          resolve();
          return;
        }
        server.close((error) => (error ? reject(error) : resolve()));
      });
      await jobs.close(config.shutdownTimeoutMs);
      await modules.close();
    },
  };
}

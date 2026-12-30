import type { Sql } from "postgres";
import { AuditLogger } from "../audit.js";
import { systemClock } from "../clock.js";
import type { ModuleContext, ServerModule } from "../modules.js";
import type { ServerConfig } from "../config.js";
import type { HttpRouter } from "../router.js";
import { PostgresAuditSink } from "../persistence/audit.js";
import { AccountService } from "./service.js";
import { WebhookAccountMailer } from "./mailer.js";
import { registerAccountRoutes } from "./routes.js";
import type { GalaxyWorldService } from "../world/service.js";
import type { PlayerStateRepository } from "../persistence/repositories.js";
import { PersonalShipService } from "../ships/service.js";
import { TravelService } from "../navigation/travel.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import type { StationService } from "../stations/service.js";

export function createAccountModule(config: ServerConfig, router: HttpRouter): ServerModule {
  return {
    name: "accounts-and-sessions",
    register(context: ModuleContext) {
      const sql = context.resolve<Sql>("persistence.client");
      const audit = new AuditLogger(new PostgresAuditSink(sql), systemClock);
      const mailer =
        config.mailWebhookUrl && config.mailWebhookToken
          ? new WebhookAccountMailer(config.mailWebhookUrl, config.mailWebhookToken)
          : undefined;
      const service = new AccountService(
        sql,
        audit,
        mailer,
        config.publicAppUrl,
        config.totpEncryptionKey,
      );
      context.provide("accounts.service", service);
      const galaxy = context.resolve<GalaxyWorldService>("world.galaxy");
      const playerStates = context.resolve<PlayerStateRepository>("persistence.playerStates");
      const ships = new PersonalShipService(playerStates);
      const stations = context.resolve<StationService>("stations.service");
      context.provide("ships.personal", ships);
      const travel = new TravelService(sql, galaxy, ships);
      context.provide("navigation.travel", travel);
      registerAccountRoutes(router, service, {
        secureCookies: config.secureCookies ?? config.nodeEnv === "production",
        galaxy,
        ships,
        stations,
        travel,
        inventory: context.resolve<InventoryService>("inventory.service"),
        storage: context.resolve<PlayerStorageService>("inventory.storage"),
        ...(config.updateAgentUrl ? { updateAgentUrl: config.updateAgentUrl } : {}),
        ...(config.updateAgentToken ? { updateAgentToken: config.updateAgentToken } : {}),
      });
    },
    close() {
      // The PostgreSQL module owns and closes the shared connection.
    },
  };
}

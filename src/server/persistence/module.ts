import type { ModuleContext, ServerModule } from "../modules.js";
import { createPersistenceConnection } from "./client.js";
import { InventoryService } from "../inventory/service.js";
import { PlayerStorageService } from "../inventory/storage.js";
import { ResourceCatalogService } from "../resources/catalog.js";
import { StationService } from "../stations/service.js";
import { MoneyService } from "../economy/service.js";
import { MarketService } from "../market/service.js";
import { GalaxyWorldService } from "../world/service.js";
import { PostgresAuditSink } from "./audit.js";
import { PostgresIdempotencyStore } from "./idempotency.js";
import {
  OwnershipRepository,
  PlayerStateRepository,
  WorldEventRepository,
  WorldSectorRepository,
} from "./repositories.js";

export function createPersistenceModule(
  connectionString: string,
  galaxySeed: string,
): ServerModule {
  let close: (() => Promise<void>) | undefined;
  return {
    name: "postgres-persistence",
    async register(context: ModuleContext) {
      const connection = createPersistenceConnection(connectionString);
      try {
        await connection.client`SELECT 1`;
      } catch (error) {
        await connection.close();
        throw new Error("PostgreSQL connection check failed", { cause: error });
      }
      close = connection.close;
      context.provide("persistence.connection", connection);
      context.provide("persistence.db", connection.db);
      context.provide("persistence.client", connection.client);
      context.provide("persistence.playerStates", new PlayerStateRepository(connection));
      const inventory = new InventoryService(connection.client);
      context.provide("inventory.service", inventory);
      context.provide("inventory.storage", new PlayerStorageService(connection.client, inventory));
      context.provide("resources.catalog", new ResourceCatalogService(connection.client));
      context.provide("stations.service", new StationService(connection.client));
      context.provide("money.service", new MoneyService(connection.client));
      context.provide("market.service", new MarketService(connection.client));
      context.provide("persistence.worldSectors", new WorldSectorRepository(connection));
      context.provide("persistence.worldEvents", new WorldEventRepository(connection));
      context.provide("persistence.ownership", new OwnershipRepository(connection));
      context.provide(
        "persistence.idempotencyStore",
        new PostgresIdempotencyStore<unknown>(connection.client),
      );
      context.provide("persistence.auditSink", new PostgresAuditSink(connection.client));
      context.provide("world.galaxy", new GalaxyWorldService(connection.client, galaxySeed));
    },
    async close() {
      await close?.();
      close = undefined;
    },
  };
}

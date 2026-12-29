import type { ModuleContext, ServerModule } from "../modules.js";
import { createPersistenceConnection } from "./client.js";

export function createPersistenceModule(connectionString: string): ServerModule {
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
    },
    async close() {
      await close?.();
      close = undefined;
    },
  };
}

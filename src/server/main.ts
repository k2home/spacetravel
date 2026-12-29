import { createApplication } from "./app.js";
import { loadConfig } from "./config.js";
import { log } from "./logger.js";

async function main(): Promise<void> {
  const config = loadConfig();
  const app = createApplication(config);
  await app.listen();
  log("info", "Server listening", {
    host: config.host,
    port: config.port,
    environment: config.nodeEnv,
  });

  let stopping = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (stopping) return;
    stopping = true;
    log("info", "Graceful shutdown started", { signal });

    const timeout = setTimeout(() => {
      log("error", "Shutdown timed out");
      process.exit(1);
    }, config.shutdownTimeoutMs);
    timeout.unref();

    try {
      await app.close();
      clearTimeout(timeout);
      log("info", "Graceful shutdown completed");
    } catch (error) {
      log("error", "Shutdown failed", { error: String(error) });
      process.exitCode = 1;
    } finally {
      clearTimeout(timeout);
    }
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}

main().catch((error: unknown) => {
  log("error", "Server startup failed", { error: String(error) });
  process.exitCode = 1;
});

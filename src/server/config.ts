export interface ServerConfig {
  host: string;
  port: number;
  nodeEnv: "development" | "test" | "production";
  shutdownTimeoutMs: number;
  jobConcurrency: number;
}

function positiveInteger(
  value: string | undefined,
  fallback: number,
  name: string,
): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error("Invalid " + name + ": expected a positive integer");
  }
  return parsed;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
): ServerConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  if (!["development", "test", "production"].includes(nodeEnv)) {
    throw new Error("Invalid NODE_ENV");
  }

  const host = env.HOST ?? "127.0.0.1";
  if (!host.trim()) throw new Error("HOST must not be empty");

  const port = positiveInteger(env.PORT, 3000, "PORT");
  if (port > 65_535) throw new Error("Invalid PORT: expected 1 through 65535");

  return {
    host,
    port,
    nodeEnv: nodeEnv as ServerConfig["nodeEnv"],
    shutdownTimeoutMs: positiveInteger(
      env.SHUTDOWN_TIMEOUT_MS,
      10_000,
      "SHUTDOWN_TIMEOUT_MS",
    ),
    jobConcurrency: positiveInteger(
      env.JOB_CONCURRENCY,
      2,
      "JOB_CONCURRENCY",
    ),
  };
}

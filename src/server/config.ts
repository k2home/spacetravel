export interface ServerConfig {
  host: string;
  port: number;
  nodeEnv: "development" | "test" | "production";
  shutdownTimeoutMs: number;
  jobConcurrency: number;
  databaseUrl?: string;
  mailWebhookUrl?: string;
  mailWebhookToken?: string;
  publicAppUrl?: string;
  totpEncryptionKey?: string;
  /** Set only while the key is being changed. */
  previousTotpEncryptionKey?: string;
  galaxySeed?: string;
  /** Replaces the source of chance for pirate attacks, so that tests are repeatable. */
  random?: () => number;
  updateAgentUrl?: string;
  updateAgentToken?: string;
  secureCookies?: boolean;
  /** The only way to the server is a proxy that sets X-Forwarded-For itself. */
  trustProxy?: boolean;
}

function positiveInteger(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error("Invalid " + name + ": expected a positive integer");
  }
  return parsed;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): ServerConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const secureCookies =
    env.SECURE_COOKIES === undefined ? nodeEnv === "production" : env.SECURE_COOKIES === "true";
  if (env.SECURE_COOKIES !== undefined && !["true", "false"].includes(env.SECURE_COOKIES)) {
    throw new Error("SECURE_COOKIES must be true or false");
  }
  if (env.TRUST_PROXY && !["true", "false"].includes(env.TRUST_PROXY)) {
    throw new Error("TRUST_PROXY must be true or false");
  }
  if (!["development", "test", "production"].includes(nodeEnv)) throw new Error("Invalid NODE_ENV");

  const host = env.HOST ?? "127.0.0.1";
  if (!host.trim()) throw new Error("HOST must not be empty");

  const databaseUrl = env.DATABASE_URL;
  if (nodeEnv === "production" && !databaseUrl)
    throw new Error("DATABASE_URL is required in production");
  if (databaseUrl) {
    let parsed: URL;
    try {
      parsed = new URL(databaseUrl);
    } catch {
      throw new Error("Invalid DATABASE_URL");
    }
    if (
      !["postgres:", "postgresql:"].includes(parsed.protocol) ||
      !parsed.hostname ||
      parsed.pathname.length < 2
    ) {
      throw new Error("DATABASE_URL must point to a PostgreSQL database");
    }
  }

  const mailWebhookUrl = env.MAIL_WEBHOOK_URL;
  const mailWebhookToken = env.MAIL_WEBHOOK_TOKEN;
  const publicAppUrl = env.PUBLIC_APP_URL;
  const totpEncryptionKey = env.TOTP_ENCRYPTION_KEY;
  const previousTotpEncryptionKey = env.TOTP_ENCRYPTION_KEY_PREVIOUS;
  const updateAgentUrl = env.UPDATE_AGENT_URL;
  const updateAgentToken = env.UPDATE_AGENT_TOKEN;
  if (updateAgentUrl) {
    const parsedAgentUrl = new URL(updateAgentUrl);
    if (
      parsedAgentUrl.protocol !== "http:" ||
      !["localhost", "127.0.0.1", "host.docker.internal"].includes(parsedAgentUrl.hostname)
    ) {
      throw new Error("UPDATE_AGENT_URL must use the local Docker host gateway");
    }
  }
  if (updateAgentToken && updateAgentToken.length < 48) {
    throw new Error("UPDATE_AGENT_TOKEN must contain at least 48 characters");
  }
  const galaxySeed =
    env.GALAXY_SEED ?? (nodeEnv === "production" ? undefined : "spacetravel-development-seed-v1");
  if (nodeEnv === "production" && !galaxySeed)
    throw new Error("GALAXY_SEED is required in production");
  if (galaxySeed && (galaxySeed.length < 16 || galaxySeed.length > 256))
    throw new Error("GALAXY_SEED must contain 16 to 256 characters");
  if (
    nodeEnv === "production" &&
    databaseUrl &&
    (!mailWebhookUrl || !mailWebhookToken || !publicAppUrl || !totpEncryptionKey)
  ) {
    throw new Error(
      "MAIL_WEBHOOK_URL, MAIL_WEBHOOK_TOKEN, PUBLIC_APP_URL and TOTP_ENCRYPTION_KEY are required in production",
    );
  }
  if (mailWebhookUrl) {
    const mailUrl = new URL(mailWebhookUrl);
    if (mailUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(mailUrl.hostname))
      throw new Error("MAIL_WEBHOOK_URL must use HTTPS");
  }
  if (mailWebhookToken && mailWebhookToken.length < 24)
    throw new Error("MAIL_WEBHOOK_TOKEN must contain at least 24 characters");
  if (publicAppUrl) {
    const appUrl = new URL(publicAppUrl);
    if (appUrl.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(appUrl.hostname))
      throw new Error("PUBLIC_APP_URL must use HTTPS");
  }
  if (totpEncryptionKey && Buffer.byteLength(totpEncryptionKey) < 32)
    throw new Error("TOTP_ENCRYPTION_KEY must contain at least 32 bytes");
  if (previousTotpEncryptionKey && Buffer.byteLength(previousTotpEncryptionKey) < 32)
    throw new Error("TOTP_ENCRYPTION_KEY_PREVIOUS must contain at least 32 bytes");

  const port = positiveInteger(env.PORT, 3000, "PORT");
  if (port > 65_535) throw new Error("Invalid PORT: expected 1 through 65535");

  return {
    host,
    port,
    nodeEnv: nodeEnv as ServerConfig["nodeEnv"],
    secureCookies,
    trustProxy: env.TRUST_PROXY === "true",
    shutdownTimeoutMs: positiveInteger(env.SHUTDOWN_TIMEOUT_MS, 10_000, "SHUTDOWN_TIMEOUT_MS"),
    jobConcurrency: positiveInteger(env.JOB_CONCURRENCY, 2, "JOB_CONCURRENCY"),
    ...(databaseUrl ? { databaseUrl } : {}),
    ...(mailWebhookUrl ? { mailWebhookUrl } : {}),
    ...(mailWebhookToken ? { mailWebhookToken } : {}),
    ...(publicAppUrl ? { publicAppUrl } : {}),
    ...(totpEncryptionKey ? { totpEncryptionKey } : {}),
    ...(previousTotpEncryptionKey ? { previousTotpEncryptionKey } : {}),
    ...(galaxySeed ? { galaxySeed } : {}),
    ...(updateAgentUrl ? { updateAgentUrl } : {}),
    ...(updateAgentToken ? { updateAgentToken } : {}),
  };
}

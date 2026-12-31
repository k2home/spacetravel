import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import postgres from "postgres";
import { runMigrations } from "../src/server/persistence/migrate.js";

/** Everything the tests use on their own, so that they never touch another database or server. */
export const addresses = {
  app: "http://127.0.0.1:3190",
  mail: "http://127.0.0.1:3191",
  load: "http://127.0.0.1:3192",
};
export const databases = { browser: "spacetravel_e2e", load: "spacetravel_load" } as const;
type DatabaseName = (typeof databases)[keyof typeof databases];

export function databaseUrl(name: DatabaseName): string {
  const base = process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL is required");
  const url = new URL(base);
  url.pathname = "/" + name;
  return url.href;
}

/** Replaces the test database of that name. Every other database stays untouched. */
export async function freshDatabase(name: DatabaseName): Promise<void> {
  const admin = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  await admin.unsafe(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  await admin.end();
  await runMigrations(databaseUrl(name));
}

/** Runs the build as in production. The fixed seed gives the same galaxy in every run. */
export function startServer(name: DatabaseName, address: string): ChildProcess {
  if (!existsSync("dist/server/main.js")) throw new Error("Run npm run build first");
  return spawn(process.execPath, ["dist/server/main.js"], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_ENV: "production",
      SECURE_COOKIES: "false",
      HOST: "127.0.0.1",
      PORT: new URL(address).port,
      DATABASE_URL: databaseUrl(name),
      GALAXY_SEED: "spacetravel-e2e-seed-2026-v1",
      PUBLIC_APP_URL: address,
      MAIL_WEBHOOK_URL: addresses.mail + "/send",
      MAIL_WEBHOOK_TOKEN: "e2e-mail-token-without-any-value",
      TOTP_ENCRYPTION_KEY: "e2e-totp-key-without-any-value-0000",
    },
  });
}

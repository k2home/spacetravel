import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import type { Sql } from "postgres";

/**
 * Wakes the browsers of players through the push service of their browser (RFC 8030 and 8292). The
 * messages are empty: the browser asks this server what has happened, so no other service learns
 * anything about the game.
 */

/** Servers only speak to these services, so nobody can make them call other addresses. */
const services = [
  "fcm.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export function isPushEndpoint(endpoint: string): boolean {
  if (endpoint.length > 1_024 || !URL.canParse(endpoint)) return false;
  const { protocol, hostname, port, username, password } = new URL(endpoint);
  return (
    protocol === "https:" &&
    !port &&
    !username &&
    !password &&
    services.some((service) => hostname === service || hostname.endsWith("." + service))
  );
}

const tokenSeconds = 12 * 3_600;
/** An event that is older than a day is no news. */
const lifetimeSeconds = 24 * 3_600;

export class PushSender {
  private key: Promise<string> | null = null;

  constructor(
    private readonly sql: Sql,
    /** The push services can reach the operator here. */
    private readonly contact: string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** What a browser needs to subscribe. */
  async publicKey(): Promise<string> {
    const { x, y } = createPublicKey(await this.privateKey()).export({ format: "jwk" });
    return Buffer.concat([
      Buffer.from([4]),
      Buffer.from(x!, "base64url"),
      Buffer.from(y!, "base64url"),
    ]).toString("base64url");
  }

  /** "gone" means that the browser does not want messages any longer. */
  async wake(endpoint: string): Promise<"sent" | "gone" | "failed"> {
    if (!isPushEndpoint(endpoint)) return "gone";
    const claims = {
      aud: new URL(endpoint).origin,
      exp: Math.floor(this.now().getTime() / 1_000) + tokenSeconds,
      sub: this.contact,
    };
    const content = [{ typ: "JWT", alg: "ES256" }, claims]
      .map((part) => Buffer.from(JSON.stringify(part)).toString("base64url"))
      .join(".");
    const signature = sign("sha256", Buffer.from(content), {
      key: createPrivateKey(await this.privateKey()),
      dsaEncoding: "ieee-p1363",
    }).toString("base64url");
    try {
      const response = await this.fetcher(endpoint, {
        method: "POST",
        headers: {
          authorization: `vapid t=${content}.${signature}, k=${await this.publicKey()}`,
          ttl: String(lifetimeSeconds),
          // A newer message replaces one that still waits.
          topic: "spacetravel",
          urgency: "normal",
        },
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      await response.body?.cancel();
      if (response.ok) return "sent";
      return response.status === 404 || response.status === 410 ? "gone" : "failed";
    } catch {
      return "failed";
    }
  }

  /** Made once. With another key all browsers would have to subscribe again. */
  private privateKey(): Promise<string> {
    this.key ??= this.loadKey().catch((error: unknown) => {
      this.key = null;
      throw error;
    });
    return this.key;
  }

  private async loadKey(): Promise<string> {
    const read = () =>
      this.sql<Array<{ private_key: string }>>`SELECT private_key FROM push_keys WHERE id = 1`;
    const [known] = await read();
    if (known) return known.private_key;
    const { privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
    await this.sql`INSERT INTO push_keys (id, private_key)
      VALUES (1, ${privateKey.export({ type: "pkcs8", format: "pem" }).toString()})
      ON CONFLICT (id) DO NOTHING`;
    return (await read())[0]!.private_key;
  }
}

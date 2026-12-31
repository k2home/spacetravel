import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { Sql } from "postgres";
import { WebSocketServer, type WebSocket } from "ws";
import { AppError, errorResponse } from "../errors.js";
import { log } from "../logger.js";

export const livePath = "/api/live";

/** Technical limits, not game balance. */
export const liveConfig = {
  /** Interval of the heartbeat and of the check whether sessions are still valid. */
  beatMs: 30_000,
  maxPerAccount: 10,
  maxPayloadBytes: 1_024,
  /** A client that does not read its messages is dropped instead of filling the memory. */
  maxBufferedBytes: 64 * 1_024,
} as const;

export const liveClose = { protocol: 1008, restart: 1001, sessionEnded: 4401 } as const;

const topics = ["events", "chat", "social", "crew"] as const;
type LiveTopic = (typeof topics)[number];
interface LiveHint {
  readonly topic: LiveTopic;
  readonly scope: "all" | "player" | "crew";
  readonly id: string | null;
}
interface Connection {
  readonly socket: WebSocket;
  readonly accountId: string;
  readonly sessionId: string;
  alive: boolean;
}

export interface LiveHubOptions {
  readonly sql: Sql;
  /** Resolves the session cookie. Returns null without a valid session. */
  readonly authenticate: (
    request: IncomingMessage,
  ) => Promise<{ readonly accountId: string; readonly sessionId: string } | null>;
  /** Those of the given sessions that are still valid, without extending them. */
  readonly activeSessions: (sessionIds: readonly string[]) => Promise<ReadonlySet<string>>;
  /** Throws if this address has connected too often. */
  readonly limitHandshake: (request: IncomingMessage) => Promise<void>;
  readonly publicAppUrl?: string;
}

/**
 * Tells browsers that something changed. Messages carry only the topic; the data itself comes
 * from the regular interface, which checks every right again. So a lost message costs time only.
 */
export class LiveHub {
  private readonly server = new WebSocketServer({
    noServer: true,
    clientTracking: false,
    maxPayload: liveConfig.maxPayloadBytes,
    perMessageDeflate: false,
  });
  private readonly connections = new Set<Connection>();
  private timer: NodeJS.Timeout | undefined;
  private closed = false;

  constructor(private readonly options: LiveHubOptions) {}

  async start(): Promise<void> {
    await this.options.sql.listen(
      "live",
      (payload) => {
        this.deliver(payload).catch((error: unknown) =>
          log("error", "Live hint could not be delivered", { error: String(error) }),
        );
      },
      // Also runs after a lost database connection. Hints may be missing, so everybody looks again.
      () => this.send(this.connections, { type: "resync" }),
    );
    this.timer = setInterval(() => {
      this.beat().catch((error: unknown) =>
        log("error", "Live heartbeat failed", { error: String(error) }),
      );
    }, liveConfig.beatMs);
    this.timer.unref();
  }

  close(): void {
    this.closed = true;
    clearInterval(this.timer);
    for (const { socket } of this.connections) {
      socket.close(liveClose.restart);
      // The HTTP server waits for all sockets, so slow clients must not hold it up.
      setTimeout(() => socket.terminate(), 500).unref();
    }
  }

  async upgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> {
    const onError = () => socket.destroy();
    socket.on("error", onError);
    try {
      if (request.url !== livePath) throw new AppError("Not found", 404, "NOT_FOUND");
      this.assertOrigin(request);
      await this.options.limitHandshake(request);
      const session = await this.options.authenticate(request);
      if (!session) throw new AppError("Authentication required", 401, "UNAUTHENTICATED");
      if (this.closed) throw new AppError("Server is stopping", 503, "UNAVAILABLE");
      const own = [...this.connections].filter((entry) => entry.accountId === session.accountId);
      if (own.length >= liveConfig.maxPerAccount) {
        throw new AppError("Too many connections", 429, "RATE_LIMITED");
      }
      if (socket.destroyed) return;
      socket.off("error", onError);
      this.server.handleUpgrade(request, socket, head, (webSocket) =>
        this.accept(webSocket, session),
      );
    } catch (error) {
      const { statusCode } = errorResponse(error);
      socket.end(
        `HTTP/1.1 ${statusCode} Rejected\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`,
      );
    }
  }

  get size(): number {
    return this.connections.size;
  }

  /** Drops dead connections and those whose session has ended. */
  async beat(): Promise<void> {
    if (this.connections.size === 0) return;
    const connections = [...this.connections];
    const active = await this.options.activeSessions([
      ...new Set(connections.map((entry) => entry.sessionId)),
    ]);
    for (const connection of connections) {
      if (!active.has(connection.sessionId)) {
        this.connections.delete(connection);
        connection.socket.close(liveClose.sessionEnded);
      } else if (!connection.alive) {
        connection.socket.terminate();
      } else {
        connection.alive = false;
        connection.socket.ping();
        // Browsers cannot see pings, so they get a message to notice a dead connection.
        this.send([connection], { type: "beat" });
      }
    }
  }

  private accept(
    socket: WebSocket,
    session: { readonly accountId: string; readonly sessionId: string },
  ): void {
    const connection: Connection = {
      socket,
      accountId: session.accountId,
      sessionId: session.sessionId,
      alive: true,
    };
    this.connections.add(connection);
    socket.on("pong", () => {
      connection.alive = true;
    });
    socket.on("close", () => this.connections.delete(connection));
    socket.on("error", () => socket.terminate());
    // The protocol has no messages from the client.
    socket.on("message", () => socket.close(liveClose.protocol));
    if (this.closed) socket.close(liveClose.restart);
    else this.send([connection], { type: "resync" });
  }

  private async deliver(payload: string): Promise<void> {
    if (this.connections.size === 0) return;
    const { topic, scope, id } = JSON.parse(payload) as LiveHint;
    if (!topics.includes(topic)) return;
    let connections = [...this.connections];
    if (scope === "player") {
      connections = connections.filter((entry) => entry.accountId === id);
    } else if (scope === "crew") {
      const members = await this.options.sql<Array<{ player_id: string }>>`
        SELECT player_id FROM crew_members WHERE crew_id = ${id}::uuid`;
      const ids = new Set(members.map((member) => member.player_id));
      connections = connections.filter((entry) => ids.has(entry.accountId));
    }
    this.send(connections, { type: "changed", topic });
  }

  private send(connections: Iterable<Connection>, message: object): void {
    const text = JSON.stringify(message);
    for (const { socket } of connections) {
      if (socket.readyState !== socket.OPEN) continue;
      if (socket.bufferedAmount > liveConfig.maxBufferedBytes) socket.terminate();
      else socket.send(text);
    }
  }

  /** Browsers always send the origin. Other sites must not use a player's cookie. */
  private assertOrigin(request: IncomingMessage): void {
    const { origin, host } = request.headers;
    const { publicAppUrl } = this.options;
    if (origin && URL.canParse(origin)) {
      const { host: from, origin: exact } = new URL(origin);
      if (host && from === host.toLowerCase()) return;
      if (publicAppUrl && exact === new URL(publicAppUrl).origin) return;
    }
    throw new AppError("Origin is not allowed", 403, "ORIGIN_FORBIDDEN");
  }
}

import type { Sql, TransactionSql } from "postgres";
import type { AuditLogger } from "../audit.js";
import { AppError } from "../errors.js";
import { levelFrom } from "../factions/factions.js";

/** Provisional values (roadmap section 23). All tuning of the social functions belongs here. */
export const socialConfig = {
  avatars: ["astronaut", "rocket", "satellite", "planet", "comet", "star", "alien", "robot"],
  maxMessageLength: 500,
  globalMessageMs: 7 * 24 * 60 * 60_000,
  crewMessageMs: 24 * 60 * 60_000,
  /** Unread private messages wait this long for delivery. */
  privateMessageMs: 7 * 24 * 60 * 60_000,
  readMessageMs: 24 * 60 * 60_000,
  /** Sessions record their last use only every five minutes. */
  onlineMs: 7 * 60_000,
  spamWindowMs: 30_000,
  spamLimit: 10,
  pageSize: 100,
  /** Players on one page of the list. */
  playersPerPage: 25,
  sweepMs: 60_000,
} as const;

export interface PlayerView {
  readonly id: string;
  readonly name: string;
  readonly avatar: string;
  /** The faction that gave the shown title. */
  readonly title: string | null;
}

export interface ListedPlayerView extends PlayerView {
  readonly crewName: string | null;
  readonly joinedAt: string;
}

export interface FriendView extends PlayerView {
  /** Null if the friend hides the status. */
  readonly online: boolean | null;
}

export interface MessageView {
  readonly id: string;
  readonly sender: PlayerView;
  readonly text: string;
  readonly sentAt: string;
  readonly pinned: boolean;
  /** Only for own private messages. The sender does not learn whether they were read. */
  readonly delivered: boolean | null;
}

export interface SocialOverview {
  readonly self: PlayerView & { readonly hideOnline: boolean; readonly unlisted: boolean };
  readonly avatars: readonly string[];
  /** Factions whose title the player may show. */
  readonly titles: readonly string[];
  readonly friends: readonly FriendView[];
  readonly incoming: readonly PlayerView[];
  readonly outgoing: readonly PlayerView[];
  readonly blocked: readonly PlayerView[];
  readonly conversations: ReadonlyArray<PlayerView & { readonly unread: number }>;
  /** Players with a docked ship in a system where one of the own ships is docked. */
  readonly nearby: readonly PlayerView[];
}

export type ContactAction = "request" | "accept" | "remove" | "block" | "unblock";

export interface PlayerRow {
  id: string;
  player_name: string;
  avatar: string | null;
  title: string | null;
}

/** The chosen title, as long as the player is a friend of the faction that gave it. */
export const titleOf = (sql: Sql) => sql`CASE WHEN EXISTS (SELECT 1 FROM player_reputations standing
  WHERE standing.player_id = account.id::text AND standing.faction_id = profile.title
    AND standing.points >= ${levelFrom("friendly")}) THEN profile.title END AS title`;

export class SocialService {
  constructor(
    private readonly sql: Sql,
    private readonly audit: AuditLogger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string): Promise<SocialOverview> {
    const now = this.now();
    await this.markDelivered(playerId);
    const [self] = await this.sql<
      Array<PlayerRow & { hide_online: boolean | null; unlisted: boolean | null }>
    >`
      SELECT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)},
        profile.hide_online, profile.unlisted
      FROM accounts account LEFT JOIN player_profiles profile ON profile.account_id = account.id
      WHERE account.id = ${playerId}::uuid`;
    if (!self) throw notFound();
    const contacts = await this.sql<
      Array<
        PlayerRow & {
          accepted: boolean;
          incoming: boolean;
          hide_online: boolean | null;
          online: boolean;
        }
      >
    >`SELECT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)}, profile.hide_online,
        friendship.accepted_at IS NOT NULL AS accepted,
        friendship.addressee_id = ${playerId}::uuid AS incoming,
        EXISTS (SELECT 1 FROM account_sessions session WHERE session.account_id = account.id
          AND session.revoked_at IS NULL
          AND session.last_seen_at > ${before(now, socialConfig.onlineMs)}) AS online
      FROM friendships friendship
      JOIN accounts account ON account.id = CASE
        WHEN friendship.requester_id = ${playerId}::uuid THEN friendship.addressee_id
        ELSE friendship.requester_id END
      LEFT JOIN player_profiles profile ON profile.account_id = account.id
      WHERE ${playerId}::uuid IN (friendship.requester_id, friendship.addressee_id)
      ORDER BY lower(account.player_name)`;
    const blocked = await this.sql<PlayerRow[]>`
      SELECT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)} FROM player_blocks block
      JOIN accounts account ON account.id = block.blocked_id
      LEFT JOIN player_profiles profile ON profile.account_id = account.id
      WHERE block.blocker_id = ${playerId}::uuid ORDER BY lower(account.player_name)`;
    const conversations = await this.sql<Array<PlayerRow & { unread: number }>>`
      SELECT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)}, partner.unread
      FROM (SELECT CASE WHEN sender_id = ${playerId}::uuid THEN recipient_id ELSE sender_id END
          AS partner_id, max(position) AS latest,
          (count(*) FILTER (WHERE recipient_id = ${playerId}::uuid AND read_at IS NULL))::int
            AS unread
        FROM chat_messages
        WHERE recipient_id IS NOT NULL AND expires_at > ${now.toISOString()}
          AND ${playerId}::uuid IN (sender_id, recipient_id)
        GROUP BY 1) partner
      JOIN accounts account ON account.id = partner.partner_id
      LEFT JOIN player_profiles profile ON profile.account_id = account.id
      ORDER BY partner.latest DESC`;
    const nearby = await this.sql<PlayerRow[]>`
      SELECT DISTINCT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)}
      FROM ship_positions own
      JOIN ship_positions other ON other.location->>'systemId' = own.location->>'systemId'
        AND other.player_id <> own.player_id
      JOIN accounts account ON account.id::text = other.player_id AND account.status = 'active'
      LEFT JOIN player_profiles profile ON profile.account_id = account.id
      WHERE own.player_id = ${playerId}
        AND NOT EXISTS (SELECT 1 FROM ship_trips trip
          WHERE trip.ship_id IN (own.ship_id, other.ship_id)
            AND trip.status IN ('running', 'paused'))
      ORDER BY account.player_name LIMIT 20`;
    const friendly = await this.sql<Array<{ faction_id: string }>>`SELECT faction_id
      FROM player_reputations WHERE player_id = ${playerId} AND points >= ${levelFrom("friendly")}
      ORDER BY faction_id`;
    return {
      self: {
        ...toPlayer(self),
        hideOnline: self.hide_online ?? false,
        unlisted: self.unlisted ?? false,
      },
      titles: friendly.map((row) => row.faction_id),
      avatars: socialConfig.avatars,
      friends: contacts
        .filter((row) => row.accepted)
        .map((row) => ({ ...toPlayer(row), online: row.hide_online ? null : row.online })),
      incoming: contacts.filter((row) => !row.accepted && row.incoming).map(toPlayer),
      outgoing: contacts.filter((row) => !row.accepted && !row.incoming).map(toPlayer),
      blocked: blocked.map(toPlayer),
      conversations: conversations.map((row) => ({ ...toPlayer(row), unread: row.unread })),
      nearby: nearby.map(toPlayer),
    };
  }

  /** Finds a player by the exact name; upper and lower case do not matter. */
  async find(query: { readonly name: string } | { readonly id: string }): Promise<PlayerView> {
    const [row] = await this.sql<PlayerRow[]>`
      SELECT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)}
      FROM accounts account LEFT JOIN player_profiles profile ON profile.account_id = account.id
      WHERE account.status = 'active' AND ${
        "id" in query
          ? this.sql`account.id = ${query.id}::uuid`
          : this.sql`lower(account.player_name) = lower(${query.name.trim()})`
      }`;
    if (!row) throw notFound();
    return toPlayer(row);
  }

  async updateProfile(
    playerId: string,
    input: {
      readonly avatar: string;
      readonly hideOnline: boolean;
      readonly title: string | null;
      readonly unlisted: boolean;
    },
  ): Promise<void> {
    if (!(socialConfig.avatars as readonly string[]).includes(input.avatar)) {
      throw new AppError("Unknown avatar", 400, "VALIDATION_FAILED");
    }
    if (input.title !== null) {
      const [friend] = await this.sql`SELECT 1 FROM player_reputations
        WHERE player_id = ${playerId} AND faction_id = ${input.title}
          AND points >= ${levelFrom("friendly")}`;
      if (!friend) {
        throw new AppError("Only friends of this faction may have this title", 403, "TITLE_LOCKED");
      }
    }
    await this.sql`INSERT INTO player_profiles (account_id, avatar, hide_online, title, unlisted)
      VALUES (${playerId}::uuid, ${input.avatar}, ${input.hideOnline}, ${input.title},
        ${input.unlisted})
      ON CONFLICT (account_id) DO UPDATE SET avatar = excluded.avatar, title = excluded.title,
        hide_online = excluded.hide_online, unlisted = excluded.unlisted`;
  }

  /** Everybody who has not opted out. Blocked players do not see each other. */
  async players(
    playerId: string,
    search: string,
    page: number,
  ): Promise<{ total: number; page: number; pages: number; players: ListedPlayerView[] }> {
    const { playersPerPage } = socialConfig;
    const pattern = `%${search.trim().replace(/[\\%_]/g, "\\$&")}%`;
    const rows = await this.sql<
      Array<PlayerRow & { crew_name: string | null; created_at: Date | string; total: number }>
    >`SELECT account.id, account.player_name, profile.avatar, ${titleOf(this.sql)},
        crew.name AS crew_name, account.created_at, count(*) OVER ()::int AS total
      FROM accounts account LEFT JOIN player_profiles profile ON profile.account_id = account.id
      LEFT JOIN crew_members member ON member.player_id = account.id
      LEFT JOIN crews crew ON crew.id = member.crew_id
      WHERE account.status = 'active' AND NOT COALESCE(profile.unlisted, false)
        AND account.player_name ILIKE ${pattern}
        AND NOT EXISTS (SELECT 1 FROM player_blocks block
          WHERE (block.blocker_id = account.id AND block.blocked_id = ${playerId}::uuid)
            OR (block.blocker_id = ${playerId}::uuid AND block.blocked_id = account.id))
      ORDER BY lower(account.player_name)
      LIMIT ${playersPerPage} OFFSET ${(page - 1) * playersPerPage}`;
    const total = rows[0]?.total ?? 0;
    return {
      total,
      page,
      pages: Math.max(1, Math.ceil(total / playersPerPage)),
      players: rows.map((row) => ({
        ...toPlayer(row),
        crewName: row.crew_name,
        joinedAt: new Date(row.created_at).toISOString(),
      })),
    };
  }

  /** Every action can be repeated without a further effect. */
  async contact(playerId: string, otherId: string, action: ContactAction): Promise<void> {
    if (playerId === otherId) {
      throw new AppError("You cannot do this with yourself", 400, "SELF_CONTACT");
    }
    const now = this.now().toISOString();
    await this.sql.begin(async (tx) => {
      await this.lockPair(tx, playerId, otherId);
      if (action === "block") {
        await this.active(tx, otherId);
        await tx`INSERT INTO player_blocks (blocker_id, blocked_id, blocked_at)
          VALUES (${playerId}::uuid, ${otherId}::uuid, ${now}) ON CONFLICT DO NOTHING`;
      }
      if (action === "block" || action === "remove") {
        await tx`DELETE FROM friendships
          WHERE (requester_id = ${playerId}::uuid AND addressee_id = ${otherId}::uuid)
            OR (requester_id = ${otherId}::uuid AND addressee_id = ${playerId}::uuid)`;
        return;
      }
      if (action === "unblock") {
        await tx`DELETE FROM player_blocks
          WHERE blocker_id = ${playerId}::uuid AND blocked_id = ${otherId}::uuid`;
        return;
      }
      // A request in the other direction already is the consent of both players.
      const accepted = await tx`UPDATE friendships SET accepted_at = ${now}
        WHERE requester_id = ${otherId}::uuid AND addressee_id = ${playerId}::uuid
          AND accepted_at IS NULL RETURNING requester_id`;
      if (accepted.length === 1) {
        await this.notify(tx, "friend.accepted", playerId, otherId, now, now);
        return;
      }
      if (action === "accept") {
        const [friend] = await tx`SELECT 1 FROM friendships
          WHERE requester_id = ${otherId}::uuid AND addressee_id = ${playerId}::uuid`;
        if (!friend) throw new AppError("No such friend request", 404, "REQUEST_NOT_FOUND");
        return;
      }
      await this.assertReachable(tx, playerId, otherId);
      const requested = await tx`INSERT INTO friendships (requester_id, addressee_id, requested_at)
        VALUES (${playerId}::uuid, ${otherId}::uuid, ${now})
        ON CONFLICT DO NOTHING RETURNING requester_id`;
      // One notice per day and sender, so withdrawing and asking again cannot flood anybody.
      if (requested.length === 1) {
        await this.notify(tx, "friend.requested", playerId, otherId, now, now.slice(0, 10));
      }
    });
  }

  async globalMessages(): Promise<MessageView[]> {
    const rows = await this.sql<MessageRow[]>`SELECT * FROM (
        SELECT message.id, message.position, message.body, message.sent_at, message.pinned,
          account.id AS sender_id, account.player_name, profile.avatar, ${titleOf(this.sql)}
        FROM chat_messages message JOIN accounts account ON account.id = message.sender_id
        LEFT JOIN player_profiles profile ON profile.account_id = account.id
        WHERE message.recipient_id IS NULL AND message.crew_id IS NULL
          AND message.expires_at > ${this.now().toISOString()}
        ORDER BY message.position DESC LIMIT ${socialConfig.pageSize}) latest ORDER BY position`;
    return rows.map(toMessage);
  }

  /** Pinned messages stay until somebody takes the pin off. */
  async crewMessages(playerId: string): Promise<MessageView[]> {
    const rows = await this.sql<MessageRow[]>`SELECT * FROM (
        SELECT message.id, message.position, message.body, message.sent_at, message.pinned,
          account.id AS sender_id, account.player_name, profile.avatar, ${titleOf(this.sql)}
        FROM crew_members member JOIN chat_messages message ON message.crew_id = member.crew_id
        JOIN accounts account ON account.id = message.sender_id
        LEFT JOIN player_profiles profile ON profile.account_id = account.id
        WHERE member.player_id = ${playerId}::uuid
          AND (message.pinned OR message.expires_at > ${this.now().toISOString()})
        ORDER BY message.pinned DESC, message.position DESC
        LIMIT ${socialConfig.pageSize}) latest ORDER BY position`;
    return rows.map(toMessage);
  }

  /** Reading starts the short remaining lifetime of the received messages. */
  async conversation(playerId: string, partnerId: string): Promise<MessageView[]> {
    const now = this.now();
    await this.sql`UPDATE chat_messages SET read_at = ${now.toISOString()},
        delivered_at = coalesce(delivered_at, ${now.toISOString()}),
        expires_at = least(expires_at, ${after(now, socialConfig.readMessageMs)})
      WHERE recipient_id = ${playerId}::uuid AND sender_id = ${partnerId}::uuid
        AND read_at IS NULL AND expires_at > ${now.toISOString()}`;
    const rows = await this.sql<MessageRow[]>`SELECT * FROM (
        SELECT message.id, message.position, message.body, message.sent_at, message.pinned,
          message.delivered_at, account.id AS sender_id, account.player_name, profile.avatar, ${titleOf(this.sql)}
        FROM chat_messages message JOIN accounts account ON account.id = message.sender_id
        LEFT JOIN player_profiles profile ON profile.account_id = account.id
        WHERE ((message.sender_id = ${playerId}::uuid AND message.recipient_id = ${partnerId}::uuid)
            OR (message.sender_id = ${partnerId}::uuid AND message.recipient_id = ${playerId}::uuid))
          AND message.expires_at > ${now.toISOString()}
        ORDER BY message.position DESC LIMIT ${socialConfig.pageSize}) latest ORDER BY position`;
    return rows.map((row) => ({
      ...toMessage(row),
      delivered: row.sender_id === playerId ? row.delivered_at !== null : null,
    }));
  }

  /** Everything that waits for this player has now reached one of the player's devices. */
  async markDelivered(playerId: string): Promise<void> {
    await this.sql`UPDATE chat_messages SET delivered_at = ${this.now().toISOString()}
      WHERE recipient_id = ${playerId}::uuid AND delivered_at IS NULL`;
  }

  /** Without a recipient the message goes to the global chat or to the sender's crew. The id makes repeats harmless. */
  async send(input: {
    readonly id: string;
    readonly senderId: string;
    readonly recipientId: string | null;
    readonly toCrew?: boolean;
    readonly text: string;
  }): Promise<void> {
    const { id, senderId, recipientId } = input;
    const text = input.text.trim();
    if (!text || text.length > socialConfig.maxMessageLength) {
      throw new AppError("Invalid message length", 400, "VALIDATION_FAILED");
    }
    if (senderId === recipientId) {
      throw new AppError("You cannot do this with yourself", 400, "SELF_CONTACT");
    }
    const now = this.now();
    await this.sql.begin(async (tx) => {
      if (recipientId) await this.lockPair(tx, senderId, recipientId);
      // Serializes the messages of one sender, so parallel requests cannot pass the limit.
      await tx`SELECT 1 FROM accounts WHERE id = ${senderId}::uuid FOR NO KEY UPDATE`;
      const crewId = input.toCrew ? await this.crewOf(tx, senderId) : null;
      const [existing] = await tx<
        Array<{
          sender_id: string;
          recipient_id: string | null;
          crew_id: string | null;
          body: string;
        }>
      >`SELECT sender_id, recipient_id, crew_id, body FROM chat_messages WHERE id = ${id}::uuid`;
      if (existing) {
        if (
          existing.sender_id === senderId &&
          existing.recipient_id === recipientId &&
          existing.crew_id === crewId &&
          existing.body === text
        ) {
          return;
        }
        throw new AppError("Message id is already in use", 409, "IDEMPOTENCY_CONFLICT");
      }
      if (recipientId) await this.assertReachable(tx, senderId, recipientId);
      const [recent] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM chat_messages WHERE sender_id = ${senderId}::uuid
          AND sent_at > ${before(now, socialConfig.spamWindowMs)}`;
      if (recent!.count >= socialConfig.spamLimit) {
        throw new AppError("Too many messages, please wait a moment", 429, "RATE_LIMITED");
      }
      const [unread] =
        await tx`SELECT 1 FROM chat_messages WHERE recipient_id = ${recipientId}::uuid
        AND sender_id = ${senderId}::uuid AND read_at IS NULL
        AND expires_at > ${now.toISOString()} LIMIT 1`;
      const lifetime = recipientId
        ? socialConfig.privateMessageMs
        : crewId
          ? socialConfig.crewMessageMs
          : socialConfig.globalMessageMs;
      await tx`INSERT INTO chat_messages
        (id, sender_id, recipient_id, crew_id, body, sent_at, expires_at)
        VALUES (${id}::uuid, ${senderId}::uuid, ${recipientId}::uuid, ${crewId}::uuid, ${text},
          ${now.toISOString()}, ${after(now, lifetime)})`;
      // One notice per unread conversation, without the text of the message.
      if (recipientId && !unread) {
        await this.notify(tx, "message.received", senderId, recipientId, now.toISOString(), id);
      }
    });
  }

  /** Administrators manage the global chat. Private messages stay out of their reach. */
  async removeGlobal(adminId: string, messageId: string): Promise<void> {
    const removed = await this.sql<Array<{ sender_id: string }>>`DELETE FROM chat_messages
      WHERE id = ${messageId}::uuid AND recipient_id IS NULL AND crew_id IS NULL RETURNING sender_id`;
    if (removed.length === 0) return;
    await this.audit.record(adminId, "chat.message.removed", "chat_message", messageId, {
      senderId: removed[0]!.sender_id,
    });
  }

  async sweep(): Promise<void> {
    await this.sql`DELETE FROM chat_messages
      WHERE NOT pinned AND expires_at <= ${this.now().toISOString()}`;
  }

  /** The lock keeps the membership until the message is stored. */
  private async crewOf(tx: TransactionSql, playerId: string): Promise<string> {
    const [member] = await tx<Array<{ crew_id: string }>>`SELECT crew_id FROM crew_members
      WHERE player_id = ${playerId}::uuid FOR SHARE`;
    if (!member) throw new AppError("You are not in a crew", 409, "NOT_IN_CREW");
    return member.crew_id;
  }

  private async active(tx: TransactionSql, playerId: string): Promise<void> {
    const [row] = await tx`SELECT 1 FROM accounts
      WHERE id = ${playerId}::uuid AND status = 'active'`;
    if (!row) throw notFound();
  }

  private async assertReachable(tx: TransactionSql, playerId: string, otherId: string) {
    await this.active(tx, otherId);
    const blocks = await tx<Array<{ blocker_id: string }>>`SELECT blocker_id FROM player_blocks
      WHERE (blocker_id = ${playerId}::uuid AND blocked_id = ${otherId}::uuid)
        OR (blocker_id = ${otherId}::uuid AND blocked_id = ${playerId}::uuid)`;
    if (blocks.some((block) => block.blocker_id === playerId)) {
      throw new AppError("You have blocked this player", 409, "PLAYER_BLOCKED");
    }
    if (blocks.length > 0) {
      throw new AppError("This player cannot be contacted", 403, "CONTACT_REFUSED");
    }
  }

  private async lockPair(tx: TransactionSql, first: string, second: string): Promise<void> {
    const pair = "social:" + [first, second].sort().join(":");
    await tx`SELECT pg_advisory_xact_lock(hashtextextended(${pair}, 0))`;
  }

  private async notify(
    tx: TransactionSql,
    type: "friend.requested" | "friend.accepted" | "message.received",
    fromId: string,
    toId: string,
    now: string,
    key: string,
  ): Promise<void> {
    await tx`INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
      VALUES ('player', ${toId}, ${type},
        jsonb_build_object('playerId', ${fromId}::text, 'playerName',
          (SELECT player_name FROM accounts WHERE id = ${fromId}::uuid)),
        ${`${type}:${fromId}:${toId}:${key}`}, ${now})
      ON CONFLICT (idempotency_key) DO NOTHING`;
  }
}

interface MessageRow {
  id: string;
  body: string;
  sent_at: Date | string;
  pinned: boolean;
  delivered_at?: Date | string | null;
  sender_id: string;
  player_name: string;
  avatar: string | null;
  title: string | null;
}

const before = (now: Date, ms: number) => new Date(now.getTime() - ms).toISOString();
const after = (now: Date, ms: number) => new Date(now.getTime() + ms).toISOString();

export function toPlayer(row: PlayerRow): PlayerView {
  return {
    id: row.id,
    name: row.player_name,
    avatar: row.avatar ?? socialConfig.avatars[0],
    title: row.title,
  };
}

function toMessage(row: MessageRow): MessageView {
  return {
    id: row.id,
    sender: toPlayer({ ...row, id: row.sender_id }),
    text: row.body,
    sentAt: new Date(row.sent_at).toISOString(),
    pinned: row.pinned,
    delivered: null,
  };
}

function notFound() {
  return new AppError("Player not found", 404, "PLAYER_NOT_FOUND");
}

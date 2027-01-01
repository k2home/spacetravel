import { randomInt } from "node:crypto";
import type { Sql } from "postgres";
import { alertKinds, type AlertKind, type AlertLanguage } from "../../shared/alerts.js";
import { tokenHash } from "../accounts/crypto.js";
import { AppError } from "../errors.js";
import { describeError, log } from "../logger.js";
import type { GalaxyWorldService, NotificationView } from "../world/service.js";
import { isPushEndpoint, type PushSender } from "./push.js";
import { alertKind, alertText } from "./texts.js";

/** Provisional values (roadmap section 23). */
export const alertConfig = {
  sweepMs: 30_000,
  /** Who reads the events in the game in the meantime gets no mail about them. */
  mailDelayMinutes: 10,
  /** At least this long between two mails to the same player. */
  mailPauseMinutes: 60,
  /** Events that a message names. The rest is only counted. */
  lines: 10,
  /** Browsers for each player. */
  devices: 10,
} as const;

const codeMinutes = 30;
const codePauseMinutes = 10;
const codeAttempts = 5;
/** Older events are no news, for example after a long time offline. */
const pushHours = 24;
const feedSize = 50;

export interface AlertSettingsView {
  readonly push: {
    /** Null if this server cannot wake browsers, because it has no address with HTTPS. */
    readonly publicKey: string | null;
    readonly kinds: readonly AlertKind[];
  };
  readonly mail: {
    readonly available: boolean;
    /** Somebody has shown that mails to this address reach the player. */
    readonly confirmed: boolean;
    readonly kinds: readonly AlertKind[];
  };
}

export interface AlertMailer {
  sendCode(input: {
    to: string;
    code: string;
    minutes: number;
    language: AlertLanguage;
  }): Promise<void>;
  sendAlerts(input: {
    to: string;
    language: AlertLanguage;
    count: number;
    lines: readonly string[];
    url: string;
    settingsUrl: string;
  }): Promise<void>;
}

interface SettingsRow {
  readonly language: AlertLanguage;
  readonly push_kinds: string[];
  readonly mail_kinds: string[];
}

export class AlertService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly push: PushSender | null,
    private readonly mailer: AlertMailer | null,
    private readonly appUrl: string | undefined,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async settings(accountId: string): Promise<AlertSettingsView> {
    const [row] = await this.sql<Array<SettingsRow & { confirmed: boolean }>>`
      SELECT settings.push_kinds, settings.mail_kinds, account.email_verified_at IS NOT NULL AS confirmed
      FROM accounts account LEFT JOIN alert_settings settings ON settings.account_id = account.id
      WHERE account.id = ${accountId}::uuid`;
    return {
      push: {
        publicKey: this.push ? await this.push.publicKey() : null,
        kinds: known(row?.push_kinds),
      },
      mail: {
        available: this.mailer !== null,
        confirmed: row?.confirmed ?? false,
        kinds: known(row?.mail_kinds),
      },
    };
  }

  /** Only events from now on are told, not the ones that wait already. */
  async save(
    accountId: string,
    input: {
      readonly language: AlertLanguage;
      readonly push: readonly string[];
      readonly mail: readonly string[];
    },
  ): Promise<AlertSettingsView> {
    const push = known(input.push);
    const mail = known(input.mail);
    if (mail.length > 0 && !(await this.settings(accountId)).mail.confirmed) {
      throw new AppError("Confirm your email address first", 409, "EMAIL_NOT_CONFIRMED");
    }
    const { latestEventId } = await this.galaxy.getNotificationFeed(accountId, 1, true);
    await this.sql`INSERT INTO alert_settings AS known
        (account_id, language, push_kinds, mail_kinds, push_event_id, mail_event_id)
      VALUES (${accountId}::uuid, ${input.language}, ${push}::text[], ${mail}::text[],
        ${latestEventId}, ${latestEventId})
      ON CONFLICT (account_id) DO UPDATE SET language = excluded.language,
        push_kinds = excluded.push_kinds, mail_kinds = excluded.mail_kinds,
        push_event_id = CASE WHEN known.push_kinds = '{}' THEN excluded.push_event_id
          ELSE known.push_event_id END,
        mail_event_id = CASE WHEN known.mail_kinds = '{}' THEN excluded.mail_event_id
          ELSE known.mail_event_id END`;
    return this.settings(accountId);
  }

  /** Anybody can register with any address, so mails need the consent of the one who reads them. */
  async sendCode(accountId: string, language: AlertLanguage): Promise<void> {
    if (!this.mailer) {
      throw new AppError("This server cannot send emails", 503, "MAIL_DELIVERY_UNAVAILABLE");
    }
    const now = this.now();
    const code = String(randomInt(1_000_000)).padStart(6, "0");
    const pause = new Date(now.getTime() - codePauseMinutes * 60_000).toISOString();
    const [saved] = await this.sql`INSERT INTO alert_settings AS known
        (account_id, language, code_hash, code_sent_at)
      VALUES (${accountId}::uuid, ${language}, ${codeHash(accountId, code)}, ${now.toISOString()})
      ON CONFLICT (account_id) DO UPDATE SET code_hash = excluded.code_hash,
        code_sent_at = excluded.code_sent_at, code_attempts = 0
      WHERE known.code_sent_at IS NULL OR known.code_sent_at <= ${pause}
      RETURNING account_id`;
    if (!saved) {
      throw new AppError("A code was sent a moment ago", 429, "CODE_ALREADY_SENT");
    }
    const [account] = await this.sql<Array<{ email: string }>>`SELECT email FROM accounts
      WHERE id = ${accountId}::uuid AND status = 'active'`;
    if (!account) throw new AppError("Account not found", 404, "ACCOUNT_NOT_FOUND");
    try {
      await this.mailer.sendCode({ to: account.email, code, minutes: codeMinutes, language });
    } catch (error) {
      await this.sql`UPDATE alert_settings SET code_hash = NULL, code_sent_at = NULL
        WHERE account_id = ${accountId}::uuid`;
      throw error;
    }
  }

  async confirmCode(accountId: string, code: string): Promise<AlertSettingsView> {
    const oldest = new Date(this.now().getTime() - codeMinutes * 60_000).toISOString();
    // Counts the attempt first, so that guessing at the same time does not help.
    const [row] = await this.sql<Array<{ code_hash: string }>>`UPDATE alert_settings
      SET code_attempts = code_attempts + 1
      WHERE account_id = ${accountId}::uuid AND code_hash IS NOT NULL
        AND code_sent_at > ${oldest} AND code_attempts < ${codeAttempts}
      RETURNING code_hash`;
    if (!row || row.code_hash !== codeHash(accountId, code.trim())) {
      throw new AppError("The code is wrong or expired", 400, "INVALID_CODE");
    }
    await this.sql.begin(async (tx) => {
      await tx`UPDATE alert_settings SET code_hash = NULL WHERE account_id = ${accountId}::uuid`;
      await tx`UPDATE accounts SET email_verified_at = ${this.now().toISOString()}
        WHERE id = ${accountId}::uuid AND email_verified_at IS NULL`;
    });
    return this.settings(accountId);
  }

  async subscribe(accountId: string, sessionId: string, endpoint: string): Promise<void> {
    if (!this.push) {
      throw new AppError("This server cannot wake browsers", 503, "PUSH_UNAVAILABLE");
    }
    if (!isPushEndpoint(endpoint)) {
      throw new AppError("Unknown push service", 400, "INVALID_PUSH_ENDPOINT");
    }
    await this.sql.begin(async (tx) => {
      // The same browser may have belonged to somebody else before.
      await tx`INSERT INTO push_subscriptions (endpoint, account_id, session_id, created_at)
        VALUES (${endpoint}, ${accountId}::uuid, ${sessionId}::uuid, ${this.now().toISOString()})
        ON CONFLICT (endpoint) DO UPDATE SET account_id = excluded.account_id,
          session_id = excluded.session_id, created_at = excluded.created_at`;
      await tx`DELETE FROM push_subscriptions WHERE endpoint IN (
        SELECT endpoint FROM push_subscriptions WHERE account_id = ${accountId}::uuid
        ORDER BY created_at DESC, endpoint OFFSET ${alertConfig.devices})`;
    });
  }

  async unsubscribe(accountId: string, endpoint: string): Promise<void> {
    await this.sql`DELETE FROM push_subscriptions
      WHERE endpoint = ${endpoint} AND account_id = ${accountId}::uuid`;
  }

  /** What a woken browser shows. */
  async waiting(accountId: string): Promise<{ count: number; lines: string[] }> {
    const [row] = await this.sql<SettingsRow[]>`SELECT language, push_kinds, mail_kinds
      FROM alert_settings WHERE account_id = ${accountId}::uuid`;
    if (!row) return { count: 0, lines: [] };
    const since = this.now().getTime() - pushHours * 3_600_000;
    const events = (await this.unread(accountId, row.push_kinds)).filter(
      (event) => Date.parse(event.occurredAt) > since,
    );
    return summary(events, row.language);
  }

  async sweep(): Promise<void> {
    await this.sweepPush();
    await this.sweepMail();
  }

  private async sweepPush(): Promise<void> {
    if (!this.push) return;
    const now = this.now().toISOString();
    // The event position moves on first, so a slow service never leads to a second message.
    const players = await this.sql<
      Array<{ account_id: string; push_kinds: string[]; before: string; endpoints: string[] }>
    >`WITH due AS (
        SELECT settings.account_id, settings.push_kinds, settings.push_event_id AS before,
          (SELECT max(id) FROM world_events WHERE aggregate_type = 'player'
            AND aggregate_id = settings.account_id::text) AS latest,
          (SELECT array_agg(subscription.endpoint) FROM push_subscriptions subscription
            JOIN account_sessions session ON session.id = subscription.session_id
            WHERE subscription.account_id = settings.account_id
              AND session.revoked_at IS NULL AND session.expires_at > ${now}) AS endpoints
        FROM alert_settings settings JOIN accounts account ON account.id = settings.account_id
        WHERE settings.push_kinds <> '{}' AND account.status = 'active')
      UPDATE alert_settings settings SET push_event_id = due.latest FROM due
      WHERE settings.account_id = due.account_id AND due.latest > due.before
      RETURNING due.account_id, due.push_kinds, due.before, due.endpoints`;
    for (const { account_id, push_kinds, before, endpoints } of players) {
      if (!endpoints) continue;
      const news = (await this.unread(account_id, push_kinds)).some(
        (event) => event.id > Number(before),
      );
      if (!news) continue;
      await Promise.all(
        endpoints.map(async (endpoint) => {
          if ((await this.push!.wake(endpoint)) === "gone") {
            await this.sql`DELETE FROM push_subscriptions WHERE endpoint = ${endpoint}`;
          }
        }),
      );
    }
  }

  private async sweepMail(): Promise<void> {
    if (!this.mailer || !this.appUrl) return;
    const now = this.now();
    const ago = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString();
    const players = await this.sql<
      Array<SettingsRow & { account_id: string; mail_event_id: string; email: string }>
    >`SELECT settings.account_id, settings.language, settings.push_kinds, settings.mail_kinds,
        settings.mail_event_id, account.email
      FROM alert_settings settings JOIN accounts account ON account.id = settings.account_id
      WHERE settings.mail_kinds <> '{}' AND account.status = 'active'
        AND account.email_verified_at IS NOT NULL
        AND (settings.mailed_at IS NULL OR settings.mailed_at <= ${ago(alertConfig.mailPauseMinutes)})
        AND EXISTS (SELECT 1 FROM world_events WHERE aggregate_type = 'player'
          AND aggregate_id = settings.account_id::text AND id > settings.mail_event_id
          AND occurred_at <= ${ago(alertConfig.mailDelayMinutes)})`;
    for (const player of players) {
      const events = (await this.unread(player.account_id, player.mail_kinds)).filter(
        (event) => event.id > Number(player.mail_event_id),
      );
      const due = events.some((event) => event.occurredAt <= ago(alertConfig.mailDelayMinutes));
      if (!due) continue;
      const settingsUrl = new URL(this.appUrl);
      settingsUrl.hash = "/settings";
      let sent = true;
      try {
        await this.mailer.sendAlerts({
          to: player.email,
          language: player.language,
          ...summary(events, player.language),
          url: new URL(this.appUrl).toString(),
          settingsUrl: settingsUrl.toString(),
        });
      } catch (error) {
        // The events stay and are part of the next attempt.
        sent = false;
        log("warn", "alerts.mail.failed", describeError(error));
      }
      await this.sql`UPDATE alert_settings SET mailed_at = ${now.toISOString()},
          mail_event_id = ${sent ? Math.max(...events.map((event) => event.id)) : player.mail_event_id}
        WHERE account_id = ${player.account_id}::uuid`;
    }
  }

  /** Newest first. */
  private async unread(accountId: string, kinds: readonly string[]): Promise<NotificationView[]> {
    const feed = await this.galaxy.getNotificationFeed(accountId, feedSize, true);
    return feed.notifications.filter((event) => !event.read && kinds.includes(alertKind(event)));
  }
}

const known = (kinds: readonly string[] | null | undefined): AlertKind[] =>
  alertKinds.filter((kind) => kinds?.includes(kind));

const codeHash = (accountId: string, code: string) =>
  tokenHash(`spacetravel-alerts-v1:${accountId}:${code}`);

const summary = (events: readonly NotificationView[], language: AlertLanguage) => ({
  count: events.length,
  lines: events.slice(0, alertConfig.lines).map((event) => alertText(event, language)),
});

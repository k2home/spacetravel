import type { Sql } from "postgres";
import { tradeBookConfig } from "../market/book.js";

/** How long data stays after it has served its purpose. The periods are provisional. */
export const retentionConfig = {
  sweepMs: 60 * 60_000,
  /** Ended sessions, used or expired invitations and links for a new password. */
  credentialDays: 30,
  /** Notifications by the first part of their type. */
  notificationDays: { friend: 30, message: 30, trade: 30 } as Readonly<Record<string, number>>,
  otherNotificationDays: 90,
  /** Reports about players, counted from the decision. */
  closedReportDays: 365,
  /** Feedback on the game, counted from the answer. */
  closedFeedbackDays: 365,
  /** Due work that failed and was never repeated. */
  failedWorkDays: 30,
} as const;

/** Chat messages and crew logs have their own periods and jobs. */
export class RetentionService {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async sweep(): Promise<void> {
    const limit = this.past(retentionConfig.credentialDays);
    await this.sql`DELETE FROM account_sessions
      WHERE expires_at <= ${limit} OR revoked_at <= ${limit}`;
    await this.sql`DELETE FROM password_reset_tokens
      WHERE expires_at <= ${limit} OR used_at <= ${limit}`;
    await this.sql`DELETE FROM account_invites
      WHERE expires_at <= ${limit} OR revoked_at <= ${limit} OR used_at <= ${limit}`;
    const { notificationDays, otherNotificationDays } = retentionConfig;
    for (const [group, days] of Object.entries(notificationDays)) {
      await this.sql`DELETE FROM world_events WHERE aggregate_type = 'player'
        AND split_part(event_type, '.', 1) = ${group} AND occurred_at <= ${this.past(days)}`;
    }
    await this.sql`DELETE FROM world_events WHERE aggregate_type = 'player'
      AND occurred_at <= ${this.past(otherNotificationDays)}`;
    await this.sql`DELETE FROM failed_work
      WHERE last_failed_at <= ${this.past(retentionConfig.failedWorkDays)}`;
    await this.sql`DELETE FROM trade_log
      WHERE occurred_at <= ${this.past(tradeBookConfig.keepDays)}`;
    await this.sql`DELETE FROM abuse_reports
      WHERE handled_at <= ${this.past(retentionConfig.closedReportDays)}`;
    await this.sql`DELETE FROM player_feedback
      WHERE handled_at <= ${this.past(retentionConfig.closedFeedbackDays)}`;
  }

  private past(days: number): string {
    return new Date(this.now().getTime() - days * 86_400_000).toISOString();
  }
}

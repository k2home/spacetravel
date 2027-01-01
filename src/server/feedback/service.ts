import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { adminConfig } from "../admin/service.js";
import { systemClock } from "../clock.js";
import { AppError } from "../errors.js";
import { recordWithin } from "../persistence/audit.js";

export const feedbackKinds = ["bug", "idea", "balance", "praise"] as const;
export type FeedbackKind = (typeof feedbackKinds)[number];

/** Earlier feedback that a player sees again. */
const shownToPlayer = 10;

interface FeedbackRow {
  id: string;
  kind: FeedbackKind;
  body: string;
  page: string;
  created_at: Date | string;
  answer: string | null;
  handled_at: Date | string | null;
}

const toView = (row: FeedbackRow) => ({
  id: row.id,
  kind: row.kind,
  body: row.body,
  page: row.page,
  createdAt: new Date(row.created_at).toISOString(),
  answer: row.answer,
  handledAt: row.handled_at === null ? null : new Date(row.handled_at).toISOString(),
});

/** What players think about the game. The administration answers, and the player is told so. */
export class FeedbackService {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async send(input: {
    readonly playerId: string;
    readonly kind: FeedbackKind;
    readonly text: string;
    /** Where in the game it was written, such as "/galaxy". */
    readonly page: string;
  }): Promise<void> {
    const { playerId, kind, page } = input;
    const text = input.text.trim();
    if (!text || !/^\/[a-z0-9/_-]*$/i.test(page)) {
      throw new AppError("Invalid feedback", 400, "VALIDATION_FAILED");
    }
    const now = this.now();
    await this.sql.begin(async (tx) => {
      // One after another, so parallel requests cannot pass the limit.
      await tx`SELECT 1 FROM accounts WHERE id = ${playerId}::uuid FOR NO KEY UPDATE`;
      const [recent] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM player_feedback WHERE player_id = ${playerId}::uuid
          AND created_at > ${new Date(now.getTime() - 86_400_000).toISOString()}`;
      if (recent!.count >= adminConfig.feedbackPerDay) {
        throw new AppError("Too much feedback today", 429, "RATE_LIMITED");
      }
      await tx`INSERT INTO player_feedback (id, player_id, kind, body, page, created_at)
        VALUES (${randomUUID()}::uuid, ${playerId}::uuid, ${kind}, ${text}, ${page},
          ${now.toISOString()})`;
    });
  }

  async own(playerId: string) {
    const rows = await this.sql<FeedbackRow[]>`SELECT * FROM player_feedback
      WHERE player_id = ${playerId}::uuid ORDER BY created_at DESC LIMIT ${shownToPlayer}`;
    return rows.map(toView);
  }

  /** Open feedback first, the oldest on top. */
  async list() {
    const rows = await this.sql<
      Array<FeedbackRow & { player_id: string; player_name: string; handler_name: string | null }>
    >`SELECT feedback.*, player.player_name, handler.player_name AS handler_name
      FROM player_feedback feedback JOIN accounts player ON player.id = feedback.player_id
      LEFT JOIN accounts handler ON handler.id = feedback.handled_by
      ORDER BY feedback.handled_at IS NOT NULL, feedback.handled_at DESC, feedback.created_at
      LIMIT ${adminConfig.pageSize}`;
    return rows.map((row) => ({
      ...toView(row),
      playerId: row.player_id,
      playerName: row.player_name,
      handlerName: row.handler_name,
    }));
  }

  /** The player can read the answer. */
  async answer(actorId: string, id: string, answer: string): Promise<void> {
    const now = this.now().toISOString();
    await this.sql.begin(async (tx) => {
      const [row] = await tx<Array<{ player_id: string }>>`UPDATE player_feedback
        SET answer = ${answer}, handled_by = ${actorId}::uuid, handled_at = ${now}
        WHERE id = ${id}::uuid AND handled_at IS NULL RETURNING player_id`;
      if (!row) throw new AppError("This feedback is not open", 409, "FEEDBACK_CLOSED");
      await tx`INSERT INTO world_events
          (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        VALUES ('player', ${row.player_id}, 'feedback.answered', '{}'::jsonb,
          ${`feedback.answered:${id}`}, ${now})`;
      await recordWithin(tx, systemClock, actorId, "feedback.answered", "account", row.player_id, {
        feedbackId: id,
        reason: answer,
      });
    });
  }
}

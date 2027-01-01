-- What players tell the administration about the game itself.
CREATE TABLE player_feedback (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('bug', 'idea', 'balance', 'praise')),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 1000),
  page text NOT NULL CHECK (length(page) <= 200),
  created_at timestamptz NOT NULL,
  answer text CHECK (length(answer) BETWEEN 1 AND 500),
  handled_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
  handled_at timestamptz,
  CHECK ((answer IS NULL) = (handled_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX player_feedback_player_idx ON player_feedback (player_id, created_at DESC);
--> statement-breakpoint
-- The balance overview reads the entries of a period. They are written in the order of time.
CREATE INDEX money_ledger_entries_time_idx ON money_ledger_entries USING brin (occurred_at);

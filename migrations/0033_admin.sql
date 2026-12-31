-- Reports about the behaviour of a player. There are none about single chat messages.
CREATE TABLE abuse_reports (
  id uuid PRIMARY KEY,
  reporter_id uuid REFERENCES accounts(id) ON DELETE SET NULL,
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (reason IN ('harassment', 'cheating', 'name', 'other')),
  note text NOT NULL CHECK (length(note) <= 500),
  created_at timestamptz NOT NULL,
  decision text CHECK (length(decision) BETWEEN 1 AND 500),
  handled_by uuid REFERENCES accounts(id) ON DELETE SET NULL,
  handled_at timestamptz,
  CHECK ((decision IS NULL) = (handled_at IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX abuse_reports_open_uq ON abuse_reports(reporter_id, player_id)
  WHERE handled_at IS NULL;
--> statement-breakpoint
CREATE INDEX abuse_reports_player_idx ON abuse_reports(player_id, created_at DESC);

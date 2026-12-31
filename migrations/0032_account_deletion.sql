-- Without a reference to accounts: the row outlives the account, so that a deletion can be
-- repeated after a backup has been restored. It holds nothing but the id.
CREATE TABLE account_deletions (
  account_id uuid PRIMARY KEY,
  requested_at timestamptz NOT NULL,
  due_at timestamptz NOT NULL,
  completed_at timestamptz,
  CHECK (due_at >= requested_at)
);
--> statement-breakpoint
CREATE INDEX account_deletions_due_idx ON account_deletions(due_at);
--> statement-breakpoint
ALTER TABLE account_invites ALTER COLUMN created_by DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE account_invites DROP CONSTRAINT account_invites_created_by_fkey;
--> statement-breakpoint
ALTER TABLE account_invites ADD CONSTRAINT account_invites_created_by_fkey
  FOREIGN KEY (created_by) REFERENCES accounts(id) ON DELETE SET NULL;
--> statement-breakpoint
-- The treasury of a crew stays traceable after a member has deleted the account.
ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_player_check;
--> statement-breakpoint
ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_player_id_fkey;
--> statement-breakpoint
ALTER TABLE crew_transactions ADD CONSTRAINT crew_transactions_player_id_fkey
  FOREIGN KEY (player_id) REFERENCES accounts(id) ON DELETE SET NULL;
--> statement-breakpoint
-- Entries stay immutable. Only the deletion of an account may replace the name in them.
CREATE OR REPLACE FUNCTION crew_log_is_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('spacetravel.erase_names', true) = 'on'
    AND NEW.id = OLD.id AND NEW.crew_id = OLD.crew_id AND NEW.kind = OLD.kind
    AND NEW.event_type = OLD.event_type AND NEW.occurred_at = OLD.occurred_at THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'crew log entries cannot be changed';
END;
$$;
--> statement-breakpoint
CREATE INDEX world_events_occurred_idx ON world_events(occurred_at) WHERE aggregate_type = 'player';

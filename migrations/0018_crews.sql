CREATE TABLE crews (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 3 AND 32),
  emblem text NOT NULL,
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 1000),
  leader_id uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX crews_name_lower_uq ON crews (lower(name));
--> statement-breakpoint
CREATE TABLE crew_positions (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('rank', 'role')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 32),
  sort_order integer NOT NULL,
  rights text[] NOT NULL DEFAULT '{}',
  daily_limit_minor_units bigint NOT NULL DEFAULT 0 CHECK (daily_limit_minor_units >= 0),
  share integer NOT NULL DEFAULT 1 CHECK (share BETWEEN 0 AND 100),
  UNIQUE (crew_id, id)
);
--> statement-breakpoint
CREATE TABLE crew_members (
  player_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  rank_id uuid NOT NULL,
  status_text text NOT NULL DEFAULT '' CHECK (length(status_text) <= 80),
  joined_at timestamptz NOT NULL,
  UNIQUE (crew_id, player_id),
  FOREIGN KEY (crew_id, rank_id) REFERENCES crew_positions(crew_id, id)
);
--> statement-breakpoint
CREATE TABLE crew_member_roles (
  player_id uuid NOT NULL REFERENCES crew_members(player_id) ON DELETE CASCADE,
  role_id uuid NOT NULL REFERENCES crew_positions(id) ON DELETE CASCADE,
  PRIMARY KEY (player_id, role_id)
);
--> statement-breakpoint
CREATE TABLE crew_requests (
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('invitation', 'application')),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (crew_id, player_id)
);
--> statement-breakpoint
CREATE INDEX crew_requests_player_idx ON crew_requests(player_id);
--> statement-breakpoint
CREATE TABLE crew_exclusions (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 300),
  excluded_at timestamptz NOT NULL,
  appeal text CHECK (length(appeal) BETWEEN 1 AND 500),
  decision text CHECK (decision IN ('accepted', 'rejected')),
  CHECK (decision IS NULL OR appeal IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX crew_exclusions_player_idx ON crew_exclusions(player_id, excluded_at DESC);
--> statement-breakpoint
CREATE INDEX crew_exclusions_crew_idx ON crew_exclusions(crew_id);
--> statement-breakpoint
CREATE TABLE crew_transactions (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  amount_minor_units bigint NOT NULL CHECK (amount_minor_units <> 0),
  created_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX crew_transactions_crew_idx ON crew_transactions(crew_id, created_at DESC);
--> statement-breakpoint
CREATE TABLE crew_log (
  id bigserial PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('decision', 'action')),
  event_type text NOT NULL,
  actor_name text NOT NULL,
  subject text NOT NULL DEFAULT '',
  occurred_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX crew_log_crew_idx ON crew_log(crew_id, id DESC);
--> statement-breakpoint
CREATE FUNCTION crew_log_is_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'crew log entries cannot be changed';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_log_no_update BEFORE UPDATE ON crew_log
  FOR EACH ROW EXECUTE FUNCTION crew_log_is_immutable();
--> statement-breakpoint
CREATE TABLE crew_settlements (
  id uuid PRIMARY KEY,
  crew_name text NOT NULL,
  dissolved_at timestamptz NOT NULL,
  payouts jsonb NOT NULL CHECK (jsonb_typeof(payouts) = 'array')
);
--> statement-breakpoint
CREATE INDEX crew_settlements_payouts_idx ON crew_settlements USING gin (payouts jsonb_path_ops);
--> statement-breakpoint
ALTER TABLE chat_messages
  ADD COLUMN crew_id uuid REFERENCES crews(id) ON DELETE CASCADE,
  ADD COLUMN pinned boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT chat_messages_channel_check CHECK (crew_id IS NULL OR recipient_id IS NULL),
  ADD CONSTRAINT chat_messages_pinned_check CHECK (NOT pinned OR crew_id IS NOT NULL);
--> statement-breakpoint
CREATE INDEX chat_messages_crew_idx ON chat_messages(crew_id, position) WHERE crew_id IS NOT NULL;

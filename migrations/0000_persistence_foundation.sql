CREATE TABLE IF NOT EXISTS player_states (
  player_id uuid PRIMARY KEY, state jsonb NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS world_sectors (
  x integer NOT NULL, y integer NOT NULL, z integer NOT NULL,
  seed text NOT NULL CHECK (length(seed) BETWEEN 1 AND 256),
  generator_version integer NOT NULL CHECK (generator_version > 0),
  state jsonb NOT NULL, generated_at timestamptz NOT NULL,
  PRIMARY KEY (x, y, z)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS world_events (
  id bigserial PRIMARY KEY, aggregate_type text NOT NULL, aggregate_id text NOT NULL,
  event_type text NOT NULL, payload jsonb NOT NULL, idempotency_key text NOT NULL UNIQUE,
  occurred_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS world_events_aggregate_time_idx ON world_events (aggregate_type, aggregate_id, occurred_at DESC);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS entity_ownership (
  entity_type text NOT NULL, entity_id text NOT NULL, owner_type text NOT NULL, owner_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_id),
  CHECK (length(entity_type) > 0 AND length(entity_id) > 0),
  CHECK (length(owner_type) > 0 AND length(owner_id) > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS entity_ownership_owner_idx ON entity_ownership (owner_type, owner_id);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS idempotency_records (
  idempotency_key text PRIMARY KEY, fingerprint text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'completed')),
  lease_token uuid, lease_expires_at timestamptz, result jsonb, expires_at timestamptz,
  CHECK (
    (status = 'pending' AND lease_token IS NOT NULL AND lease_expires_at IS NOT NULL AND result IS NULL AND expires_at IS NULL)
    OR
    (status = 'completed' AND lease_token IS NULL AND lease_expires_at IS NULL AND result IS NOT NULL AND expires_at IS NOT NULL)
  )
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS idempotency_expiry_idx ON idempotency_records (expires_at);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS audit_events (
  id bigserial PRIMARY KEY, occurred_at timestamptz NOT NULL, actor_id text NOT NULL,
  action text NOT NULL, target_type text NOT NULL, target_id text NOT NULL, metadata jsonb NOT NULL,
  CHECK (length(actor_id) > 0 AND length(action) > 0 AND length(target_type) > 0 AND length(target_id) > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_events_time_idx ON audit_events (occurred_at DESC);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS audit_events_target_idx ON audit_events (target_type, target_id, occurred_at DESC);

--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_audit_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_events is append-only';
END;
$$;
--> statement-breakpoint
DROP TRIGGER IF EXISTS audit_events_append_only ON audit_events;
--> statement-breakpoint
CREATE TRIGGER audit_events_append_only
BEFORE UPDATE OR DELETE ON audit_events
FOR EACH ROW EXECUTE FUNCTION reject_audit_event_mutation();

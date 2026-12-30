CREATE TABLE item_definitions (
  item_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 96),
  category text NOT NULL CHECK (category IN ('resource', 'material', 'component', 'equipment', 'consumable', 'commodity')),
  stack_limit integer NOT NULL CHECK (stack_limit BETWEEN 1 AND 1000000),
  unit_weight_grams bigint NOT NULL CHECK (unit_weight_grams >= 0),
  unit_volume_cm3 bigint NOT NULL CHECK (unit_volume_cm3 >= 0),
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (item_id, version),
  CHECK (item_id ~ '^[a-z0-9][a-z0-9._-]{1,63}$')
);
--> statement-breakpoint
CREATE UNIQUE INDEX item_definitions_one_active_version_uq ON item_definitions(item_id) WHERE active;
--> statement-breakpoint
CREATE TABLE inventory_containers (
  id uuid PRIMARY KEY,
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'ship', 'crew', 'station', 'base')),
  owner_id text NOT NULL CHECK (length(trim(owner_id)) BETWEEN 1 AND 128),
  capacity_weight_grams bigint NOT NULL CHECK (capacity_weight_grams >= 0),
  capacity_volume_cm3 bigint NOT NULL CHECK (capacity_volume_cm3 >= 0),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_type, owner_id)
);
--> statement-breakpoint
CREATE TABLE inventory_access (
  container_id uuid NOT NULL REFERENCES inventory_containers(id) ON DELETE CASCADE,
  principal_type text NOT NULL CHECK (principal_type IN ('player', 'crew')),
  principal_id text NOT NULL CHECK (length(trim(principal_id)) BETWEEN 1 AND 128),
  can_view boolean NOT NULL DEFAULT true,
  can_deposit boolean NOT NULL DEFAULT false,
  can_withdraw boolean NOT NULL DEFAULT false,
  granted_by text NOT NULL CHECK (length(trim(granted_by)) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(container_id, principal_type, principal_id)
);
--> statement-breakpoint
CREATE TABLE inventory_stacks (
  id uuid PRIMARY KEY,
  container_id uuid NOT NULL REFERENCES inventory_containers(id) ON DELETE RESTRICT,
  item_id text NOT NULL,
  definition_version integer NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(item_id, definition_version) REFERENCES item_definitions(item_id, version) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX inventory_stacks_container_idx ON inventory_stacks(container_id, item_id);
--> statement-breakpoint
CREATE INDEX inventory_access_principal_idx ON inventory_access(principal_type, principal_id);
--> statement-breakpoint
CREATE TABLE inventory_operations (
  idempotency_key text PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  fingerprint text NOT NULL CHECK (length(fingerprint) = 64),
  action text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('player', 'crew')),
  actor_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE inventory_events (
  id bigserial PRIMARY KEY,
  event_key text NOT NULL UNIQUE,
  operation_key text NOT NULL REFERENCES inventory_operations(idempotency_key) ON DELETE RESTRICT,
  container_id uuid NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('player', 'crew')),
  actor_id text NOT NULL,
  event_type text NOT NULL,
  item_id text,
  quantity integer CHECK (quantity IS NULL OR quantity > 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX inventory_events_container_time_idx ON inventory_events(container_id, occurred_at DESC);
--> statement-breakpoint
CREATE INDEX inventory_events_actor_time_idx ON inventory_events(actor_type, actor_id, occurred_at DESC);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_inventory_event_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'inventory_events is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER inventory_events_append_only
BEFORE UPDATE OR DELETE ON inventory_events
FOR EACH ROW EXECUTE FUNCTION reject_inventory_event_mutation();

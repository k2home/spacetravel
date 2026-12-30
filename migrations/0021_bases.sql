INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES ('consumable.claim-beacon', 1, 'Besitzbake', 'consumable', 10, 1000000, 1000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- The primary key guarantees a single owner and a single reservation for each planet.
CREATE TABLE planet_claims (
  planet_id text PRIMARY KEY,
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'crew')),
  owner_id text NOT NULL,
  system_id text NOT NULL,
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  planet_type text NOT NULL CHECK (planet_type IN ('rocky', 'gas-giant', 'ice', 'ocean')),
  orbital_index integer NOT NULL CHECK (orbital_index >= 0),
  status text NOT NULL CHECK (status IN ('reserved', 'owned')),
  attempt_id uuid NOT NULL UNIQUE,
  ship_id text NOT NULL,
  fee_minor_units bigint NOT NULL CHECK (fee_minor_units > 0),
  started_at timestamptz NOT NULL,
  completes_at timestamptz NOT NULL CHECK (completes_at >= started_at)
);
--> statement-breakpoint
CREATE UNIQUE INDEX planet_claims_one_reservation_uq ON planet_claims(owner_type, owner_id)
  WHERE status = 'reserved';
--> statement-breakpoint
CREATE INDEX planet_claims_owner_idx ON planet_claims(owner_type, owner_id);
--> statement-breakpoint
CREATE INDEX planet_claims_system_idx ON planet_claims(system_id);
--> statement-breakpoint
CREATE INDEX planet_claims_due_idx ON planet_claims(completes_at) WHERE status = 'reserved';
--> statement-breakpoint
CREATE TABLE bases (
  id uuid PRIMARY KEY,
  planet_id text NOT NULL REFERENCES planet_claims(planet_id) ON DELETE RESTRICT,
  site text NOT NULL CHECK (length(site) BETWEEN 1 AND 64),
  site_kind text NOT NULL CHECK (site_kind IN ('surface', 'orbital')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 40),
  operating boolean NOT NULL DEFAULT true,
  settled_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (planet_id, site)
);
--> statement-breakpoint
CREATE TABLE base_modules (
  id uuid PRIMARY KEY,
  base_id uuid NOT NULL REFERENCES bases(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('core', 'storage', 'extractor')),
  started_at timestamptz NOT NULL,
  finishes_at timestamptz NOT NULL CHECK (finishes_at >= started_at),
  completed boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE UNIQUE INDEX base_modules_one_construction_uq ON base_modules(base_id) WHERE NOT completed;
--> statement-breakpoint
CREATE INDEX base_modules_base_idx ON base_modules(base_id);
--> statement-breakpoint
CREATE INDEX base_modules_due_idx ON base_modules(finishes_at) WHERE NOT completed;

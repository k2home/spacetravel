INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('resource.iron-ore', 1, 'Eisenerz', 'resource', 500, 100000, 40000),
  ('resource.titanium-ore', 1, 'Titanerz', 'resource', 500, 100000, 50000),
  ('resource.water-ice', 1, 'Wassereis', 'resource', 500, 50000, 55000),
  ('resource.crystal', 1, 'Resonanzkristall', 'resource', 200, 20000, 20000),
  ('resource.deuterium', 1, 'Deuterium', 'resource', 500, 20000, 100000),
  ('resource.helium-3', 1, 'Helium-3', 'resource', 500, 10000, 100000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO resource_definitions
  (resource_id, version, item_id, item_version, resource_family, body_types, extraction_profile)
VALUES
  ('iron-ore', 1, 'resource.iron-ore', 1, 'ore', '{rocky}', '{"module":"mining-laser"}'),
  ('titanium-ore', 1, 'resource.titanium-ore', 1, 'ore', '{rocky}', '{"module":"mining-laser"}'),
  ('water-ice', 1, 'resource.water-ice', 1, 'ice', '{ice}', '{"module":"mining-laser"}'),
  ('crystal', 1, 'resource.crystal', 1, 'crystal', '{ice,rocky}', '{"module":"mining-laser"}'),
  ('deuterium', 1, 'resource.deuterium', 1, 'gas', '{gas-giant,ocean}', '{"module":"gas-collector"}'),
  ('helium-3', 1, 'resource.helium-3', 1, 'gas', '{gas-giant}', '{"module":"gas-collector"}')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE resource_deposits (
  planet_id text NOT NULL CHECK (planet_id ~ '^pln_[a-f0-9]{32}$'),
  resource_id text NOT NULL,
  available double precision NOT NULL CHECK (available >= 0),
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (planet_id, resource_id)
);
--> statement-breakpoint
CREATE TABLE mining_operations (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  player_id text NOT NULL,
  ship_id text NOT NULL,
  planet_id text NOT NULL,
  resource_id text NOT NULL,
  units_per_hour double precision NOT NULL CHECK (units_per_hour > 0),
  capacity double precision NOT NULL CHECK (capacity > 0),
  regeneration_per_hour double precision NOT NULL CHECK (regeneration_per_hour >= 0),
  mined_units bigint NOT NULL DEFAULT 0 CHECK (mined_units >= 0),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'finished')),
  finish_reason text CHECK (finish_reason IN ('stopped', 'cargo_full', 'depleted', 'module_missing')),
  started_at timestamptz NOT NULL,
  settled_at timestamptz NOT NULL,
  finished_at timestamptz,
  FOREIGN KEY (planet_id, resource_id)
    REFERENCES resource_deposits(planet_id, resource_id) ON DELETE RESTRICT,
  CHECK ((status = 'finished') = (finished_at IS NOT NULL)),
  CHECK ((status = 'finished') = (finish_reason IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX mining_operations_one_running_uq ON mining_operations(ship_id)
  WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX mining_operations_ship_time_idx ON mining_operations(ship_id, started_at DESC);

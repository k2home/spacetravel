INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('component.metal-plate', 1, 'Metallplatte', 'component', 200, 400000, 80000),
  ('component.titanium-alloy', 1, 'Titanlegierung', 'component', 200, 400000, 80000),
  ('component.circuit', 1, 'Schaltkreis', 'component', 200, 10000, 20000),
  ('module.fabricator', 1, 'Bordwerkstatt', 'equipment', 10, 4000000, 4000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO station_services (station_id, service_type)
SELECT id, 'crafting' FROM stations WHERE operator_type = 'npc'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE crafting_jobs (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  player_id text NOT NULL,
  ship_id text NOT NULL,
  recipe_id text NOT NULL,
  place text NOT NULL CHECK (place IN ('station', 'ship')),
  item_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  delivered integer NOT NULL DEFAULT 0 CHECK (delivered BETWEEN 0 AND quantity),
  status text NOT NULL DEFAULT 'running' CHECK (status IN ('running', 'finished')),
  started_at timestamptz NOT NULL,
  finishes_at timestamptz NOT NULL,
  CHECK (finishes_at >= started_at),
  CHECK ((status = 'finished') = (delivered = quantity))
);
--> statement-breakpoint
CREATE UNIQUE INDEX crafting_jobs_one_running_uq ON crafting_jobs(ship_id)
  WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX crafting_jobs_due_idx ON crafting_jobs(finishes_at) WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX crafting_jobs_ship_time_idx ON crafting_jobs(ship_id, started_at DESC);

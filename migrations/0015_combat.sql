INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('module.pulse-laser', 1, 'Impulslaser', 'equipment', 10, 1500000, 1500000),
  ('module.ion-cannon', 1, 'Ionenkanone', 'equipment', 10, 2000000, 2000000),
  ('module.railgun', 1, 'Railgun', 'equipment', 10, 4000000, 4000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO station_services (station_id, service_type)
SELECT id, 'repair' FROM stations WHERE operator_type = 'npc'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
ALTER TABLE ship_trips ADD COLUMN paused_at timestamptz;
--> statement-breakpoint
-- Original departure of journeys whose times were moved by an interruption.
ALTER TABLE ship_trips ADD COLUMN departed_at timestamptz;
--> statement-breakpoint
CREATE TABLE ship_encounters (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL UNIQUE REFERENCES ship_trips(id) ON DELETE CASCADE,
  player_id text NOT NULL,
  ship_id text NOT NULL,
  danger text NOT NULL CHECK (danger IN ('secure', 'guarded', 'dangerous')),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'waiting', 'won', 'escaped', 'surrendered', 'defeated')),
  round integer NOT NULL DEFAULT 0 CHECK (round >= 0),
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  starts_at timestamptz NOT NULL,
  finished_at timestamptz,
  CHECK ((status IN ('pending', 'waiting')) = (finished_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX ship_encounters_due_idx ON ship_encounters(starts_at) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX ship_encounters_player_time_idx ON ship_encounters(player_id, starts_at DESC);

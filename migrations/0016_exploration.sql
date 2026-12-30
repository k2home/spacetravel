INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('module.survey-scanner', 1, 'Tiefenscanner', 'equipment', 10, 1500000, 1500000),
  ('discovery.artifact', 1, 'Unbekanntes Artefakt', 'commodity', 10, 50000, 50000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE system_surveys (
  player_id text NOT NULL,
  system_id text NOT NULL,
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  level integer NOT NULL CHECK (level IN (1, 2)),
  sold_level integer NOT NULL DEFAULT 0 CHECK (sold_level BETWEEN 0 AND level),
  scanned_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, system_id)
);
--> statement-breakpoint
CREATE INDEX system_surveys_player_time_idx ON system_surveys(player_id, scanned_at DESC);
--> statement-breakpoint
CREATE TABLE location_visits (
  player_id text NOT NULL,
  location_id text NOT NULL,
  system_id text NOT NULL,
  location_type text NOT NULL,
  reward jsonb NOT NULL CHECK (jsonb_typeof(reward) = 'array'),
  visited_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, location_id),
  FOREIGN KEY (player_id, system_id) REFERENCES system_surveys(player_id, system_id)
);

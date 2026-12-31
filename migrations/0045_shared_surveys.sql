INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('consumable.probe', 1, 'Erkundungssonde', 'consumable', 10, 200000, 200000),
  ('relic.star-atlas', 1, 'Sternenatlas der Ersten', 'commodity', 1, 10000, 10000),
  ('relic.singing-crystal', 1, 'Singender Kristall', 'commodity', 1, 10000, 10000),
  ('relic.frozen-flame', 1, 'Gefrorene Flamme', 'commodity', 1, 10000, 10000),
  ('relic.silent-clock', 1, 'Uhr ohne Zeit', 'commodity', 1, 10000, 10000),
  ('relic.living-metal', 1, 'Lebendes Metall', 'commodity', 1, 10000, 10000),
  ('relic.last-message', 1, 'Letzte Nachricht', 'commodity', 1, 10000, 10000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Stations pay only for own scans. Data from others keeps the name of its source.
ALTER TABLE system_surveys
  ADD COLUMN own_level integer NOT NULL DEFAULT 1 CHECK (own_level BETWEEN 0 AND 2),
  ADD COLUMN source_id text;
--> statement-breakpoint
UPDATE system_surveys SET own_level = level;
--> statement-breakpoint
CREATE TABLE published_surveys (
  system_id text PRIMARY KEY,
  level integer NOT NULL CHECK (level IN (1, 2)),
  player_id text,
  scanned_at timestamptz NOT NULL,
  published_at timestamptz NOT NULL
);
--> statement-breakpoint
-- Each relic exists once in the whole galaxy. The entry stays when the finder leaves.
CREATE TABLE unique_discoveries (
  item_id text PRIMARY KEY CHECK (item_id LIKE 'relic.%'),
  location_id text NOT NULL UNIQUE,
  system_id text NOT NULL,
  player_id text,
  found_at timestamptz NOT NULL
);

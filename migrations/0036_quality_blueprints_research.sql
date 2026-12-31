-- Better versions of modules, blueprints for them and the research of single players.
INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
SELECT item.item_id || quality.suffix, 1, item.display_name || quality.name, item.category,
  item.stack_limit, item.unit_weight_grams, item.unit_volume_cm3
FROM item_definitions item
CROSS JOIN (VALUES ('.fine', ' (fein)'), ('.superior', ' (meisterhaft)')) AS quality(suffix, name)
WHERE item.version = 1 AND item.item_id IN ('module.ion-drive', 'module.fusion-drive',
  'module.compact-reactor', 'module.shield-booster', 'module.cargo-expander',
  'module.pulse-laser', 'module.ion-cannon', 'module.railgun')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('module.phantom-drive', 1, 'Phantomantrieb', 'equipment', 10, 3000000, 3000000),
  ('module.aegis-shield', 1, 'Ägis-Schild', 'equipment', 10, 3000000, 3000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
SELECT 'blueprint.' || substr(item_id, 8), 1, 'Bauplan: ' || display_name, 'consumable', 10, 100, 1000
FROM item_definitions
WHERE item_id LIKE 'module.%.fine' OR item_id LIKE 'module.%.superior'
  OR item_id IN ('module.phantom-drive', 'module.aegis-shield')
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- What a job yields if the units differ in quality.
ALTER TABLE crafting_jobs ADD COLUMN results jsonb;
--> statement-breakpoint
CREATE TABLE player_blueprints (
  player_id uuid NOT NULL,
  recipe_id text NOT NULL,
  learned_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, recipe_id)
);
--> statement-breakpoint
CREATE TABLE player_research (
  player_id uuid NOT NULL,
  technology text NOT NULL,
  level integer NOT NULL CHECK (level > 0),
  idempotency_key text NOT NULL UNIQUE,
  started_at timestamptz NOT NULL,
  finishes_at timestamptz NOT NULL CHECK (finishes_at >= started_at),
  completed boolean NOT NULL DEFAULT false,
  PRIMARY KEY (player_id, technology, level)
);
--> statement-breakpoint
CREATE UNIQUE INDEX player_research_one_running_uq ON player_research(player_id)
  WHERE NOT completed;
--> statement-breakpoint
CREATE INDEX player_research_due_idx ON player_research(finishes_at) WHERE NOT completed;
--> statement-breakpoint
CREATE TABLE player_research_focus (
  player_id uuid PRIMARY KEY,
  branch text NOT NULL CHECK (branch IN ('production', 'resources', 'exploration'))
);

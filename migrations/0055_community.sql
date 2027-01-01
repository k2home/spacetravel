-- Modules that the factions only sell to allies.
INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('module.league-hold', 1, 'Ligafrachtraum', 'equipment', 10, 2000000, 3000000),
  ('module.union-drive', 1, 'Unionsantrieb', 'equipment', 10, 3000000, 3000000),
  ('module.guild-reactor', 1, 'Gildenreaktor', 'equipment', 10, 3000000, 2000000),
  ('module.frontier-shield', 1, 'Grenzschild', 'equipment', 10, 2000000, 2000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- The title is the id of a faction. It only counts while the player is its friend.
ALTER TABLE player_profiles ADD COLUMN title text;
--> statement-breakpoint
-- Keeps a player out of the list of players, the leaderboards and the news.
ALTER TABLE player_profiles ADD COLUMN unlisted boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE TABLE player_achievements (
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  achievement text NOT NULL,
  tier integer NOT NULL CHECK (tier BETWEEN 1 AND 3),
  reached_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, achievement, tier)
);

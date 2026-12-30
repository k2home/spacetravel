INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES ('mission.cargo', 1, 'Frachtcontainer', 'commodity', 100, 1000000, 1000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
CREATE TABLE missions (
  id uuid PRIMARY KEY,
  player_id text NOT NULL,
  offer_key text NOT NULL,
  mission_type text NOT NULL CHECK (mission_type IN ('collect', 'transport', 'explore')),
  origin jsonb NOT NULL CHECK (jsonb_typeof(origin) = 'object'),
  target jsonb NOT NULL CHECK (jsonb_typeof(target) = 'object'),
  item_id text,
  quantity integer NOT NULL CHECK (quantity >= 0),
  reward_minor_units bigint NOT NULL CHECK (reward_minor_units > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'completed', 'cancelled')),
  accepted_at timestamptz NOT NULL,
  finished_at timestamptz,
  UNIQUE (player_id, offer_key),
  CHECK ((mission_type = 'explore') = (item_id IS NULL)),
  CHECK ((status = 'active') = (finished_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX missions_player_status_idx ON missions(player_id, status, accepted_at DESC);

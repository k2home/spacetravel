-- Sets of modules that players save to fit a ship with them again.
CREATE TABLE ship_loadouts (
  id uuid PRIMARY KEY,
  player_id text NOT NULL,
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 40),
  ship_class text NOT NULL,
  modules jsonb NOT NULL CHECK (jsonb_typeof(modules) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (player_id, name)
);

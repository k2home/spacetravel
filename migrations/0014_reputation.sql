CREATE TABLE player_reputations (
  player_id text NOT NULL,
  faction_id text NOT NULL,
  points integer NOT NULL CHECK (points BETWEEN -1000 AND 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (player_id, faction_id)
);

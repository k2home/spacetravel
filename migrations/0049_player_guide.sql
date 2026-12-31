-- Steps of the introduction that a player has done, and the rewards already paid for them.
CREATE TABLE player_guide (
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  step text NOT NULL,
  completed_at timestamptz NOT NULL,
  claimed_at timestamptz,
  PRIMARY KEY (player_id, step)
);

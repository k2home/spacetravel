-- Values of the game that administrators have changed. All others keep the defaults of the server.
CREATE TABLE game_settings (
  key text PRIMARY KEY CHECK (length(key) BETWEEN 1 AND 128),
  value double precision NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

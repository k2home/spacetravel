-- Standing orders. The server carries them out step by step, also while the owner is offline.
CREATE TABLE ship_orders (
  ship_id text PRIMARY KEY REFERENCES ship_positions(ship_id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE,
  player_id uuid NOT NULL,
  steps jsonb NOT NULL CHECK (jsonb_typeof(steps) = 'array' AND jsonb_array_length(steps) > 0),
  repeating boolean NOT NULL,
  auto_combat boolean NOT NULL,
  status text NOT NULL CHECK (status IN ('running', 'paused', 'finished')),
  step integer NOT NULL DEFAULT 0 CHECK (step >= 0),
  -- Number of the current step since the start. It makes the commands of a step unique.
  run integer NOT NULL DEFAULT 0 CHECK (run >= 0),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  problem text,
  next_at timestamptz NOT NULL,
  updated_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX ship_orders_due_idx ON ship_orders(next_at) WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX ship_orders_player_idx ON ship_orders(player_id);

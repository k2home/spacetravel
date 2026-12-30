CREATE TABLE ship_positions (
  ship_id text PRIMARY KEY CHECK (length(trim(ship_id)) BETWEEN 1 AND 64),
  player_id text NOT NULL CHECK (length(trim(player_id)) BETWEEN 1 AND 128),
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX ship_positions_player_idx ON ship_positions(player_id);
--> statement-breakpoint
CREATE TABLE ship_trips (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  request_fingerprint text NOT NULL,
  ship_id text NOT NULL REFERENCES ship_positions(ship_id) ON DELETE RESTRICT,
  player_id text NOT NULL,
  origin jsonb NOT NULL CHECK (jsonb_typeof(origin) = 'object'),
  destination jsonb NOT NULL CHECK (jsonb_typeof(destination) = 'object'),
  route jsonb NOT NULL CHECK (jsonb_typeof(route) = 'object'),
  graph_revision text NOT NULL,
  fuel_reserved double precision NOT NULL CHECK (fuel_reserved >= 0),
  status text NOT NULL CHECK (status IN ('running', 'paused', 'completed', 'cancelled')),
  started_at timestamptz NOT NULL,
  arrives_at timestamptz NOT NULL,
  finished_at timestamptz,
  CHECK (arrives_at >= started_at),
  CHECK ((status IN ('completed', 'cancelled')) = (finished_at IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX ship_trips_one_active_uq ON ship_trips(ship_id)
  WHERE status IN ('running', 'paused');
--> statement-breakpoint
CREATE INDEX ship_trips_due_idx ON ship_trips(arrives_at) WHERE status = 'running';
--> statement-breakpoint
CREATE INDEX ship_trips_player_time_idx ON ship_trips(player_id, started_at DESC);

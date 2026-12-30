-- Remaining destinations after the current section, each with its planned duration in seconds.
ALTER TABLE ship_trips ADD COLUMN stops jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(stops) = 'array');
--> statement-breakpoint
ALTER TABLE ship_trips ADD COLUMN refuel boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE ship_trips ADD COLUMN speed_factor double precision NOT NULL DEFAULT 1
  CHECK (speed_factor > 0);
--> statement-breakpoint
-- Ships that travel together share origin, destination, times and this id.
ALTER TABLE ship_trips ADD COLUMN convoy_id uuid;
--> statement-breakpoint
ALTER TABLE ship_trips ADD COLUMN fleet_id text;
--> statement-breakpoint
-- Stopped without an attack of its own, because another ship of the fleet was lost.
ALTER TABLE ship_trips ADD COLUMN halted boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE ship_trips ADD CONSTRAINT ship_trips_halted_check CHECK (NOT halted OR status = 'paused');
--> statement-breakpoint
CREATE INDEX ship_trips_convoy_idx ON ship_trips(convoy_id)
  WHERE status IN ('running', 'paused') AND convoy_id IS NOT NULL;

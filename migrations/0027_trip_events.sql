-- What happens on the way besides attacks. Events with a choice stop the ship until it is made.
CREATE TABLE trip_events (
  id uuid PRIMARY KEY,
  trip_id uuid NOT NULL REFERENCES ship_trips(id) ON DELETE CASCADE,
  kind text NOT NULL
    CHECK (kind IN ('trader', 'patrol', 'cargo', 'scan', 'hazard', 'discovery')),
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'waiting', 'done', 'skipped')),
  detail jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(detail) = 'object'),
  happens_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX trip_events_trip_idx ON trip_events(trip_id, happens_at);
--> statement-breakpoint
CREATE INDEX trip_events_due_idx ON trip_events(happens_at) WHERE status = 'planned';
--> statement-breakpoint
ALTER TABLE ship_encounters DROP CONSTRAINT ship_encounters_status_check;
--> statement-breakpoint
ALTER TABLE ship_encounters ADD CONSTRAINT ship_encounters_status_check CHECK
  (status IN ('pending', 'waiting', 'won', 'escaped', 'surrendered', 'defeated', 'rescued'));

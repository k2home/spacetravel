-- The hour up to which the factions have acted. One row.
CREATE TABLE politics_clock (
  id integer PRIMARY KEY CHECK (id = 1),
  last_tick bigint NOT NULL,
  relations jsonb NOT NULL CHECK (jsonb_typeof(relations) = 'object')
);
--> statement-breakpoint
-- Owners of the territories and NPC fleets per sector. Sectors without a row are at peace.
CREATE TABLE sector_politics (
  sector_x integer NOT NULL,
  sector_y integer NOT NULL,
  sector_z integer NOT NULL,
  owners jsonb NOT NULL CHECK (jsonb_typeof(owners) = 'array'),
  fleets jsonb NOT NULL CHECK (jsonb_typeof(fleets) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sector_x, sector_y, sector_z)
);
--> statement-breakpoint
-- What players did for a faction since the last hour. The next hour consumes the rows.
CREATE TABLE politics_impulses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  sector_x integer NOT NULL,
  sector_y integer NOT NULL,
  sector_z integer NOT NULL,
  faction_id text NOT NULL,
  points integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE world_incidents (
  id text PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('war', 'raid', 'aid', 'anomaly')),
  sector_x integer NOT NULL,
  sector_y integer NOT NULL,
  sector_z integer NOT NULL,
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'succeeded', 'failed')),
  -- Wars go from minus the goal, a defended territory, to the goal, a conquered one.
  progress double precision NOT NULL DEFAULT 0,
  goal integer NOT NULL CHECK (goal > 0),
  details jsonb NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  started_at timestamptz NOT NULL,
  -- Open developments have no fixed end.
  ends_at timestamptz,
  finished_at timestamptz,
  CHECK ((status = 'active') = (finished_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX world_incidents_active_idx ON world_incidents(sector_x, sector_y, sector_z)
  WHERE status = 'active';
--> statement-breakpoint
CREATE TABLE incident_contributions (
  incident_id text NOT NULL REFERENCES world_incidents(id) ON DELETE CASCADE,
  player_id text NOT NULL,
  -- The supported faction in a war, otherwise empty.
  side text NOT NULL DEFAULT '',
  amount integer NOT NULL CHECK (amount > 0),
  last_key text NOT NULL,
  last_at timestamptz NOT NULL,
  settled_at timestamptz,
  PRIMARY KEY (incident_id, player_id, side)
);
--> statement-breakpoint
CREATE INDEX incident_contributions_open_idx ON incident_contributions(incident_id)
  WHERE settled_at IS NULL;
--> statement-breakpoint
ALTER TABLE missions DROP CONSTRAINT missions_mission_type_check;
--> statement-breakpoint
ALTER TABLE missions ADD CONSTRAINT missions_mission_type_check
  CHECK (mission_type IN ('collect', 'transport', 'explore', 'hunt', 'escort'));
--> statement-breakpoint
ALTER TABLE missions DROP CONSTRAINT missions_check;
--> statement-breakpoint
ALTER TABLE missions ADD CONSTRAINT missions_item_check
  CHECK ((mission_type IN ('collect', 'transport')) = (item_id IS NOT NULL));

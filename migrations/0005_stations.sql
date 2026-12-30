CREATE TABLE stations (
  id uuid PRIMARY KEY,
  system_id text NOT NULL REFERENCES world_systems(system_id) ON DELETE RESTRICT,
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 96),
  station_type text NOT NULL CHECK (station_type IN ('orbital', 'planetary', 'outpost', 'shipyard')),
  operator_type text NOT NULL CHECK (operator_type IN ('npc', 'faction', 'player', 'crew')),
  operator_id text,
  status text NOT NULL DEFAULT 'operational' CHECK (status IN ('operational', 'under_construction', 'disabled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((operator_type = 'npc' AND operator_id IS NULL) OR
         (operator_type <> 'npc' AND operator_id IS NOT NULL AND length(trim(operator_id)) BETWEEN 1 AND 128)),
  UNIQUE(system_id, name)
);
--> statement-breakpoint
CREATE INDEX stations_system_idx ON stations(system_id, name);
--> statement-breakpoint
CREATE TABLE station_services (
  station_id uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  service_type text NOT NULL CHECK (service_type IN ('trade', 'storage', 'repair', 'refuel', 'crafting', 'shipyard')),
  enabled boolean NOT NULL DEFAULT true,
  configuration jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(station_id, service_type)
);
--> statement-breakpoint
CREATE INDEX station_services_enabled_idx ON station_services(service_type, station_id) WHERE enabled;

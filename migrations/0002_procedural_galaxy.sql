CREATE TABLE IF NOT EXISTS world_systems (
 system_id text PRIMARY KEY,sector_x integer NOT NULL,sector_y integer NOT NULL,sector_z integer NOT NULL,
 seed text NOT NULL CHECK(length(seed)=64),generator_version integer NOT NULL CHECK(generator_version>0),
 state jsonb NOT NULL,materialized_at timestamptz NOT NULL,
 FOREIGN KEY(sector_x,sector_y,sector_z) REFERENCES world_sectors(x,y,z) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS world_systems_sector_idx ON world_systems(sector_x,sector_y,sector_z);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS system_discoveries (
 system_id text PRIMARY KEY REFERENCES world_systems(system_id) ON DELETE RESTRICT,
 sector_x integer NOT NULL,sector_y integer NOT NULL,sector_z integer NOT NULL,discoverer_id text NOT NULL,
 discovered_at timestamptz NOT NULL,first_discoverer boolean NOT NULL DEFAULT false,
 CHECK(length(discoverer_id) BETWEEN 1 AND 128),
 FOREIGN KEY(sector_x,sector_y,sector_z) REFERENCES world_sectors(x,y,z) ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS system_discoveries_discoverer_idx ON system_discoveries(discoverer_id,discovered_at DESC);

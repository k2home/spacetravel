-- The hour up to which all regions have lived. One row.
CREATE TABLE economy_clock (
  id integer PRIMARY KEY CHECK (id = 1),
  last_tick bigint NOT NULL
);
--> statement-breakpoint
-- State of the economy per sector. Regions without a row are still derived from the seed.
CREATE TABLE market_regions (
  sector_x integer NOT NULL,
  sector_y integer NOT NULL,
  sector_z integer NOT NULL,
  stocks jsonb NOT NULL CHECK (jsonb_typeof(stocks) = 'object'),
  crises jsonb NOT NULL CHECK (jsonb_typeof(crises) = 'array'),
  shipments jsonb NOT NULL CHECK (jsonb_typeof(shipments) = 'array'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (sector_x, sector_y, sector_z)
);

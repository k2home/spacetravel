CREATE TABLE resource_definitions (
  resource_id text NOT NULL CHECK (resource_id ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  version integer NOT NULL CHECK (version > 0),
  item_id text NOT NULL,
  item_version integer NOT NULL,
  resource_family text NOT NULL CHECK (resource_family ~ '^[a-z0-9][a-z0-9._-]{1,63}$'),
  region_tags text[] NOT NULL DEFAULT '{}',
  body_types text[] NOT NULL DEFAULT '{}',
  extraction_profile jsonb NOT NULL DEFAULT '{}'::jsonb,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (resource_id, version),
  UNIQUE (item_id, item_version),
  FOREIGN KEY (item_id, item_version)
    REFERENCES item_definitions(item_id, version) ON DELETE RESTRICT,
  CHECK (jsonb_typeof(extraction_profile) = 'object'),
  CHECK (array_position(region_tags, '') IS NULL),
  CHECK (array_position(body_types, '') IS NULL)
);
--> statement-breakpoint
CREATE UNIQUE INDEX resource_definitions_active_uq
  ON resource_definitions(resource_id) WHERE active;
--> statement-breakpoint
CREATE INDEX resource_definitions_family_idx
  ON resource_definitions(resource_family, resource_id) WHERE active;
--> statement-breakpoint
CREATE INDEX resource_definitions_region_tags_idx
  ON resource_definitions USING gin(region_tags) WHERE active;
--> statement-breakpoint
CREATE INDEX resource_definitions_body_types_idx
  ON resource_definitions USING gin(body_types) WHERE active;

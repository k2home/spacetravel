-- Uninhabited systems have no name of their own. Whoever builds the first base there chooses one.
CREATE TABLE system_names (
  system_id text PRIMARY KEY,
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  founder_id text,
  suggestions text[] NOT NULL DEFAULT '{}',
  name text UNIQUE CHECK (length(name) BETWEEN 1 AND 40),
  founded_at timestamptz NOT NULL,
  named_at timestamptz,
  CHECK ((name IS NULL) = (named_at IS NULL))
);
--> statement-breakpoint
CREATE INDEX system_names_founder_idx ON system_names(founder_id) WHERE name IS NULL;
--> statement-breakpoint
-- Bases that already exist. The server ignores the inhabited systems among them.
INSERT INTO system_names (system_id, location, founder_id, founded_at)
SELECT DISTINCT ON (claim.system_id) claim.system_id, claim.location, claim.pilot_id, base.created_at
FROM bases base JOIN planet_claims claim ON claim.planet_id = base.planet_id
ORDER BY claim.system_id, base.created_at;
--> statement-breakpoint
-- Replaces the name of a system wherever a stored place refers to it.
CREATE FUNCTION renamed_places(source jsonb, id text, old_name text, new_name text) RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF jsonb_typeof(source) = 'array' THEN
    RETURN coalesce((SELECT jsonb_agg(renamed_places(entry, id, old_name, new_name) ORDER BY place)
      FROM jsonb_array_elements(source) WITH ORDINALITY AS list(entry, place)), '[]'::jsonb);
  ELSIF jsonb_typeof(source) = 'object' THEN
    RETURN coalesce((SELECT jsonb_object_agg(field.key, CASE
        WHEN field.key IN ('name', 'systemName') AND source->>'systemId' = id
          AND field.value = to_jsonb(old_name) THEN to_jsonb(new_name)
        ELSE renamed_places(field.value, id, old_name, new_name) END)
      FROM jsonb_each(source) AS field), '{}'::jsonb);
  END IF;
  RETURN source;
END $$;
--> statement-breakpoint
-- A new name is not an arrival, the ship stays where it is.
DROP TRIGGER ship_reaches_place ON ship_positions;
--> statement-breakpoint
CREATE TRIGGER ship_reaches_place BEFORE UPDATE OF location ON ship_positions FOR EACH ROW
  WHEN (OLD.location->>'systemId' IS DISTINCT FROM NEW.location->>'systemId'
    OR OLD.location->>'name' IS NOT DISTINCT FROM NEW.location->>'name')
  EXECUTE FUNCTION ship_reaches_place();
--> statement-breakpoint
-- Remembered systems. The note of a shared entry is visible to the crew.
CREATE TABLE system_bookmarks (
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  system_id text NOT NULL,
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  shared boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, system_id)
);
--> statement-breakpoint
-- The kinds of events are defined by the server.
ALTER TABLE trip_events DROP CONSTRAINT trip_events_kind_check;
--> statement-breakpoint
ALTER TABLE trip_events ADD CONSTRAINT trip_events_kind_check CHECK (length(kind) BETWEEN 1 AND 40);
--> statement-breakpoint
-- Some decisions have a sequel on one of the next journeys.
CREATE TABLE trip_event_sequels (
  player_id text NOT NULL,
  kind text NOT NULL CHECK (length(kind) BETWEEN 1 AND 40),
  created_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, kind)
);

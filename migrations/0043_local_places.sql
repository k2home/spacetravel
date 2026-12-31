-- Claims cover moons as well. The index counts the moons of the planet from zero.
ALTER TABLE planet_claims ADD COLUMN moon_index integer CHECK (moon_index >= 0);
--> statement-breakpoint
-- Where in its system a ship is, and where it goes at the end of the current journey.
ALTER TABLE ship_positions
  ADD COLUMN place jsonb CHECK (place IS NULL OR jsonb_typeof(place) = 'object'),
  ADD COLUMN heading jsonb CHECK (heading IS NULL OR jsonb_typeof(heading) = 'object');
--> statement-breakpoint
CREATE FUNCTION ship_leaves_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE ship_positions SET place = NULL WHERE ship_id = NEW.ship_id AND place IS NOT NULL;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE TRIGGER ship_leaves_place AFTER INSERT ON ship_trips
  FOR EACH ROW EXECUTE FUNCTION ship_leaves_place();
--> statement-breakpoint
CREATE FUNCTION ship_reaches_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.place := CASE WHEN NEW.heading->>'systemId' = NEW.location->>'systemId'
    THEN NEW.heading->'place' END;
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Every arrival sets the location, also after a course change back to the same system.
CREATE TRIGGER ship_reaches_place BEFORE UPDATE OF location ON ship_positions
  FOR EACH ROW EXECUTE FUNCTION ship_reaches_place();

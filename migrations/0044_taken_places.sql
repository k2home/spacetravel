-- Another owner's base occupies its landing zone. The members of a crew share its bases.
CREATE FUNCTION place_taken(place_id text, visitor text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT 1 FROM bases base
    JOIN planet_claims claim ON claim.planet_id = base.planet_id
    WHERE base.site = place_id AND claim.owner_id <> visitor
      AND NOT EXISTS (SELECT 1 FROM crew_members member
        WHERE claim.owner_type = 'crew' AND member.crew_id::text = claim.owner_id
          AND member.player_id::text = visitor))
$$;
--> statement-breakpoint
CREATE INDEX bases_site_idx ON bases(site);
--> statement-breakpoint
-- If somebody has built at the destination in the meantime, the ship waits in orbit.
CREATE OR REPLACE FUNCTION ship_reaches_place() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.place := CASE WHEN NEW.heading->>'systemId' = NEW.location->>'systemId'
    THEN NEW.heading->'place' END;
  IF NEW.place->>'kind' = 'landing-zone' AND place_taken(NEW.place->>'id', NEW.player_id) THEN
    INSERT INTO world_events
      (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
    VALUES ('player', NEW.player_id, 'place.taken', jsonb_build_object(
        'shipName', (SELECT ship->>'name' FROM player_states player,
          jsonb_array_elements(player.state->'ships') AS ship
          WHERE player.player_id::text = NEW.player_id AND ship->>'id' = NEW.ship_id),
        'systemId', NEW.location->>'systemId', 'systemName', NEW.location->>'name',
        'sector', NEW.location->'sector'),
      'place.taken:' || NEW.ship_id || ':' || extract(epoch FROM NEW.updated_at), NEW.updated_at)
    ON CONFLICT (idempotency_key) DO NOTHING;
    NEW.place := (NEW.place - 'zoneIndex')
      || jsonb_build_object('id', NEW.place->>'bodyId', 'kind', 'orbit', 'type', 'orbit');
  END IF;
  RETURN NEW;
END $$;

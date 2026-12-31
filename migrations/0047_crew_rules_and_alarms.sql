ALTER TABLE crews
  ADD COLUMN internal_rules text NOT NULL DEFAULT '',
  ADD COLUMN accepts_applications boolean NOT NULL DEFAULT true;
--> statement-breakpoint
-- Entries only disappear with their crew or, for actions, after 30 days.
CREATE FUNCTION crew_log_is_kept() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.kind = 'action' AND OLD.occurred_at <= now() - interval '30 days')
    OR NOT EXISTS (SELECT 1 FROM crews WHERE id = OLD.crew_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'crew log entries cannot be deleted';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_log_no_delete BEFORE DELETE ON crew_log
  FOR EACH ROW EXECUTE FUNCTION crew_log_is_kept();
--> statement-breakpoint
-- Whoever leaves a crew takes part in none of its operations any more.
CREATE FUNCTION leave_crew_operations() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM crew_operation_members entry USING crew_operations operation
    WHERE operation.id = entry.operation_id AND operation.status IN ('planned', 'running')
      AND entry.crew_id = OLD.crew_id AND entry.player_id = OLD.player_id;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_members_leave_operations AFTER DELETE ON crew_members
  FOR EACH ROW EXECUTE FUNCTION leave_crew_operations();
--> statement-breakpoint
ALTER TABLE chat_messages ADD COLUMN delivered_at timestamptz;
--> statement-breakpoint
UPDATE chat_messages SET delivered_at = read_at WHERE read_at IS NOT NULL;
--> statement-breakpoint
ALTER TABLE bases
  ADD COLUMN protected_until timestamptz,
  ADD COLUMN protector_id text;
--> statement-breakpoint
ALTER TABLE base_raids ADD COLUMN alarm_at timestamptz;
--> statement-breakpoint
-- Every change of the modules of a ship, wherever it was made.
CREATE TABLE ship_configurations (
  ship_id text NOT NULL,
  version integer NOT NULL CHECK (version > 0),
  modules jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (ship_id, version)
);
--> statement-breakpoint
CREATE FUNCTION record_ship_configuration(ship jsonb) RETURNS void LANGUAGE sql AS $$
  INSERT INTO ship_configurations (ship_id, version, modules)
  SELECT ship->>'id', coalesce(latest.version, 0) + 1, ship->'modules'
  FROM (SELECT 1) one LEFT JOIN LATERAL (SELECT version, modules FROM ship_configurations
    WHERE ship_id = ship->>'id' ORDER BY version DESC LIMIT 1) latest ON true
  WHERE ship->>'id' IS NOT NULL AND jsonb_typeof(ship->'modules') = 'object'
    AND latest.modules IS DISTINCT FROM ship->'modules'
  ON CONFLICT DO NOTHING;
$$;
--> statement-breakpoint
CREATE FUNCTION record_player_ships() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF jsonb_typeof(NEW.state->'ships') = 'array'
    AND (TG_OP = 'INSERT' OR OLD.state->'ships' IS DISTINCT FROM NEW.state->'ships') THEN
    PERFORM record_ship_configuration(ship) FROM jsonb_array_elements(NEW.state->'ships') ship;
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER player_ships_recorded AFTER INSERT OR UPDATE ON player_states
  FOR EACH ROW EXECUTE FUNCTION record_player_ships();
--> statement-breakpoint
CREATE FUNCTION record_crew_ship() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM record_ship_configuration(NEW.state);
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_ships_recorded AFTER INSERT OR UPDATE ON crew_ships
  FOR EACH ROW WHEN (NEW.state IS NOT NULL) EXECUTE FUNCTION record_crew_ship();
--> statement-breakpoint
SELECT record_ship_configuration(ship) FROM player_states player,
  jsonb_array_elements(CASE WHEN jsonb_typeof(player.state->'ships') = 'array'
    THEN player.state->'ships' ELSE '[]'::jsonb END) ship;
--> statement-breakpoint
SELECT record_ship_configuration(state) FROM crew_ships WHERE state IS NOT NULL;

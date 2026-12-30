-- A ship is stored here while nobody controls it, otherwise in the state of its pilot.
CREATE TABLE crew_ships (
  ship_id text PRIMARY KEY REFERENCES ship_positions(ship_id) ON DELETE RESTRICT,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE RESTRICT,
  pilot_id uuid,
  state jsonb CHECK (jsonb_typeof(state) = 'object'),
  CHECK ((pilot_id IS NULL) = (state IS NOT NULL)),
  -- No member can leave with a ship of the crew.
  FOREIGN KEY (crew_id, pilot_id) REFERENCES crew_members(crew_id, player_id)
);
--> statement-breakpoint
CREATE INDEX crew_ships_crew_idx ON crew_ships(crew_id);
--> statement-breakpoint
ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_kind_check;
--> statement-breakpoint
ALTER TABLE crew_transactions
  ADD CONSTRAINT crew_transactions_kind_check CHECK (kind IN ('cash', 'storage', 'base', 'ship'));
--> statement-breakpoint
ALTER TABLE crew_settlements
  ADD COLUMN ships_minor_units bigint NOT NULL DEFAULT 0 CHECK (ships_minor_units >= 0);
--> statement-breakpoint
CREATE TRIGGER crew_ships_live AFTER INSERT OR UPDATE OR DELETE ON crew_ships
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();

-- Fleets of the crew last until a member changes them. A ship belongs to one fleet at most.
CREATE TABLE crew_fleets (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(name) BETWEEN 2 AND 40),
  -- Ranks and roles that fly along. Empty for all members.
  position_ids uuid[] NOT NULL DEFAULT '{}'
);
--> statement-breakpoint
CREATE INDEX crew_fleets_crew_idx ON crew_fleets(crew_id);
--> statement-breakpoint
CREATE TABLE crew_operations (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  fleet_id uuid REFERENCES crew_fleets(id) ON DELETE SET NULL,
  fleet_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('expedition', 'strike')),
  destination jsonb NOT NULL CHECK (jsonb_typeof(destination) = 'object'),
  danger text NOT NULL CHECK (danger IN ('secure', 'guarded', 'dangerous')),
  status text NOT NULL DEFAULT 'planned'
    CHECK (status IN ('planned', 'running', 'finished', 'cancelled')),
  created_at timestamptz NOT NULL,
  started_at timestamptz,
  finishes_at timestamptz,
  distance double precision,
  cost_minor_units bigint CHECK (cost_minor_units >= 0),
  outcome jsonb,
  CHECK (status NOT IN ('running', 'finished') OR
    (started_at IS NOT NULL AND finishes_at > started_at AND cost_minor_units IS NOT NULL)),
  CHECK ((status = 'finished') = (outcome IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX crew_operations_crew_idx ON crew_operations(crew_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX crew_operations_due_idx ON crew_operations(finishes_at) WHERE status = 'running';
--> statement-breakpoint
CREATE UNIQUE INDEX crew_operations_open_idx ON crew_operations(fleet_id)
  WHERE status IN ('planned', 'running');
--> statement-breakpoint
-- Answers of the members until the start, then everybody who takes part.
CREATE TABLE crew_operation_members (
  operation_id uuid NOT NULL REFERENCES crew_operations(id) ON DELETE CASCADE,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  player_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  attending boolean NOT NULL,
  PRIMARY KEY (operation_id, player_id)
);
--> statement-breakpoint
ALTER TABLE crew_ships
  ADD COLUMN fleet_id uuid REFERENCES crew_fleets(id) ON DELETE SET NULL,
  ADD COLUMN operation_id uuid REFERENCES crew_operations(id) ON DELETE SET NULL,
  -- Nobody controls a ship during an operation.
  ADD CONSTRAINT crew_ships_operation_check CHECK (operation_id IS NULL OR state IS NOT NULL);
--> statement-breakpoint
ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_kind_check;
--> statement-breakpoint
ALTER TABLE crew_transactions ADD CONSTRAINT crew_transactions_kind_check CHECK (kind IN
  ('cash', 'storage', 'base', 'ship', 'research', 'staff', 'project', 'trade', 'operation'));
--> statement-breakpoint
CREATE TRIGGER crew_fleets_live AFTER INSERT OR UPDATE OR DELETE ON crew_fleets
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_operations_live AFTER INSERT OR UPDATE OR DELETE ON crew_operations
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_operation_members_live AFTER INSERT OR UPDATE OR DELETE
  ON crew_operation_members FOR EACH ROW EXECUTE FUNCTION live_crew_planning();

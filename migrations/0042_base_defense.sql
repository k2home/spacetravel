ALTER TABLE base_modules DROP CONSTRAINT base_modules_kind_check;
--> statement-breakpoint
ALTER TABLE base_modules ADD CONSTRAINT base_modules_kind_check
  CHECK (kind IN ('core', 'storage', 'extractor', 'factory', 'lab', 'defense'));
--> statement-breakpoint
-- New bases, and those that exist already, are left alone for the first days.
ALTER TABLE bases
  ADD COLUMN raid_check_at timestamptz NOT NULL DEFAULT now() + interval '3 days',
  ADD COLUMN guards integer NOT NULL DEFAULT 0 CHECK (guards BETWEEN 0 AND 100),
  ADD COLUMN guards_until timestamptz;
--> statement-breakpoint
CREATE TABLE base_raids (
  id uuid PRIMARY KEY,
  base_id uuid NOT NULL REFERENCES bases(id) ON DELETE CASCADE,
  strength integer NOT NULL CHECK (strength > 0),
  status text NOT NULL DEFAULT 'announced' CHECK (status IN ('announced', 'won', 'lost')),
  announced_at timestamptz NOT NULL,
  strikes_at timestamptz NOT NULL CHECK (strikes_at > announced_at),
  -- Strength of the defenders and the stolen goods.
  outcome jsonb,
  CHECK ((status = 'announced') = (outcome IS NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX base_raids_open_idx ON base_raids(base_id) WHERE status = 'announced';
--> statement-breakpoint
CREATE INDEX base_raids_base_idx ON base_raids(base_id, strikes_at DESC);
--> statement-breakpoint
-- How a crew reacts to announced raids. It belongs to the crew, whoever has written it.
CREATE TABLE crew_defense_rules (
  crew_id uuid PRIMARY KEY REFERENCES crews(id) ON DELETE CASCADE,
  respond text NOT NULL CHECK (respond IN ('never', 'needed', 'always')),
  max_cost_minor_units bigint NOT NULL CHECK (max_cost_minor_units >= 0),
  guards integer NOT NULL CHECK (guards BETWEEN 0 AND 100)
);
--> statement-breakpoint
ALTER TABLE crew_fleets ADD COLUMN defends boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE crew_operations DROP CONSTRAINT crew_operations_kind_check;
--> statement-breakpoint
ALTER TABLE crew_operations ADD CONSTRAINT crew_operations_kind_check
  CHECK (kind IN ('expedition', 'strike', 'defense'));
--> statement-breakpoint
ALTER TABLE crew_operations
  ADD COLUMN raid_id uuid REFERENCES base_raids(id) ON DELETE SET NULL;
--> statement-breakpoint
CREATE INDEX crew_operations_raid_idx ON crew_operations(raid_id) WHERE raid_id IS NOT NULL;
--> statement-breakpoint
CREATE TRIGGER crew_defense_rules_live AFTER INSERT OR UPDATE OR DELETE ON crew_defense_rules
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();

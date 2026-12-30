-- Research, staff and projects of crews. All costs come from the treasury.
CREATE TABLE crew_research (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  technology text NOT NULL,
  level integer NOT NULL CHECK (level > 0),
  -- The laboratory in use. It is needed until the research is finished.
  base_id uuid REFERENCES bases(id) ON DELETE SET NULL,
  cost_minor_units bigint NOT NULL CHECK (cost_minor_units >= 0),
  started_at timestamptz NOT NULL,
  finishes_at timestamptz NOT NULL CHECK (finishes_at >= started_at),
  completed boolean NOT NULL DEFAULT false,
  UNIQUE (crew_id, technology, level)
);
--> statement-breakpoint
CREATE INDEX crew_research_due_idx ON crew_research(finishes_at) WHERE NOT completed;
--> statement-breakpoint
CREATE TABLE crew_projects (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  kind text NOT NULL,
  level integer NOT NULL CHECK (level > 0),
  -- Empty after this member has left. The project then belongs to the whole crew.
  manager_id uuid,
  cost_minor_units bigint NOT NULL CHECK (cost_minor_units >= 0),
  created_at timestamptz NOT NULL,
  -- Construction begins with the last delivery.
  started_at timestamptz,
  finishes_at timestamptz CHECK (finishes_at >= started_at),
  completed boolean NOT NULL DEFAULT false,
  UNIQUE (crew_id, kind, level),
  CHECK ((started_at IS NULL) = (finishes_at IS NULL)),
  CHECK (NOT completed OR finishes_at IS NOT NULL),
  FOREIGN KEY (crew_id, manager_id) REFERENCES crew_members(crew_id, player_id)
    ON DELETE SET NULL (manager_id)
);
--> statement-breakpoint
CREATE INDEX crew_projects_due_idx ON crew_projects(finishes_at) WHERE NOT completed;
--> statement-breakpoint
CREATE TABLE crew_project_tasks (
  project_id uuid NOT NULL REFERENCES crew_projects(id) ON DELETE CASCADE,
  crew_id uuid NOT NULL,
  item_id text NOT NULL,
  required integer NOT NULL CHECK (required > 0),
  delivered integer NOT NULL DEFAULT 0 CHECK (delivered BETWEEN 0 AND required),
  assignee_id uuid,
  PRIMARY KEY (project_id, item_id),
  FOREIGN KEY (crew_id, assignee_id) REFERENCES crew_members(crew_id, player_id)
    ON DELETE SET NULL (assignee_id)
);
--> statement-breakpoint
CREATE TABLE crew_staff (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  role text NOT NULL,
  name text NOT NULL,
  hired_at timestamptz NOT NULL,
  base_id uuid REFERENCES bases(id) ON DELETE SET NULL,
  ship_id text REFERENCES crew_ships(ship_id) ON DELETE SET NULL,
  project_id uuid REFERENCES crew_projects(id) ON DELETE SET NULL,
  CHECK (num_nonnulls(base_id, ship_id, project_id) <= 1)
);
--> statement-breakpoint
CREATE INDEX crew_staff_crew_idx ON crew_staff(crew_id);
--> statement-breakpoint
ALTER TABLE crews
  -- Next time that salaries are due.
  ADD COLUMN payroll_at timestamptz NOT NULL DEFAULT now(),
  -- Staff that could not be paid does not work.
  ADD COLUMN staff_resting boolean NOT NULL DEFAULT false,
  ADD COLUMN finance_warned boolean NOT NULL DEFAULT false;
--> statement-breakpoint
CREATE INDEX crews_payroll_idx ON crews(payroll_at);
--> statement-breakpoint
ALTER TABLE crew_positions ADD COLUMN research_limit_minor_units bigint NOT NULL DEFAULT 0
  CHECK (research_limit_minor_units >= 0);
--> statement-breakpoint
-- Salaries are paid by nobody in particular.
ALTER TABLE crew_transactions ALTER COLUMN player_id DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_kind_check;
--> statement-breakpoint
ALTER TABLE crew_transactions ADD CONSTRAINT crew_transactions_kind_check
  CHECK (kind IN ('cash', 'storage', 'base', 'ship', 'research', 'staff', 'project'));
--> statement-breakpoint
ALTER TABLE crew_transactions ADD CONSTRAINT crew_transactions_player_check
  CHECK (player_id IS NOT NULL OR kind = 'staff');
--> statement-breakpoint
ALTER TABLE crew_settlements
  ADD COLUMN projects_minor_units bigint NOT NULL DEFAULT 0 CHECK (projects_minor_units >= 0);
--> statement-breakpoint
ALTER TABLE base_modules DROP CONSTRAINT base_modules_kind_check;
--> statement-breakpoint
ALTER TABLE base_modules ADD CONSTRAINT base_modules_kind_check
  CHECK (kind IN ('core', 'storage', 'extractor', 'factory', 'lab'));
--> statement-breakpoint
CREATE TRIGGER crew_research_live AFTER INSERT OR UPDATE OR DELETE ON crew_research
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_projects_live AFTER INSERT OR UPDATE OR DELETE ON crew_projects
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_project_tasks_live AFTER INSERT OR UPDATE OR DELETE ON crew_project_tasks
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_staff_live AFTER INSERT OR UPDATE OR DELETE ON crew_staff
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();

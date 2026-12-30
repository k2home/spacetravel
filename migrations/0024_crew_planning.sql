-- Rows that belong to a member disappear with the membership.
CREATE TABLE crew_tasks (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  creator_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  assignee_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  due_at timestamptz,
  reminded boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('offered', 'open', 'done', 'declined')),
  changed_at timestamptz NOT NULL,
  FOREIGN KEY (crew_id, assignee_id) REFERENCES crew_members(crew_id, player_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX crew_tasks_crew_idx ON crew_tasks(crew_id, assignee_id);
--> statement-breakpoint
CREATE INDEX crew_tasks_due_idx ON crew_tasks(due_at) WHERE status = 'open' AND NOT reminded;
--> statement-breakpoint
CREATE TABLE crew_events (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  starts_at timestamptz NOT NULL,
  reminded boolean NOT NULL DEFAULT false,
  UNIQUE (crew_id, id)
);
--> statement-breakpoint
CREATE INDEX crew_events_crew_idx ON crew_events(crew_id, starts_at);
--> statement-breakpoint
CREATE INDEX crew_events_due_idx ON crew_events(starts_at) WHERE NOT reminded;
--> statement-breakpoint
CREATE TABLE crew_event_answers (
  event_id uuid NOT NULL,
  crew_id uuid NOT NULL,
  player_id uuid NOT NULL,
  attending boolean NOT NULL,
  PRIMARY KEY (event_id, player_id),
  FOREIGN KEY (crew_id, event_id) REFERENCES crew_events(crew_id, id) ON DELETE CASCADE,
  FOREIGN KEY (crew_id, player_id) REFERENCES crew_members(crew_id, player_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE crew_polls (
  id uuid PRIMARY KEY,
  crew_id uuid NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  creator_name text NOT NULL,
  question text NOT NULL CHECK (length(question) BETWEEN 1 AND 200),
  options text[] NOT NULL CHECK (cardinality(options) BETWEEN 2 AND 6),
  -- Ranks and roles that may vote. Empty means all members.
  position_ids uuid[] NOT NULL DEFAULT '{}',
  majority text NOT NULL CHECK (majority IN ('relative', 'absolute', 'two_thirds')),
  secret boolean NOT NULL,
  ends_at timestamptz NOT NULL,
  -- Set when the poll closes, so the outcome does not change with the members.
  tally integer[],
  eligible integer,
  winner integer,
  UNIQUE (crew_id, id)
);
--> statement-breakpoint
CREATE INDEX crew_polls_crew_idx ON crew_polls(crew_id, ends_at DESC);
--> statement-breakpoint
CREATE INDEX crew_polls_due_idx ON crew_polls(ends_at) WHERE tally IS NULL;
--> statement-breakpoint
CREATE TABLE crew_votes (
  poll_id uuid NOT NULL,
  crew_id uuid NOT NULL,
  player_id uuid NOT NULL,
  choice integer NOT NULL CHECK (choice >= 0),
  PRIMARY KEY (poll_id, player_id),
  FOREIGN KEY (crew_id, poll_id) REFERENCES crew_polls(crew_id, id) ON DELETE CASCADE,
  FOREIGN KEY (crew_id, player_id) REFERENCES crew_members(crew_id, player_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE TABLE crew_deputies (
  player_id uuid PRIMARY KEY,
  crew_id uuid NOT NULL,
  rights text[] NOT NULL CHECK (cardinality(rights) > 0),
  ends_at timestamptz NOT NULL,
  FOREIGN KEY (crew_id, player_id) REFERENCES crew_members(crew_id, player_id) ON DELETE CASCADE
);
--> statement-breakpoint
CREATE FUNCTION live_crew_planning() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM live_notify('crew', 'crew', OLD.crew_id::text);
  ELSE
    PERFORM live_notify('crew', 'crew', NEW.crew_id::text);
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER crew_tasks_live AFTER INSERT OR UPDATE OR DELETE ON crew_tasks
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_events_live AFTER INSERT OR UPDATE OR DELETE ON crew_events
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_event_answers_live AFTER INSERT OR UPDATE OR DELETE ON crew_event_answers
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_polls_live AFTER INSERT OR UPDATE OR DELETE ON crew_polls
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_votes_live AFTER INSERT OR UPDATE OR DELETE ON crew_votes
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();
--> statement-breakpoint
CREATE TRIGGER crew_deputies_live AFTER INSERT OR UPDATE OR DELETE ON crew_deputies
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();

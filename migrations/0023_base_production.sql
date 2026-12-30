ALTER TABLE base_modules DROP CONSTRAINT base_modules_kind_check;
--> statement-breakpoint
ALTER TABLE base_modules ADD CONSTRAINT base_modules_kind_check
  CHECK (kind IN ('core', 'storage', 'extractor', 'factory'));
--> statement-breakpoint
CREATE TABLE base_jobs (
  id uuid PRIMARY KEY,
  base_id uuid NOT NULL REFERENCES bases(id) ON DELETE CASCADE,
  recipe_id text NOT NULL,
  item_id text NOT NULL,
  runs integer NOT NULL CHECK (runs > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  delivered integer NOT NULL DEFAULT 0 CHECK (delivered BETWEEN 0 AND quantity),
  started_at timestamptz NOT NULL,
  finishes_at timestamptz NOT NULL CHECK (finishes_at >= started_at)
);
--> statement-breakpoint
CREATE INDEX base_jobs_base_idx ON base_jobs(base_id) WHERE delivered < quantity;
--> statement-breakpoint
CREATE INDEX base_jobs_due_idx ON base_jobs(finishes_at) WHERE delivered < quantity;

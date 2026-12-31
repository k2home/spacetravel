-- Due work that failed unexpectedly. It waits for its next attempt and keeps nothing else waiting.
CREATE TABLE failed_work (
  job text NOT NULL,
  item_id text NOT NULL,
  attempts integer NOT NULL DEFAULT 1 CHECK (attempts > 0),
  details jsonb NOT NULL,
  first_failed_at timestamptz NOT NULL DEFAULT now(),
  last_failed_at timestamptz NOT NULL DEFAULT now(),
  -- Null after the last automatic attempt.
  retry_at timestamptz,
  PRIMARY KEY (job, item_id)
);

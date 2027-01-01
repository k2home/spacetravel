-- Which events reach a player outside of the game, and how far that has been done.
CREATE TABLE alert_settings (
  account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  language text NOT NULL CHECK (language IN ('de', 'en')),
  push_kinds text[] NOT NULL DEFAULT '{}',
  mail_kinds text[] NOT NULL DEFAULT '{}',
  push_event_id bigint NOT NULL DEFAULT 0,
  mail_event_id bigint NOT NULL DEFAULT 0,
  mailed_at timestamptz,
  code_hash text,
  code_sent_at timestamptz,
  code_attempts integer NOT NULL DEFAULT 0
);
--> statement-breakpoint
-- A browser that receives messages. It belongs to the session, so signing out ends it.
CREATE TABLE push_subscriptions (
  endpoint text PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  session_id uuid NOT NULL REFERENCES account_sessions(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX push_subscriptions_account_idx ON push_subscriptions (account_id);
--> statement-breakpoint
-- The key with which this server identifies itself to the push services of the browsers.
CREATE TABLE push_keys (
  id integer PRIMARY KEY CHECK (id = 1),
  private_key text NOT NULL
);

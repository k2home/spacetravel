CREATE TABLE IF NOT EXISTS account_notification_state (
 account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
 last_seen_event_id bigint NOT NULL DEFAULT 0 CHECK(last_seen_event_id >= 0),
 updated_at timestamptz NOT NULL DEFAULT now()
);

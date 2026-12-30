CREATE TABLE player_profiles (
  account_id uuid PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  avatar text NOT NULL,
  hide_online boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE TABLE friendships (
  requester_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  addressee_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  requested_at timestamptz NOT NULL,
  accepted_at timestamptz,
  PRIMARY KEY (requester_id, addressee_id),
  CHECK (requester_id <> addressee_id)
);
--> statement-breakpoint
CREATE UNIQUE INDEX friendships_pair_uq
  ON friendships (least(requester_id, addressee_id), greatest(requester_id, addressee_id));
--> statement-breakpoint
CREATE INDEX friendships_addressee_idx ON friendships(addressee_id);
--> statement-breakpoint
CREATE TABLE player_blocks (
  blocker_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  blocked_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  blocked_at timestamptz NOT NULL,
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);
--> statement-breakpoint
CREATE TABLE chat_messages (
  id uuid PRIMARY KEY,
  position bigserial NOT NULL UNIQUE,
  sender_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  recipient_id uuid REFERENCES accounts(id) ON DELETE CASCADE,
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 500),
  sent_at timestamptz NOT NULL,
  read_at timestamptz,
  expires_at timestamptz NOT NULL CHECK (expires_at > sent_at)
);
--> statement-breakpoint
CREATE INDEX chat_messages_global_idx ON chat_messages(position) WHERE recipient_id IS NULL;
--> statement-breakpoint
CREATE INDEX chat_messages_recipient_idx ON chat_messages(recipient_id, sender_id, position);
--> statement-breakpoint
CREATE INDEX chat_messages_sender_idx ON chat_messages(sender_id, sent_at);
--> statement-breakpoint
CREATE INDEX chat_messages_expiry_idx ON chat_messages(expires_at);

CREATE TABLE IF NOT EXISTS accounts (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  player_name text NOT NULL,
  password_hash text NOT NULL,
  status text NOT NULL CHECK (status IN ('active', 'suspended', 'disabled')),
  totp_secret_encrypted text,
  totp_enabled_at timestamptz,
  last_totp_step bigint,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  email_verified_at timestamptz,
  CHECK (length(email) BETWEEN 3 AND 254),
  CHECK (length(player_name) BETWEEN 3 AND 24),
  CHECK ((totp_enabled_at IS NULL) OR (totp_secret_encrypted IS NOT NULL))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS accounts_email_lower_uq ON accounts (lower(email));
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS accounts_player_name_lower_uq ON accounts (lower(player_name));
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS account_roles (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('player', 'moderator', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, role)
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS account_invites (
  id uuid PRIMARY KEY,
  email text NOT NULL,
  role text NOT NULL CHECK (role IN ('player', 'moderator', 'admin')),
  token_hash text NOT NULL UNIQUE,
  created_by uuid NOT NULL REFERENCES accounts(id),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  CHECK (expires_at > created_at)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_invites_email_idx ON account_invites (lower(email)) WHERE used_at IS NULL AND revoked_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS account_sessions (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  csrf_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  CHECK (expires_at > created_at),
  CHECK (last_seen_at >= created_at)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_sessions_account_idx ON account_sessions (account_id, last_seen_at DESC) WHERE revoked_at IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS account_sessions_expiry_idx ON account_sessions (expires_at) WHERE revoked_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id uuid PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  CHECK (expires_at > created_at)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS password_reset_account_idx ON password_reset_tokens (account_id) WHERE used_at IS NULL;
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS account_recovery_codes (
  account_id uuid NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  code_hash text NOT NULL,
  created_at timestamptz NOT NULL,
  used_at timestamptz,
  PRIMARY KEY (account_id, code_hash)
);

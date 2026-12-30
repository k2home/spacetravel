CREATE TABLE currencies (
  currency_code text PRIMARY KEY CHECK (currency_code ~ '^[A-Z0-9][A-Z0-9._-]{2,15}$'),
  display_name text NOT NULL CHECK (length(trim(display_name)) BETWEEN 1 AND 64),
  currency_kind text NOT NULL CHECK (currency_kind IN ('galactic', 'regional', 'faction')),
  scope_id text,
  fraction_digits smallint NOT NULL DEFAULT 2 CHECK (fraction_digits BETWEEN 0 AND 6),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (
    (currency_kind = 'galactic' AND scope_id IS NULL) OR
    (currency_kind IN ('regional', 'faction') AND scope_id IS NOT NULL AND length(trim(scope_id)) BETWEEN 1 AND 128)
  )
);
--> statement-breakpoint
CREATE UNIQUE INDEX currencies_single_galactic_uq ON currencies(currency_kind)
  WHERE currency_kind = 'galactic';
--> statement-breakpoint
CREATE TABLE currency_accounts (
  id uuid PRIMARY KEY,
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'crew', 'faction', 'npc', 'system', 'treasury')),
  owner_id text NOT NULL CHECK (length(trim(owner_id)) BETWEEN 1 AND 128),
  currency_code text NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
  balance_minor_units bigint NOT NULL DEFAULT 0 CHECK (balance_minor_units >= 0),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(owner_type, owner_id, currency_code),
  UNIQUE(id, currency_code)
);
--> statement-breakpoint
CREATE INDEX currency_accounts_owner_idx ON currency_accounts(owner_type, owner_id);
--> statement-breakpoint
CREATE TABLE money_operations (
  idempotency_key text PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  fingerprint text NOT NULL CHECK (length(fingerprint) = 64),
  action text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('player', 'crew', 'system')),
  actor_id text NOT NULL CHECK (length(trim(actor_id)) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE money_ledger_entries (
  id bigserial PRIMARY KEY,
  operation_key text NOT NULL REFERENCES money_operations(idempotency_key) ON DELETE RESTRICT,
  account_id uuid NOT NULL,
  currency_code text NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('debit', 'credit')),
  amount_minor_units bigint NOT NULL CHECK (amount_minor_units > 0),
  balance_after_minor_units bigint NOT NULL CHECK (balance_after_minor_units >= 0),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (account_id, currency_code)
    REFERENCES currency_accounts(id, currency_code) ON DELETE RESTRICT,
  UNIQUE(operation_key, account_id)
);
--> statement-breakpoint
CREATE INDEX money_ledger_account_time_idx ON money_ledger_entries(account_id, occurred_at DESC, id DESC);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_money_ledger_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'money ledger is append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER money_ledger_entries_append_only
BEFORE UPDATE OR DELETE ON money_ledger_entries
FOR EACH ROW EXECUTE FUNCTION reject_money_ledger_mutation();
--> statement-breakpoint
CREATE OR REPLACE FUNCTION assert_money_operation_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT currency_code
    FROM money_ledger_entries
    WHERE operation_key = NEW.operation_key
    GROUP BY currency_code
    HAVING COUNT(*) < 2 OR
      SUM(CASE WHEN entry_type = 'credit' THEN amount_minor_units ELSE -amount_minor_units END) <> 0
  ) THEN
    RAISE EXCEPTION 'money operation is not balanced' USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END;
$$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER money_ledger_entries_balanced
AFTER INSERT ON money_ledger_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION assert_money_operation_balanced();
--> statement-breakpoint
CREATE TABLE currency_exchange_rates (
  source_currency_code text NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
  target_currency_code text NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
  numerator bigint NOT NULL CHECK (numerator > 0),
  denominator bigint NOT NULL CHECK (denominator > 0),
  effective_from timestamptz NOT NULL,
  created_by text NOT NULL CHECK (length(trim(created_by)) BETWEEN 1 AND 128),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(source_currency_code, target_currency_code, effective_from),
  CHECK (source_currency_code <> target_currency_code)
);
--> statement-breakpoint
CREATE INDEX currency_exchange_rates_lookup_idx
  ON currency_exchange_rates(source_currency_code, target_currency_code, effective_from DESC);
--> statement-breakpoint
CREATE TRIGGER currency_exchange_rates_append_only
BEFORE UPDATE OR DELETE ON currency_exchange_rates
FOR EACH ROW EXECUTE FUNCTION reject_money_ledger_mutation();

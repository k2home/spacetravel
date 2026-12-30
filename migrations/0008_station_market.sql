CREATE TABLE market_shops (
  id uuid PRIMARY KEY,
  station_id uuid NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'crew')),
  owner_id text NOT NULL CHECK (length(trim(owner_id)) BETWEEN 1 AND 128),
  shop_name text NOT NULL CHECK (length(trim(shop_name)) BETWEEN 1 AND 64),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(station_id, owner_type, owner_id, shop_name)
);
--> statement-breakpoint
CREATE INDEX market_shops_owner_idx ON market_shops(owner_type, owner_id);
--> statement-breakpoint
CREATE TABLE market_operations (
  idempotency_key text PRIMARY KEY CHECK (length(idempotency_key) BETWEEN 8 AND 80),
  fingerprint text NOT NULL CHECK (length(fingerprint) = 64),
  action text NOT NULL,
  actor_type text NOT NULL CHECK (actor_type IN ('player', 'crew')),
  actor_id text NOT NULL CHECK (length(trim(actor_id)) BETWEEN 1 AND 128),
  result jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE market_offers (
  id uuid PRIMARY KEY,
  shop_id uuid NOT NULL REFERENCES market_shops(id) ON DELETE RESTRICT,
  offer_side text NOT NULL CHECK (offer_side IN ('buy', 'sell')),
  item_id text NOT NULL,
  definition_version integer NOT NULL,
  currency_code text NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
  unit_price_minor_units bigint NOT NULL CHECK (unit_price_minor_units > 0),
  initial_quantity integer NOT NULL CHECK (initial_quantity > 0),
  remaining_quantity integer NOT NULL CHECK (remaining_quantity >= 0),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled')),
  revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY(item_id, definition_version)
    REFERENCES item_definitions(item_id, version) ON DELETE RESTRICT,
  CHECK (remaining_quantity <= initial_quantity),
  CHECK ((status = 'open' AND remaining_quantity > 0) OR
         (status IN ('closed', 'cancelled') AND remaining_quantity = 0))
);
--> statement-breakpoint
CREATE INDEX market_offers_station_idx ON market_offers(shop_id, status, created_at DESC);
--> statement-breakpoint
CREATE TABLE market_offer_escrow (
  offer_id uuid PRIMARY KEY REFERENCES market_offers(id) ON DELETE RESTRICT,
  attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
  quantity integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE TABLE market_transactions (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE REFERENCES market_operations(idempotency_key) ON DELETE RESTRICT,
  offer_id uuid NOT NULL REFERENCES market_offers(id) ON DELETE RESTRICT,
  buyer_type text NOT NULL CHECK (buyer_type IN ('player', 'crew')),
  buyer_id text NOT NULL,
  seller_type text NOT NULL CHECK (seller_type IN ('player', 'crew')),
  seller_id text NOT NULL,
  item_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  currency_code text NOT NULL REFERENCES currencies(currency_code) ON DELETE RESTRICT,
  unit_price_minor_units bigint NOT NULL CHECK (unit_price_minor_units > 0),
  total_price_minor_units bigint NOT NULL CHECK (total_price_minor_units > 0),
  occurred_at timestamptz NOT NULL DEFAULT now()
);
--> statement-breakpoint
CREATE INDEX market_transactions_offer_time_idx ON market_transactions(offer_id, occurred_at DESC);
--> statement-breakpoint
CREATE OR REPLACE FUNCTION reject_market_transaction_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'market transactions are append-only';
END;
$$;
--> statement-breakpoint
CREATE TRIGGER market_transactions_append_only
BEFORE UPDATE OR DELETE ON market_transactions
FOR EACH ROW EXECUTE FUNCTION reject_market_transaction_mutation();

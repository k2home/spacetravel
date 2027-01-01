-- Several jobs of a ship follow one another. Each starts when the one before is finished.
DROP INDEX crafting_jobs_one_running_uq;
--> statement-breakpoint
CREATE INDEX crafting_jobs_ship_running_idx ON crafting_jobs(ship_id, started_at)
  WHERE status = 'running';
--> statement-breakpoint
ALTER TABLE crafting_jobs
  -- What the job took from the hold. Unknown for older jobs, which cannot be cancelled.
  ADD COLUMN materials jsonb,
  -- Units of the wanted item, without what is left over from making its parts.
  ADD COLUMN units integer CHECK (units > 0);
--> statement-breakpoint
-- Stocks of the regions in the past, for the course of prices.
CREATE TABLE market_price_history (
  sector_x integer NOT NULL,
  sector_y integer NOT NULL,
  sector_z integer NOT NULL,
  tick bigint NOT NULL,
  stocks jsonb NOT NULL,
  PRIMARY KEY (sector_x, sector_y, sector_z, tick)
);
--> statement-breakpoint
CREATE INDEX market_price_history_tick_idx ON market_price_history(tick);
--> statement-breakpoint
-- Prices as each player saw them last. They do not change while the player is away.
CREATE TABLE trade_book (
  player_id text NOT NULL,
  station_id uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  location jsonb NOT NULL CHECK (jsonb_typeof(location) = 'object'),
  prices jsonb NOT NULL CHECK (jsonb_typeof(prices) = 'object'),
  seen_at timestamptz NOT NULL,
  PRIMARY KEY (player_id, station_id)
);
--> statement-breakpoint
-- What the goods of an owner have cost on average.
CREATE TABLE goods_costs (
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'crew')),
  owner_id text NOT NULL,
  item_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  cost_minor_units bigint NOT NULL CHECK (cost_minor_units >= 0),
  PRIMARY KEY (owner_type, owner_id, item_id)
);
--> statement-breakpoint
CREATE TABLE trade_log (
  id bigserial PRIMARY KEY,
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'crew')),
  owner_id text NOT NULL,
  side text NOT NULL CHECK (side IN ('buy', 'sell')),
  item_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  total_minor_units bigint NOT NULL CHECK (total_minor_units >= 0),
  -- Gain compared to the purchase, or null if nothing of it had been bought.
  profit_minor_units bigint,
  station_name text NOT NULL,
  occurred_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX trade_log_owner_time_idx ON trade_log(owner_type, owner_id, occurred_at DESC);
--> statement-breakpoint
CREATE INDEX trade_log_time_idx ON trade_log(occurred_at);
--> statement-breakpoint
INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES ('contract.cargo', 1, 'Versiegelte Fracht', 'commodity', 100, 1000000, 1000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Goods that one player sends with the ship of another one. Goods and money wait in escrow.
CREATE TABLE transport_contracts (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  sender_id text NOT NULL,
  courier_id text,
  ship_id text,
  origin_id uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  origin jsonb NOT NULL CHECK (jsonb_typeof(origin) = 'object'),
  target_id uuid NOT NULL REFERENCES stations(id) ON DELETE CASCADE,
  target jsonb NOT NULL CHECK (jsonb_typeof(target) = 'object'),
  item_id text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0),
  -- Sealed units in the hold of the courier.
  cargo_units integer NOT NULL CHECK (cargo_units > 0),
  reward_minor_units bigint NOT NULL CHECK (reward_minor_units > 0),
  deposit_minor_units bigint NOT NULL CHECK (deposit_minor_units >= 0),
  days integer NOT NULL CHECK (days > 0),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'accepted', 'delivered', 'collected', 'cancelled', 'lost')),
  created_at timestamptz NOT NULL,
  accepted_at timestamptz,
  due_at timestamptz,
  finished_at timestamptz,
  CHECK (origin_id <> target_id),
  CHECK (status <> 'accepted' OR (courier_id IS NOT NULL AND due_at IS NOT NULL))
);
--> statement-breakpoint
CREATE INDEX transport_contracts_open_idx ON transport_contracts(created_at) WHERE status = 'open';
--> statement-breakpoint
CREATE INDEX transport_contracts_sender_idx ON transport_contracts(sender_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX transport_contracts_courier_idx ON transport_contracts(courier_id, created_at DESC);

-- What the station keeps of a sale between players. It is part of the total price.
ALTER TABLE market_transactions ADD COLUMN fee_minor_units bigint NOT NULL DEFAULT 0
  CHECK (fee_minor_units >= 0 AND fee_minor_units <= total_price_minor_units);
--> statement-breakpoint
-- The owner id of the container joins station and player, because each player has their own part.
CREATE TABLE station_storages (
  container_id uuid PRIMARY KEY REFERENCES inventory_containers(id) ON DELETE RESTRICT,
  station_id uuid NOT NULL REFERENCES stations(id) ON DELETE RESTRICT,
  player_id text NOT NULL,
  expansions integer NOT NULL DEFAULT 0 CHECK (expansions >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (station_id, player_id)
);
--> statement-breakpoint
CREATE INDEX station_storages_player_idx ON station_storages(player_id);
--> statement-breakpoint
INSERT INTO station_services (station_id, service_type)
  SELECT id, 'storage' FROM stations WHERE operator_type = 'npc'
  ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Nothing is reserved. Both sides are checked again when the partner accepts.
CREATE TABLE direct_trades (
  id uuid PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE,
  proposer_id text NOT NULL,
  partner_id text NOT NULL,
  container_id uuid NOT NULL REFERENCES inventory_containers(id) ON DELETE CASCADE,
  system_id text NOT NULL,
  system_name text NOT NULL,
  give_item_id text,
  give_quantity integer CHECK (give_quantity > 0),
  give_minor_units bigint NOT NULL DEFAULT 0 CHECK (give_minor_units >= 0),
  want_item_id text,
  want_quantity integer CHECK (want_quantity > 0),
  want_minor_units bigint NOT NULL DEFAULT 0 CHECK (want_minor_units >= 0),
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'accepted', 'declined', 'cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  closed_at timestamptz,
  CHECK (proposer_id <> partner_id),
  CHECK ((give_item_id IS NULL) = (give_quantity IS NULL)),
  CHECK ((want_item_id IS NULL) = (want_quantity IS NULL)),
  CHECK (give_minor_units = 0 OR want_minor_units = 0),
  CHECK (give_item_id IS NOT NULL OR want_item_id IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX direct_trades_proposer_idx ON direct_trades(proposer_id, created_at DESC);
--> statement-breakpoint
CREATE INDEX direct_trades_partner_idx ON direct_trades(partner_id, created_at DESC);

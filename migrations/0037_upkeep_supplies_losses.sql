INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('consumable.repair-kit', 1, 'Reparatursatz', 'consumable', 20, 500000, 500000),
  ('consumable.fuel-cell', 1, 'Treibstoffzelle', 'consumable', 20, 500000, 500000),
  ('module.rescue-beacon', 1, 'Rettungsbake', 'equipment', 10, 1000000, 1000000),
  ('module.secure-vault', 1, 'Sicherungstresor', 'equipment', 10, 2000000, 2000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Journeys from before are free. Every later one is billed once, after it has ended.
ALTER TABLE ship_trips ADD COLUMN upkeep_due boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE ship_trips SET upkeep_due = true WHERE status IN ('running', 'paused');
--> statement-breakpoint
ALTER TABLE ship_trips ALTER COLUMN upkeep_due SET DEFAULT true;
--> statement-breakpoint
CREATE INDEX ship_trips_upkeep_idx ON ship_trips(finished_at)
  WHERE upkeep_due AND status IN ('completed', 'cancelled');
--> statement-breakpoint
CREATE TABLE ship_costs (
  trip_id uuid PRIMARY KEY REFERENCES ship_trips(id) ON DELETE CASCADE,
  ship_id text NOT NULL,
  payer_type text NOT NULL CHECK (payer_type IN ('player', 'crew')),
  payer_id uuid NOT NULL,
  amount_minor_units bigint NOT NULL CHECK (amount_minor_units >= 0),
  paid boolean NOT NULL,
  charged_at timestamptz NOT NULL
);
--> statement-breakpoint
CREATE INDEX ship_costs_payer_idx ON ship_costs(payer_type, payer_id, charged_at DESC);
--> statement-breakpoint
-- Destroyed ships can be rebuilt for a limited time.
CREATE TABLE lost_ships (
  id uuid PRIMARY KEY,
  ship_id text NOT NULL,
  player_id uuid,
  crew_id uuid REFERENCES crews(id) ON DELETE CASCADE,
  state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object'),
  system_name text NOT NULL,
  cost_minor_units bigint NOT NULL CHECK (cost_minor_units > 0),
  lost_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > lost_at),
  CHECK (num_nonnulls(player_id, crew_id) = 1)
);
--> statement-breakpoint
CREATE INDEX lost_ships_player_idx ON lost_ships(player_id);
--> statement-breakpoint
CREATE INDEX lost_ships_crew_idx ON lost_ships(crew_id);
--> statement-breakpoint
CREATE INDEX lost_ships_expiry_idx ON lost_ships(expires_at);
--> statement-breakpoint
-- What members gave from their own money. It comes back if the ship is not rebuilt.
CREATE TABLE lost_ship_payments (
  lost_ship_id uuid NOT NULL REFERENCES lost_ships(id) ON DELETE CASCADE,
  player_id uuid NOT NULL,
  amount_minor_units bigint NOT NULL CHECK (amount_minor_units > 0),
  PRIMARY KEY (lost_ship_id, player_id)
);
--> statement-breakpoint
CREATE TRIGGER lost_ships_live AFTER INSERT OR UPDATE OR DELETE ON lost_ships
  FOR EACH ROW EXECUTE FUNCTION live_crew_planning();

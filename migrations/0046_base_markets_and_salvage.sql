ALTER TABLE base_modules DROP CONSTRAINT base_modules_kind_check;
--> statement-breakpoint
ALTER TABLE base_modules ADD CONSTRAINT base_modules_kind_check
  CHECK (kind IN ('core', 'storage', 'extractor', 'factory', 'lab', 'defense', 'trade'));
--> statement-breakpoint
CREATE UNIQUE INDEX base_modules_trade_uq ON base_modules(base_id) WHERE kind = 'trade';
--> statement-breakpoint
-- A trade module opens a station with its own id. However the module ends, its market closes.
-- Owners can still take back what they have left there.
CREATE FUNCTION close_base_market() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE stations SET status = 'disabled', operator_type = 'faction',
    operator_id = 'independent', updated_at = now() WHERE id = OLD.id;
  RETURN OLD;
END $$;
--> statement-breakpoint
CREATE TRIGGER base_market_closes AFTER DELETE ON base_modules
  FOR EACH ROW WHEN (OLD.kind = 'trade') EXECUTE FUNCTION close_base_market();
--> statement-breakpoint
INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES ('module.salvage-arm', 1, 'Bergungsarm', 'equipment', 10, 2000000, 2000000)
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Cargo that ships have lost and that others can recover.
CREATE TABLE lost_cargo (
  id uuid PRIMARY KEY,
  owner_type text NOT NULL CHECK (owner_type IN ('player', 'crew')),
  owner_id text NOT NULL,
  system_id text NOT NULL,
  location jsonb NOT NULL,
  goods jsonb NOT NULL CHECK (jsonb_typeof(goods) = 'array'),
  lost_at timestamptz NOT NULL,
  protected_until timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  salvager_id text,
  custody_until timestamptz,
  CHECK ((salvager_id IS NULL) = (custody_until IS NULL))
);
--> statement-breakpoint
CREATE INDEX lost_cargo_system_idx ON lost_cargo(system_id);
--> statement-breakpoint
CREATE INDEX lost_cargo_owner_idx ON lost_cargo(owner_type, owner_id);
--> statement-breakpoint
CREATE INDEX lost_cargo_expiry_idx ON lost_cargo(expires_at);

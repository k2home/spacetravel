ALTER TABLE crew_transactions
  ADD COLUMN kind text NOT NULL DEFAULT 'cash' CHECK (kind IN ('cash', 'storage'));
--> statement-breakpoint
ALTER TABLE crew_settlements
  ADD COLUMN goods_minor_units bigint NOT NULL DEFAULT 0 CHECK (goods_minor_units >= 0);
--> statement-breakpoint
INSERT INTO inventory_containers
  (id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
SELECT gen_random_uuid(), 'crew', id::text, 20000000, 20000000 FROM crews
ON CONFLICT (owner_type, owner_id) DO NOTHING;

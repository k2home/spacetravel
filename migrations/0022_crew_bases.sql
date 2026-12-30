-- The ship of this player has to stay until the claim is complete, also if the planet is for a crew.
ALTER TABLE planet_claims ADD COLUMN pilot_id text;
--> statement-breakpoint
UPDATE planet_claims SET pilot_id = owner_id;
--> statement-breakpoint
ALTER TABLE planet_claims ALTER COLUMN pilot_id SET NOT NULL;
--> statement-breakpoint
ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_kind_check;
--> statement-breakpoint
ALTER TABLE crew_transactions
  ADD CONSTRAINT crew_transactions_kind_check CHECK (kind IN ('cash', 'storage', 'base'));
--> statement-breakpoint
ALTER TABLE crew_settlements
  ADD COLUMN bases_minor_units bigint NOT NULL DEFAULT 0 CHECK (bases_minor_units >= 0);

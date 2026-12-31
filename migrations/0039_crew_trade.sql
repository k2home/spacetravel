ALTER TABLE crew_transactions DROP CONSTRAINT crew_transactions_kind_check;
--> statement-breakpoint
ALTER TABLE crew_transactions ADD CONSTRAINT crew_transactions_kind_check
  CHECK (kind IN ('cash', 'storage', 'base', 'ship', 'research', 'staff', 'project', 'trade'));

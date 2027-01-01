-- Mining without the matching module. It continues at the same pace whatever is installed later.
ALTER TABLE mining_operations ADD COLUMN bare boolean NOT NULL DEFAULT false;

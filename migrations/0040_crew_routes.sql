-- On a route the crew itself controls the ship. Its state then lies in a player state of the crew.
ALTER TABLE crew_ships ADD COLUMN autopilot boolean NOT NULL DEFAULT false;
--> statement-breakpoint
ALTER TABLE crew_ships DROP CONSTRAINT crew_ships_check;
--> statement-breakpoint
ALTER TABLE crew_ships ADD CONSTRAINT crew_ships_control_check
  CHECK (((pilot_id IS NOT NULL) OR autopilot) = (state IS NULL)
    AND NOT (pilot_id IS NOT NULL AND autopilot));

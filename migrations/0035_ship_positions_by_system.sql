CREATE INDEX ship_positions_system_idx ON ship_positions ((location->>'systemId'));

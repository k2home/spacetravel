INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('module.navigation-computer', 1, 'Navigationscomputer', 'equipment', 10, 500000, 500000),
  ('module.expedition-computer', 1, 'Expeditionsrechner', 'equipment', 10, 800000, 800000)
ON CONFLICT DO NOTHING;

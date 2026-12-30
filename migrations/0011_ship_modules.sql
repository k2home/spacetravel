INSERT INTO item_definitions
  (item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3)
VALUES
  ('module.ion-drive', 1, 'Ionenantrieb', 'equipment', 10, 2000000, 2000000),
  ('module.fusion-drive', 1, 'Fusionsantrieb', 'equipment', 10, 4000000, 4000000),
  ('module.compact-reactor', 1, 'Kompaktreaktor', 'equipment', 10, 3000000, 2000000),
  ('module.shield-booster', 1, 'Schildverstärker', 'equipment', 10, 2000000, 2000000),
  ('module.cargo-expander', 1, 'Frachtraumerweiterung', 'equipment', 10, 2000000, 3000000)
ON CONFLICT DO NOTHING;

import type { Sql } from "postgres";

interface Size {
  /** Weight and space of one unit. A cargo unit holds 1,000 of each, and the scarcer one counts. */
  readonly kilograms: number;
  readonly litres: number;
}

/** Valuable goods need more space than cheap ones, so that crates and ships of all sizes matter. */
export const itemSizeConfig: Readonly<Record<string, Size>> = {
  "resource.iron-ore": { kilograms: 100, litres: 40 },
  "resource.titanium-ore": { kilograms: 100, litres: 50 },
  "resource.water-ice": { kilograms: 50, litres: 55 },
  "resource.crystal": { kilograms: 200, litres: 200 },
  "resource.deuterium": { kilograms: 20, litres: 100 },
  "resource.helium-3": { kilograms: 10, litres: 100 },
  "component.metal-plate": { kilograms: 400, litres: 80 },
  "component.titanium-alloy": { kilograms: 400, litres: 80 },
  "component.circuit": { kilograms: 100, litres: 200 },
  "discovery.artifact": { kilograms: 500, litres: 500 },
  "consumable.repair-kit": { kilograms: 500, litres: 500 },
  "consumable.fuel-cell": { kilograms: 500, litres: 500 },
  "consumable.probe": { kilograms: 200, litres: 200 },
  "consumable.claim-beacon": { kilograms: 1_000, litres: 1_000 },
};

/** Better versions of a module are as large as the standard one. */
export const moduleSizeConfig: Readonly<Record<string, Size>> = {
  "ion-drive": { kilograms: 2_000, litres: 2_000 },
  "fusion-drive": { kilograms: 4_000, litres: 4_000 },
  "phantom-drive": { kilograms: 3_000, litres: 3_000 },
  "compact-reactor": { kilograms: 3_000, litres: 2_000 },
  "shield-booster": { kilograms: 2_000, litres: 2_000 },
  "aegis-shield": { kilograms: 3_000, litres: 3_000 },
  "cargo-expander": { kilograms: 2_000, litres: 3_000 },
  fabricator: { kilograms: 4_000, litres: 4_000 },
  "survey-scanner": { kilograms: 1_500, litres: 1_500 },
  "rescue-beacon": { kilograms: 1_000, litres: 1_000 },
  "salvage-arm": { kilograms: 2_000, litres: 2_000 },
  "secure-vault": { kilograms: 2_000, litres: 2_000 },
  "league-hold": { kilograms: 2_000, litres: 3_000 },
  "union-drive": { kilograms: 3_000, litres: 3_000 },
  "guild-reactor": { kilograms: 3_000, litres: 2_000 },
  "frontier-shield": { kilograms: 2_000, litres: 2_000 },
  "pulse-laser": { kilograms: 1_500, litres: 1_500 },
  "ion-cannon": { kilograms: 2_000, litres: 2_000 },
  railgun: { kilograms: 4_000, litres: 4_000 },
  "navigation-computer": { kilograms: 500, litres: 500 },
  "expedition-computer": { kilograms: 800, litres: 800 },
};

/**
 * Writes the sizes to the catalogue, where all storages read them. A hold may be too full
 * afterwards. Nothing gets lost then, but nothing more fits until there is room again.
 */
export async function storeItemSizes(sql: Sql): Promise<void> {
  const sizes = [
    ...Object.entries(itemSizeConfig),
    ...Object.entries(moduleSizeConfig).map(([id, size]) => ["module." + id, size] as const),
  ].map(([id, { kilograms, litres }]) => ({
    id,
    grams: Math.round(kilograms * 1_000),
    cm3: Math.round(litres * 1_000),
  }));
  await sql`UPDATE item_definitions item
    SET unit_weight_grams = size.grams, unit_volume_cm3 = size.cm3
    FROM jsonb_to_recordset(${JSON.stringify(sizes)}::text::jsonb)
      AS size(id text, grams bigint, cm3 bigint)
    WHERE (item.item_id = size.id OR item.item_id IN (size.id || '.fine', size.id || '.superior'))
      AND (item.unit_weight_grams <> size.grams OR item.unit_volume_cm3 <> size.cm3)`;
}

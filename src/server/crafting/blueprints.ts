import { createHash } from "node:crypto";
import { shipModules, type ShipModule } from "../ships/service.js";
import { recipes, type Recipe } from "./recipes.js";

export type Rarity = "rare" | "very-rare" | "unique";

export interface BlueprintRecipe extends Recipe {
  /** The item that teaches this recipe. It can be traded until somebody uses it. */
  readonly blueprintId: string;
  readonly rarity: Rarity;
}

/** Provisional balancing values (roadmap section 23). All tuning of quality is here. */
export const qualityConfig = {
  /** Chance of a better result with a common recipe, and what each level of precision adds. */
  fine: { chance: 0.08, perLevel: 0.03, highest: 0.6 },
  superior: { chance: 0.01, perLevel: 0.01, highest: 0.25 },
  /** Materials and time of a blueprint compared with the common recipe. */
  materials: { fine: 1.5, superior: 2.25 },
  /** Price at a station as a multiple of the module's price. */
  blueprintPrice: { rare: 5, "very-rare": 12, unique: 0 },
  /** Lowest reputation with the faction of the station. */
  blueprintReputation: { rare: 0, "very-rare": 100, unique: 0 },
  /** Dangerous missions and anomalies can bring a blueprint. */
  missionChance: 0.15,
  anomalyChance: 0.1,
  /** How often a found blueprint is of each kind. The others are unique. */
  found: { rare: 0.65, "very-rare": 0.25 },
} as const;

const artifact = "discovery.artifact";
const alloy = "component.titanium-alloy";
const circuit = "component.circuit";

export const specialRecipes: Readonly<Record<string, Pick<Recipe, "materials" | "seconds">>> = {
  "phantom-drive": { materials: { [alloy]: 25, [circuit]: 20, [artifact]: 2 }, seconds: 3_600 },
  "aegis-shield": { materials: { [alloy]: 20, [circuit]: 16, [artifact]: 2 }, seconds: 3_600 },
};

function blueprintRecipe(module: ShipModule): BlueprintRecipe {
  const base = {
    id: module.id,
    itemId: "module." + module.id,
    blueprintId: "blueprint." + module.id,
    output: 1,
  };
  if (module.quality === "special")
    return { ...base, ...specialRecipes[module.id]!, rarity: "unique" };
  const quality = module.quality === "superior" ? "superior" : "fine";
  const common = recipes.find((entry) => `${entry.id}.${quality}` === module.id)!;
  const factor = qualityConfig.materials[quality];
  return {
    ...base,
    rarity: quality === "superior" ? "very-rare" : "rare",
    seconds: Math.ceil(common.seconds * factor),
    materials: {
      ...Object.fromEntries(
        Object.entries(common.materials).map(([id, count]) => [id, Math.ceil(count * factor)]),
      ),
      ...(quality === "superior" ? { [artifact]: 1 } : {}),
    },
  };
}

/** Recipes that a player has to learn first. Each has its own kind of module. */
export const blueprintRecipes: readonly BlueprintRecipe[] = shipModules
  .filter((module) => module.quality !== "standard" && module.quality !== "faction")
  .map(blueprintRecipe);

/** Follows changes of the common recipes and of the quality values. */
export function refreshBlueprints(): void {
  for (const recipe of blueprintRecipes) {
    const module = shipModules.find((entry) => entry.id === recipe.id)!;
    Object.assign(recipe, blueprintRecipe(module));
  }
}

/** Chances of better results by level of precision. */
export function qualityChances(precision: number): { fine: number; superior: number } {
  const chance = ({ chance, perLevel, highest }: (typeof qualityConfig)["fine" | "superior"]) =>
    Math.min(highest, chance + precision * perLevel);
  return { fine: chance(qualityConfig.fine), superior: chance(qualityConfig.superior) };
}

/** What a common recipe yields. Only modules differ in quality. */
export function rollResults(
  recipe: Recipe,
  quantity: number,
  precision: number,
  random: () => number,
): Array<{ itemId: string; quantity: number }> {
  const improvable = blueprintRecipes.some((entry) => entry.itemId === recipe.itemId + ".fine");
  if (!improvable) return [{ itemId: recipe.itemId, quantity }];
  const chances = qualityChances(precision);
  const counts = { "": 0, ".fine": 0, ".superior": 0 };
  for (let unit = 0; unit < quantity; unit += 1) {
    const roll = random();
    const quality =
      roll < chances.superior ? ".superior" : roll < chances.superior + chances.fine ? ".fine" : "";
    counts[quality] += 1;
  }
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([suffix, count]) => ({ itemId: recipe.itemId + suffix, quantity: count }));
}

export function blueprintPrice(recipe: BlueprintRecipe): number {
  const base = shipModules.find((module) => module.id === recipe.id.replace(/\.\w+$/, ""));
  return (base?.cost ?? 0) * qualityConfig.blueprintPrice[recipe.rarity];
}

/** A few blueprints per station. They follow from its system, so every server agrees. */
export function blueprintsAt(systemId: string): BlueprintRecipe[] {
  const digest = createHash("sha256").update(`spacetravel/blueprints/v1/${systemId}`).digest();
  const pick = (rarity: Rarity, index: number) => {
    const list = blueprintRecipes.filter((entry) => entry.rarity === rarity);
    return list[digest[index]! % list.length]!;
  };
  return [...new Set([pick("rare", 0), pick("rare", 1), pick("very-rare", 2)])];
}

/** `value` between 0 and 1 decides about rarity and kind. */
export function foundBlueprint(value: number): BlueprintRecipe {
  const rare = qualityConfig.found.rare;
  const veryRare = Math.min(1, Number((rare + qualityConfig.found["very-rare"]).toFixed(9)));
  const rarity: Rarity = value < rare ? "rare" : value < veryRare ? "very-rare" : "unique";
  const [from, to] = { rare: [0, rare], "very-rare": [rare, veryRare], unique: [veryRare, 1] }[
    rarity
  ] as [number, number];
  const list = blueprintRecipes.filter((entry) => entry.rarity === rarity);
  const index = Math.floor(((value - from) / Math.max(to - from, 1e-9)) * list.length);
  return list[Math.min(list.length - 1, index)]!;
}

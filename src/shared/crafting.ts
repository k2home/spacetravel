export interface PlanRecipe {
  readonly itemId: string;
  readonly output: number;
  readonly seconds: number;
  readonly materials: Readonly<Record<string, number>>;
}

export interface CraftingPlan {
  /** What the job takes from the hold. */
  readonly materials: Readonly<Record<string, number>>;
  /** Materials that are missing in the hold. The job can start if this is empty. */
  readonly missing: Readonly<Record<string, number>>;
  /** Parts that are made first, in units. */
  readonly parts: Readonly<Record<string, number>>;
  /** Parts that nobody needs, because one run yields several. */
  readonly leftovers: Readonly<Record<string, number>>;
  readonly seconds: number;
}

/**
 * Works out what a job needs. Parts that are missing in the hold are made from their own
 * materials first, as far as `partRecipes` has a recipe for them.
 */
export function planCrafting(
  recipe: PlanRecipe,
  runs: number,
  hold: Readonly<Record<string, number>>,
  partRecipes: readonly PlanRecipe[],
): CraftingPlan {
  const free: Record<string, number> = { ...hold };
  const spare: Record<string, number> = {};
  const materials: Record<string, number> = {};
  const missing: Record<string, number> = {};
  const parts: Record<string, number> = {};
  let seconds = 0;
  const add = (list: Record<string, number>, id: string, count: number) => {
    if (count > 0) list[id] = (list[id] ?? 0) + count;
  };
  const make = (current: PlanRecipe, times: number, above: readonly string[]) => {
    seconds += current.seconds * times;
    for (const [id, each] of Object.entries(current.materials)) {
      let needed = each * times;
      const reused = Math.min(needed, spare[id] ?? 0);
      if (reused > 0) spare[id] = spare[id]! - reused;
      needed -= reused;
      const taken = Math.min(needed, free[id] ?? 0);
      if (taken > 0) free[id] = free[id]! - taken;
      add(materials, id, taken);
      needed -= taken;
      if (needed === 0) continue;
      const part = above.includes(id)
        ? undefined
        : partRecipes.find((entry) => entry.itemId === id);
      if (!part) {
        add(missing, id, needed);
        continue;
      }
      const partRuns = Math.ceil(needed / part.output);
      make(part, partRuns, [...above, id]);
      add(parts, id, partRuns * part.output);
      add(spare, id, partRuns * part.output - needed);
    }
  };
  make(recipe, runs, [recipe.itemId]);
  const leftovers = Object.fromEntries(Object.entries(spare).filter(([, count]) => count > 0));
  return { materials, missing, parts, leftovers, seconds };
}

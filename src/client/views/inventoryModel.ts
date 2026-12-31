export function capacityPercent(used: number, capacity: number): number {
  if (!Number.isFinite(used) || !Number.isFinite(capacity) || capacity <= 0) return 0;
  return Math.min(100, Math.max(0, (used / capacity) * 100));
}

export interface StoredStack {
  readonly id: string;
  readonly itemId: string;
  readonly name: string;
  readonly category: string;
  readonly quantity: number;
  readonly unitWeightGrams: number;
  readonly unitVolumeCm3: number;
}

export interface StorageContainer {
  readonly id: string;
  readonly capacityWeightGrams: number;
  readonly capacityVolumeCm3: number;
  readonly usedWeightGrams: number;
  readonly usedVolumeCm3: number;
}

export type StackOrder = "name" | "quantity" | "weight";

/** Largest quantity that fits; only a hint, because the server checks capacity again. */
export function fittingQuantity(
  stack: Pick<StoredStack, "quantity" | "unitWeightGrams" | "unitVolumeCm3">,
  target: StorageContainer,
): number {
  const byWeight =
    stack.unitWeightGrams > 0
      ? Math.floor((target.capacityWeightGrams - target.usedWeightGrams) / stack.unitWeightGrams)
      : stack.quantity;
  const byVolume =
    stack.unitVolumeCm3 > 0
      ? Math.floor((target.capacityVolumeCm3 - target.usedVolumeCm3) / stack.unitVolumeCm3)
      : stack.quantity;
  return Math.max(0, Math.min(stack.quantity, byWeight, byVolume));
}

/** Moves as many of the chosen stacks as fit, one after the other. */
export function planMoves<T extends StoredStack>(
  stacks: readonly T[],
  target: StorageContainer,
): Array<{ stack: T; quantity: number }> {
  let { usedWeightGrams, usedVolumeCm3 } = target;
  return stacks.flatMap((stack) => {
    const quantity = fittingQuantity(stack, { ...target, usedWeightGrams, usedVolumeCm3 });
    if (quantity === 0) return [];
    usedWeightGrams += quantity * stack.unitWeightGrams;
    usedVolumeCm3 += quantity * stack.unitVolumeCm3;
    return [{ stack, quantity }];
  });
}

export function visibleStacks<T extends StoredStack>(
  stacks: readonly T[],
  options: { readonly search: string; readonly category: string; readonly order: StackOrder },
): T[] {
  const search = options.search.trim().toLocaleLowerCase();
  return stacks
    .filter(
      (stack) =>
        (!options.category || stack.category === options.category) &&
        stack.name.toLocaleLowerCase().includes(search),
    )
    .sort((left, right) => {
      const difference =
        options.order === "quantity"
          ? right.quantity - left.quantity
          : options.order === "weight"
            ? right.quantity * right.unitWeightGrams - left.quantity * left.unitWeightGrams
            : 0;
      return difference || left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
    });
}

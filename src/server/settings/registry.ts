import { refreshBlueprints } from "../crafting/blueprints.js";
import { refreshStationPrices } from "../market/trade.js";
import { travelConfig } from "../navigation/space.js";
import { refreshPersonalTechnologies } from "../research/network.js";
import { refreshShipModules } from "../ships/service.js";
import { ascending, categories, hidden, type Field } from "./catalog.js";
import { terms, type Words } from "./terms.js";
import { units, type Unit } from "./units.js";

/** One number of the game that administrators can change. */
export interface Setting {
  readonly key: string;
  readonly categoryId: string;
  readonly groupId: string;
  readonly label: Words;
  /** Tells several values with the same label apart. */
  readonly parts: readonly Words[];
  readonly unit: Unit;
  readonly min: number;
  readonly max: number;
  readonly standard: number;
  /** Where the game reads the value. */
  readonly target: Record<string, unknown>;
  readonly property: string;
}

const isNumeric = (value: unknown): value is number | string =>
  typeof value === "number" || (typeof value === "string" && /^\d+$/.test(value));

interface Leaf {
  readonly path: readonly string[];
  readonly target: Record<string, unknown>;
}

function leaves(source: object, path: readonly string[] = []): Leaf[] {
  return Object.entries(source).flatMap(([name, value]): Leaf[] => {
    const here = [...path, name];
    if (isNumeric(value)) return [{ path: here, target: source as Record<string, unknown> }];
    return typeof value === "object" && value !== null ? leaves(value as object, here) : [];
  });
}

/** The wildcards of a pattern, or null if the path does not match. */
function match(pattern: string, path: readonly string[]): string[] | null {
  const steps = pattern.split("/");
  const open = steps[steps.length - 1] === "**";
  if (open ? path.length < steps.length : path.length !== steps.length) return null;
  const names: string[] = [];
  for (const [index, name] of path.entries()) {
    const step = steps[Math.min(index, steps.length - 1)]!;
    if (step === "*" || step === "**") names.push(name);
    else if (step !== name) return null;
  }
  return names;
}

/** The field with the fewest wildcards describes a value best. */
function fieldOf(fields: readonly Field[], path: readonly string[]) {
  return fields
    .flatMap((field, index) => {
      const names = match(field[0], path);
      return names ? [{ field, index, names }] : [];
    })
    .sort((left, right) => left.names.length - right.names.length)[0];
}

function lowest(unit: Unit, standard: number): number {
  if (unit.min !== undefined) return unit.min;
  // Zero prices and durations have never been possible, so the game does not expect them.
  if (standard === 0) return 0;
  return unit.whole ? 1 : 0.001;
}

export const settings: readonly Setting[] = categories.flatMap((category) =>
  category.groups.flatMap((group) =>
    leaves(group.source)
      .flatMap(({ path, target }) => {
        const key = [group.id, ...path].join("/");
        const found = fieldOf(group.fields, path);
        if (!found || hidden.includes(key)) return [];
        const [, label, unitName, limits] = found.field;
        const unit: Unit = units[unitName];
        const property = path[path.length - 1]!;
        const standard = Number(target[property]);
        const setting: Setting = {
          key,
          categoryId: category.id,
          groupId: group.id,
          label,
          parts: found.names.map((name) => terms[name] ?? [name, name]),
          unit,
          min: limits?.min ?? lowest(unit, standard),
          max: limits?.max ?? unit.max,
          standard,
          target,
          property,
        };
        return [{ setting, index: found.index }];
      })
      .sort((left, right) => left.index - right.index)
      .map(({ setting }) => setting),
  ),
);

const byKey = new Map(settings.map((setting) => [setting.key, setting]));

export const settingOf = (key: string): Setting | undefined => byKey.get(key);

export const currentValue = ({ target, property }: Setting): number => Number(target[property]);

/** Whether a single value is possible at all. */
export function isAllowed(setting: Setting, value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= setting.min &&
    value <= setting.max &&
    (!setting.unit.whole || Number.isSafeInteger(value))
  );
}

/** Pairs of settings that would contradict each other. Changes come on top of the defaults. */
export function contradictions(changes: ReadonlyMap<string, number>): Array<[string, string]> {
  const value = (key: string) => changes.get(key) ?? byKey.get(key)!.standard;
  return ascending
    .filter(([lower, higher]) => value(lower) > value(higher))
    .map(([lower, higher]) => [lower, higher]);
}

/**
 * Puts the changed values, and the defaults for all others, where the game reads them. Everything
 * happens in one step, so no command ever sees a part of the changes.
 */
export function applySettings(changes: ReadonlyMap<string, number>): void {
  for (const setting of settings) {
    const value = changes.get(setting.key) ?? setting.standard;
    const { target, property } = setting;
    target[property] = typeof target[property] === "string" ? String(value) : value;
  }
  Object.assign(travelConfig, { maxSpeedFactor: travelConfig.speedFactors[2] });
  // The order matters: blueprints follow from modules.
  refreshStationPrices();
  refreshShipModules();
  refreshBlueprints();
  refreshPersonalTechnologies();
}

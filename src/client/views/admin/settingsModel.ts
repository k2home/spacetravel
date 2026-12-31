import type { ApiResponses } from "../../../shared/contracts.js";
import type { Language } from "../../preferences/model.js";

export type SettingCategory = ApiResponses["/api/admin/settings"]["categories"][number];
export type SettingGroup = SettingCategory["groups"][number];
export type Setting = SettingGroup["settings"][number];
/** What was typed, by key. */
export type Drafts = Readonly<Record<string, string>>;

/** Stored values can have more digits than anybody wants to read. */
export const shown = (setting: Pick<Setting, "scale">, value: number): string =>
  String(Number((value / setting.scale).toFixed(4)));

/** The value to store, or null if the text is no possible value. */
export function parseDraft(setting: Setting, text: string): number | null {
  const typed = Number(text.trim().replace(",", "."));
  if (text.trim() === "" || !Number.isFinite(typed)) return null;
  let value = Number((typed * setting.scale).toPrecision(12));
  if (setting.whole) {
    const whole = Math.round(value);
    if (Math.abs(whole - value) > 1e-6) return null;
    value = whole;
  }
  return value >= setting.min && value <= setting.max ? value : null;
}

/** Whether a draft differs from what the game uses now. */
export const isDraft = (setting: Setting, drafts: Drafts): boolean => {
  const text = drafts[setting.key];
  return text !== undefined && text !== shown(setting, setting.value);
};

/** New values by key for the server, null for the default. Undefined if a draft is impossible. */
export function changesOf(
  settings: readonly Setting[],
  drafts: Drafts,
): Record<string, number | null> | undefined {
  const changes: Record<string, number | null> = {};
  for (const setting of settings) {
    if (!isDraft(setting, drafts)) continue;
    const text = drafts[setting.key]!;
    const value = parseDraft(setting, text);
    const standard = text === shown(setting, setting.standard);
    if (value === null && !standard) return undefined;
    changes[setting.key] = standard ? null : value;
  }
  return changes;
}

export interface Tile {
  readonly title: string | null;
  readonly settings: ReadonlyArray<{ readonly setting: Setting; readonly caption: string }>;
}

/** Every thing gets its own tile. Other groups put values with the same label next to each other. */
export function tilesOf(group: SettingGroup, language: Language): Tile[] {
  const tiles = new Map<string, Array<{ setting: Setting; caption: string }>>();
  for (const setting of group.settings) {
    const parts = setting.parts.map((part) => part[language]);
    const title = group.things ? (parts.shift() ?? "") : "";
    const entries = tiles.get(title) ?? [];
    entries.push({ setting, caption: [setting.label[language], ...parts].join(" · ") });
    tiles.set(title, entries);
  }
  return [...tiles].map(([title, settings]) => ({ title: title || null, settings }));
}

export const fullName = (group: SettingGroup, setting: Setting, language: Language): string =>
  [group.title, ...setting.parts, setting.label].map((words) => words[language]).join(" · ");

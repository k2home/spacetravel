import type { Sql } from "postgres";
import { systemClock } from "../clock.js";
import { AppError } from "../errors.js";
import { log } from "../logger.js";
import { priceLimits } from "../../shared/pricing.js";
import { storeItemSizes } from "../inventory/sizes.js";
import { recordWithin } from "../persistence/audit.js";
import { combatConfig } from "../combat/rules.js";
import { developmentConfig } from "../crews/technology.js";
import { travelConfig } from "../navigation/space.js";
import { researchConfig } from "../research/network.js";
import { supplyConfig } from "../ships/supplies.js";
import { socialConfig } from "../social/service.js";
import { categories } from "./catalog.js";
import {
  applySettings,
  contradictions,
  currentValue,
  isAllowed,
  settingOf,
  settings,
  type Setting,
} from "./registry.js";
import type { Words } from "./terms.js";

const words = ([de, en]: Words) => ({ de, en });

/**
 * Values of the game that administrators have changed. Only differences from the defaults are
 * stored, so an update can still improve all others.
 */
export class SettingsService {
  constructor(
    private readonly sql: Sql,
    /** Called after every change, for example to restart timers. */
    private readonly changed: () => void = () => {},
  ) {}

  /** Has to run before anything else reads the values. */
  async load(): Promise<void> {
    applySettings(usable(await this.stored(this.sql)));
    await storeItemSizes(this.sql);
    this.changed();
  }

  async overview() {
    return {
      categories: categories.map(({ id, icon, title, description, groups }) => ({
        id,
        icon,
        title: words(title),
        description: words(description),
        groups: groups.map((group) => ({
          id: group.id,
          title: words(group.title),
          things: group.things === true,
          note: group.note ? words(group.note) : null,
          settings: settings
            .filter((setting) => setting.groupId === group.id)
            .map((setting) => ({
              key: setting.key,
              label: words(setting.label),
              parts: setting.parts.map(words),
              suffix: words(setting.unit.suffix),
              scale: setting.unit.scale,
              whole: setting.unit.whole,
              min: setting.min,
              max: setting.max,
              value: currentValue(setting),
              standard: setting.standard,
            })),
        })),
      })),
    };
  }

  /** What the client needs to explain prices and effects to players. */
  rules() {
    return {
      priceLimits: { ...priceLimits },
      speedFactors: [...travelConfig.speedFactors],
      supplyCredits: { ...supplyConfig.credits },
      maxSupplies: supplyConfig.maxStock,
      technologyBonus: developmentConfig.technologyBonus,
      staffBonus: developmentConfig.staffBonus,
      maxStaffPerPlace: developmentConfig.maxStaffPerPlace,
      hangarShips: developmentConfig.hangarShips,
      academyStaff: developmentConfig.academyStaff,
      depotUnits: developmentConfig.depotUnits,
      instituteBonus: developmentConfig.instituteBonus,
      focusFactor: researchConfig.focusFactor,
      otherFactor: researchConfig.otherFactor,
      milestones: { ...researchConfig.milestones },
      globalChatDays: socialConfig.globalMessageMs / 86_400_000,
      combat: {
        boostEnergy: combatConfig.energy.boost,
        volleyEnergy: combatConfig.energy.volley,
      },
    };
  }

  /** Changes all values or none. Null restores the default. */
  async change(
    actorId: string,
    values: ReadonlyMap<string, number | null>,
    reason: string,
  ): Promise<void> {
    for (const [key, value] of values) {
      const setting = settingOf(key);
      if (!setting) throw new AppError("Setting not found", 404, "SETTING_NOT_FOUND");
      if (value !== null && !isAllowed(setting, value)) {
        throw new AppError("The value is out of range", 400, "SETTING_OUT_OF_RANGE");
      }
    }
    await this.sql.begin(async (tx) => {
      // One after another, so two administrators cannot contradict each other.
      await tx`LOCK TABLE game_settings IN SHARE ROW EXCLUSIVE MODE`;
      const before = usable(await this.stored(tx as unknown as Sql));
      const after = new Map(before);
      for (const [key, value] of values) {
        if (value === null || value === settingOf(key)!.standard) after.delete(key);
        else after.set(key, value);
      }
      if (contradictions(after).length > 0) {
        throw new AppError(
          "A lower limit must not exceed its upper limit",
          409,
          "SETTINGS_CONTRADICT",
        );
      }
      const old = (setting: Setting) => before.get(setting.key) ?? setting.standard;
      const changes = [...values.keys()]
        .map((key) => settingOf(key)!)
        .map((setting) => ({
          key: setting.key,
          from: old(setting),
          to: after.get(setting.key) ?? setting.standard,
        }))
        .filter(({ from, to }) => from !== to);
      if (changes.length === 0) return;
      for (const { key } of changes) {
        const value = after.get(key);
        if (value === undefined) await tx`DELETE FROM game_settings WHERE key = ${key}`;
        else {
          await tx`INSERT INTO game_settings (key, value) VALUES (${key}, ${value})
            ON CONFLICT (key) DO UPDATE SET value = excluded.value, changed_at = now()`;
        }
      }
      const metadata = changes.map(({ key, from, to }) => [key, `${from} → ${to}`]);
      await recordWithin(tx, systemClock, actorId, "settings.changed", "settings", "game", {
        reason,
        ...(Object.fromEntries(metadata) as Record<string, string>),
      });
    });
    // From the database, so the order of two parallel changes does not matter.
    await this.load();
  }

  private async stored(sql: Sql): Promise<Map<string, number>> {
    const rows = await sql<Array<{ key: string; value: number }>>`
      SELECT key, value FROM game_settings`;
    return new Map(rows.map((row) => [row.key, Number(row.value)]));
  }
}

/** An update may remove settings or narrow their limits. Such values fall back to the default. */
function usable(stored: ReadonlyMap<string, number>): Map<string, number> {
  const values = new Map(
    [...stored].filter(([key, value]) => {
      const setting = settingOf(key);
      return setting !== undefined && isAllowed(setting, value);
    }),
  );
  for (const pair of contradictions(values)) for (const key of pair) values.delete(key);
  if (values.size < stored.size) {
    const ignored = [...stored.keys()].filter((key) => !values.has(key));
    log("warn", "Some settings are not usable any more", { ignored });
  }
  return values;
}

import type { Words } from "./terms.js";

export interface Unit {
  readonly suffix: Words;
  /** The stored value is the shown one times this number. */
  readonly scale: number;
  /** Whether the stored value has to be a whole number. */
  readonly whole: boolean;
  /** Limits of the stored value. Without `min` it follows from the default. */
  readonly min?: number;
  readonly max: number;
}

const hour = 3_600_000;
const none: Words = ["", ""];
const percent: Words = ["%", "%"];
const money: Words = ["Credits", "credits"];
const hours: Words = ["Std.", "h"];
const days: Words = ["Tage", "days"];
const minutes: Words = ["Min.", "min"];
const seconds: Words = ["Sek.", "s"];

export const units = {
  /** A share, stored from zero to one. */
  percent: { suffix: percent, scale: 0.01, whole: false, min: 0, max: 1 },
  /** Stored in hundredths of a percent. */
  basisPoints: { suffix: percent, scale: 100, whole: true, min: 0, max: 5_000 },
  /** Stored as it is shown. */
  points: { suffix: percent, scale: 1, whole: true, min: 0, max: 1_000 },
  factor: { suffix: ["×", "×"], scale: 1, whole: false, max: 100 },
  credits: { suffix: money, scale: 1, whole: true, max: 10_000_000 },
  /** Prices with fractions of a credit that no booking uses directly. */
  rate: { suffix: money, scale: 1, whole: false, max: 100_000 },
  /** Stored in the smallest unit of the currency. */
  minorUnits: { suffix: money, scale: 100, whole: true, max: 1_000_000_000 },
  count: { suffix: none, scale: 1, whole: true, max: 100_000 },
  decimal: { suffix: none, scale: 1, whole: false, max: 100_000 },
  kilograms: { suffix: ["kg", "kg"], scale: 1, whole: true, max: 100_000 },
  litres: { suffix: ["l", "l"], scale: 1, whole: true, max: 100_000 },
  days: { suffix: days, scale: 1, whole: true, max: 3_650 },
  hours: { suffix: hours, scale: 1, whole: true, max: 8_760 },
  minutes: { suffix: minutes, scale: 1, whole: true, max: 100_000 },
  seconds: { suffix: seconds, scale: 1, whole: true, max: 31_536_000 },
  secondsAsMinutes: { suffix: minutes, scale: 60, whole: true, max: 31_536_000 },
  msAsSeconds: { suffix: seconds, scale: 1_000, whole: true, max: 24 * hour },
  msAsMinutes: { suffix: minutes, scale: 60_000, whole: true, max: 30 * 24 * hour },
  msAsHours: { suffix: hours, scale: hour, whole: true, max: 365 * 24 * hour },
  msAsDays: { suffix: days, scale: 24 * hour, whole: true, max: 3_650 * 24 * hour },
} satisfies Record<string, Unit>;

export type UnitName = keyof typeof units;

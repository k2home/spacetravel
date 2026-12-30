/** Formats an amount in smallest currency units without losing precision. */
export function formatMoney(minorUnits: string, fractionDigits: number, language: string): string {
  const digits = minorUnits.padStart(fractionDigits + 1, "0");
  const whole = BigInt(digits.slice(0, digits.length - fractionDigits)).toLocaleString(language);
  if (fractionDigits === 0) return whole;
  return whole + (language === "de" ? "," : ".") + digits.slice(-fractionDigits);
}

/** Reads a typed price such as "2,50" as smallest units; null if it is not a valid price. */
export function parseMoney(input: string, fractionDigits: number): string | null {
  const match = /^(\d{1,12})(?:[.,](\d+))?$/.exec(input.trim());
  if (!match) return null;
  const fraction = match[2] ?? "";
  if (fraction.length > fractionDigits) return null;
  const amount = BigInt(match[1]! + fraction.padEnd(fractionDigits, "0"));
  return amount > 0n ? amount.toString() : null;
}

export function multiplyMoney(minorUnits: string, quantity: number): string {
  return (BigInt(minorUnits) * BigInt(Math.max(0, Math.trunc(quantity)))).toString();
}

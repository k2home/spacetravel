/** Roman numeral for the small numbers of planets in a system. */
function roman(value: number): string {
  const steps = [
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ] as const;
  let rest = value;
  let text = "";
  for (const [size, sign] of steps) {
    while (rest >= size) {
      text += sign;
      rest -= size;
    }
  }
  return text;
}

/** "Vega Talvoran III" for a planet, "Vega Talvoran III b" for its second moon. */
export const bodyName = (
  systemName: string,
  body: { readonly orbitalIndex: number; readonly moonIndex?: number | null },
): string =>
  `${systemName} ${roman(body.orbitalIndex + 1)}` +
  (typeof body.moonIndex === "number" ? " " + String.fromCharCode(97 + body.moonIndex) : "");

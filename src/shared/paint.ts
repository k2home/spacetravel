type Words = readonly [german: string, english: string];

export interface Paint {
  readonly colour: string;
  readonly pattern: string;
}

/** Hull colours. The browser draws the ships, so no image files are needed. */
export const paintColours: Readonly<
  Record<
    string,
    {
      readonly name: Words;
      readonly hex: string;
      /** Only friends of this faction may use the colour. */
      readonly factionId?: string;
    }
  >
> = {
  steel: { name: ["Stahlblau", "Steel blue"], hex: "#6685a4" },
  ivory: { name: ["Elfenbein", "Ivory"], hex: "#d9d2bd" },
  graphite: { name: ["Graphit", "Graphite"], hex: "#4a5361" },
  crimson: { name: ["Karmesin", "Crimson"], hex: "#b23a48" },
  ember: { name: ["Glutorange", "Ember orange"], hex: "#d9772b" },
  gold: { name: ["Gold", "Gold"], hex: "#cfa53a" },
  moss: { name: ["Moosgrün", "Moss green"], hex: "#5c8a4b" },
  lagoon: { name: ["Lagune", "Lagoon"], hex: "#2fa39a" },
  cobalt: { name: ["Kobalt", "Cobalt"], hex: "#3463c9" },
  violet: { name: ["Violett", "Violet"], hex: "#7d56c2" },
  rose: { name: ["Rosé", "Rose"], hex: "#cf7a9c" },
  league: { name: ["Ligabernstein", "League amber"], hex: "#ffb627", factionId: "trade-league" },
  union: { name: ["Unionstürkis", "Union turquoise"], hex: "#3fe0e8", factionId: "science-union" },
  guild: { name: ["Gildenkupfer", "Guild copper"], hex: "#c8692f", factionId: "miners-guild" },
  frontier: {
    name: ["Grenzgrün", "Frontier green"],
    hex: "#3fbf6b",
    factionId: "frontier-alliance",
  },
};

export const paintPatterns: Readonly<Record<string, Words>> = {
  plain: ["Einfarbig", "Plain"],
  stripe: ["Mittelstreifen", "Centre stripe"],
  bands: ["Querstreifen", "Bands"],
  wings: ["Farbige Flügel", "Coloured wings"],
  nose: ["Farbiger Bug", "Coloured nose"],
  split: ["Halb und halb", "Half and half"],
  diagonal: ["Ligaschärpe", "League sash"],
  rings: ["Unionsringe", "Union rings"],
  hazard: ["Gildenstreifen", "Guild stripes"],
  chevrons: ["Grenzwinkel", "Frontier chevrons"],
};

/** Patterns that only friends of a faction may use. */
export const factionPatterns: Readonly<Record<string, string>> = {
  diagonal: "trade-league",
  rings: "science-union",
  hazard: "miners-guild",
  chevrons: "frontier-alliance",
};

/** Factions whose friendship a paint needs. */
export const paintFactions = ({ colour, pattern }: Paint): string[] =>
  [paintColours[colour]?.factionId, factionPatterns[pattern]].filter((id) => id !== undefined);

export const defaultPaint: Paint = { colour: "steel", pattern: "plain" };

export const isPaint = ({ colour, pattern }: Paint): boolean =>
  Object.hasOwn(paintColours, colour) && Object.hasOwn(paintPatterns, pattern);

type Words = readonly [german: string, english: string];

/** Titles that the factions give to friends, by the id of the faction. */
export const factionTitles: Readonly<Record<string, Words>> = {
  "trade-league": ["Stern der Handelsliga", "Star of the Trade League"],
  "science-union": ["Stimme der Forschungsunion", "Voice of the Science Union"],
  "miners-guild": ["Herz der Bergbaugilde", "Heart of the Miners' Guild"],
  "frontier-alliance": ["Schild der Grenzallianz", "Shield of the Frontier Alliance"],
};

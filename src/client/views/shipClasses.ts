import type { ApiResponses } from "../../shared/contracts.js";

export type ShipClass = keyof ApiResponses["/api/shipyard"]["shipPrices"];

interface ShipType {
  readonly variant: ShipClass;
  readonly name: string;
  readonly description: string;
}

/** Names and advice for every class, in the order of their price. */
export const shipTypes: readonly ShipType[] = [
  {
    variant: "scout",
    name: "Aufklärer",
    description:
      "Schnell, sparsam und günstig im Betrieb. Gut zum Erkunden und für den Anfang, aber mit wenig Platz.",
  },
  {
    variant: "courier",
    name: "Kurier",
    description: "Ausgewogen, mit ordentlichem Frachtraum. Gut für Handel, Abbau und Transporte.",
  },
  {
    variant: "miner",
    name: "Bergbauschiff",
    description:
      "Baut Rohstoffe deutlich schneller ab und hat zwei Zusatzplätze. Dafür langsam und schwach geschützt.",
  },
  {
    variant: "explorer",
    name: "Forschungsschiff",
    description:
      "Großer Tank, sparsamer Antrieb und ein eingebauter Tiefenscanner. Kommt am weitesten, trägt aber wenig.",
  },
  {
    variant: "freighter",
    name: "Frachter",
    description:
      "Der größte Frachtraum von allen. Langsam und ein lohnendes Ziel für Piraten, also gut schützen.",
  },
  {
    variant: "frigate",
    name: "Fregatte",
    description:
      "Starke Schilde, dicke Hülle und zwei Waffenplätze. Gut für gefährliche Gebiete, aber teuer im Betrieb.",
  },
];

/** German name, which is also the key for translations. */
export const shipClassName = (shipClass: string): string =>
  shipTypes.find((type) => type.variant === shipClass)?.name ?? shipClass;

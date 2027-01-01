import type { PlanetTrait, StarTrait } from "../../server/world/traits.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

export type { PlanetTrait, StarTrait };

/** Names and effects of special stars and planets. The numbers are in the codex. */
export function useTraitWords() {
  const t = useTranslation();
  const words: Record<StarTrait | PlanetTrait, { title: string; effect: string; base?: string }> = {
    pulsar: {
      title: t("Pulsar"),
      effect: t("Forschungsdaten über dieses System sind mehr wert."),
    },
    giant: {
      title: t("Sternenwind"),
      effect: t("Der Riesenstern treibt Gas heran. Gassammler füllen sich schneller."),
    },
    "dark-cloud": {
      title: t("Dunkelwolke"),
      effect: t("Staub verbirgt die Schiffe. Piraten greifen auf dem Weg hierher seltener an."),
    },
    ringed: {
      title: t("Ringplanet"),
      effect: t("Die Ringe enthalten größere Vorkommen."),
      base: t("Basen haben hier mehr Lagerplatz."),
    },
    volcanic: {
      title: t("Vulkanwelt"),
      effect: t("Erz liegt offen an der Oberfläche und lässt sich schneller abbauen."),
      base: t("Förderanlagen liefern hier mehr."),
    },
    crystalline: {
      title: t("Kristallwelt"),
      effect: t("Hier gibt es immer Resonanzkristalle."),
      base: t("Fabriken arbeiten hier schneller."),
    },
    living: {
      title: t("Lebenswelt mit Ruinen"),
      effect: t("An den Landestellen finden sich häufiger Artefakte."),
      base: t("Anlagen und Fabriken haben hier geringere Betriebskosten."),
    },
  };
  return (trait: StarTrait | PlanetTrait) => words[trait];
}

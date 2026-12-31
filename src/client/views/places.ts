import type { PlanetType } from "./basesModel.js";
import type { useTranslation } from "../preferences/PreferencesProvider.js";

type Translate = ReturnType<typeof useTranslation>;

/** Where in a system a ship is or goes. */
export type LocalPlace = {
  id: string;
  kind: "station" | "orbit" | "landing-zone" | "location";
  type: string;
  bodyId?: string;
  orbitalIndex?: number;
  moonIndex?: number | null;
  zoneIndex?: number;
};
export type MoonView = { id: string; type: PlanetType; moonIndex: number };

/** "Orbit 3" for a planet, "Orbit 3, Mond 1" for one of its moons. */
export const orbitName = (
  t: Translate,
  body: { orbitalIndex: number; moonIndex?: number | null },
): string =>
  `${t("Orbit ")}${body.orbitalIndex + 1}` +
  (typeof body.moonIndex === "number" ? `, ${t("Mond")} ${body.moonIndex + 1}` : "");

export const bodyType = (t: Translate, type: string, moonIndex?: number | null): string =>
  typeof moonIndex === "number" ? (type === "ice" ? t("Eismond") : t("Gesteinsmond")) : t(type);

export function placeName(t: Translate, place: LocalPlace): string {
  if (place.kind === "station") return t("Handelsstation");
  if (place.kind === "location") return t(place.type);
  const orbit = orbitName(t, {
    orbitalIndex: place.orbitalIndex ?? 0,
    moonIndex: place.moonIndex ?? null,
  });
  return place.kind === "orbit"
    ? orbit
    : `${orbit}, ${t("Landestelle")} ${(place.zoneIndex ?? 0) + 1}`;
}

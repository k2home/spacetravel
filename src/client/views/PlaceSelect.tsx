import { useApiResource } from "../api/useApiResource.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { bodyType, orbitName, type MoonView } from "./places.js";

/** Known places of a system, as far as the sector preview shows them. */
export type SystemPlaces = {
  inhabited: boolean;
  planets: Array<{ id: string; type: string; orbitalIndex: number; moons: MoonView[] }>;
  locations: Array<{ id: string; type: string }>;
};
/** An empty id stands for no particular place, an empty zone for the orbit. */
export type PlaceChoice = { id: string; zoneId: string };

export function PlaceSelect({
  sector,
  systemId,
  places,
  value,
  onChange,
}: {
  sector: { x: number; y: number; z: number };
  systemId: string;
  places: SystemPlaces;
  value: PlaceChoice;
  onChange: (value: PlaceChoice) => void;
}) {
  const t = useTranslation();
  const bodies = places.planets.flatMap((planet) => [
    { id: planet.id, type: planet.type, orbitalIndex: planet.orbitalIndex, moonIndex: null },
    ...planet.moons.map((moon) => ({ ...moon, orbitalIndex: planet.orbitalIndex })),
  ]);
  const body = bodies.find((entry) => entry.id === value.id);
  const { data } = useApiResource<{ surface: { landingZones: Array<{ id: string }> } }>(
    body
      ? "/api/world/planets/surface?" +
          new URLSearchParams({
            x: String(sector.x),
            y: String(sector.y),
            z: String(sector.z),
            systemId,
            planetId: body.id,
          }).toString()
      : null,
  );
  const zones = body ? (data?.surface.landingZones ?? []) : [];
  return (
    <>
      <label>
        {t("Ort im Zielsystem")}
        <select
          value={value.id}
          onChange={(event) => onChange({ id: event.target.value, zoneId: "" })}
        >
          <option value="">{t("Kein bestimmter Ort")}</option>
          {places.inhabited ? <option value="station">{t("Handelsstation")}</option> : null}
          {bodies.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {orbitName(t, entry)}: {bodyType(t, entry.type, entry.moonIndex)}
            </option>
          ))}
          {places.locations.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {t(entry.type)}
            </option>
          ))}
        </select>
      </label>
      {zones.length ? (
        <label>
          {t("Landestelle")}
          <select
            value={value.zoneId}
            onChange={(event) => onChange({ id: value.id, zoneId: event.target.value })}
          >
            <option value="">{t("Im Orbit bleiben")}</option>
            {zones.map((zone, index) => (
              <option key={zone.id} value={zone.id}>
                {t("Landestelle")} {index + 1}
              </option>
            ))}
          </select>
        </label>
      ) : null}
    </>
  );
}

import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { isRetryableApiError } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { SystemOrbitMap } from "../components/SystemOrbitMap.js";
import { PlanetGlobe } from "../components/PlanetGlobe.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { useAuth } from "../auth/AuthProvider.js";
import { NearbyShips, NpcShips, type Nearby } from "./NearbyShips.js";
import type { PlaceKind } from "./MapSymbols.js";
import { DiscoveryNote, useDiscovery } from "./DiscoveryNote.js";
import { bodyType, orbitName, type MoonView } from "./places.js";
import { bodyName } from "../../shared/bodyNames.js";
import { BookmarkEditor } from "./Bookmarks.js";
import { NamingPanel } from "./NamingPanel.js";
import { StationHints } from "./StationHints.js";
import { useTraitWords, type PlanetTrait, type StarTrait } from "./traitWords.js";
import { ExplorationPanel } from "./ExplorationPanel.js";

type SystemDetails = {
  id: string;
  name: string;
  localX: number;
  localY: number;
  localZ: number;
  star: { type: "red-dwarf" | "yellow" | "blue" | "giant" | "neutron"; luminosity: number };
  /** Special star, see `traits.ts`. */
  trait: StarTrait | null;
  charted: boolean;
  inhabited: boolean;
  planets: Array<{
    id: string;
    type: "rocky" | "gas-giant" | "ice" | "ocean";
    orbitalIndex: number;
    trait: PlanetTrait | null;
    moons: MoonView[];
  }>;
  locations: Array<{ id: string; type: Exclude<PlaceKind, "station"> }>;
};

type SystemTab = "overview" | "planets" | "locations";

export function SystemPage() {
  const t = useTranslation();
  const [searchParams] = useSearchParams();
  const systemId = searchParams.get("systemId") ?? "";
  const x = searchParams.get("x") ?? "";
  const y = searchParams.get("y") ?? "";
  const z = searchParams.get("z") ?? "";
  const requestPath =
    systemId && x && y && z
      ? (`/api/world/systems/detail?${new URLSearchParams({ systemId, x, y, z }).toString()}` as const)
      : null;
  const {
    data,
    loading,
    error: resourceError,
    reload,
  } = useApiResource<{ system: SystemDetails }>(requestPath);
  const system = data?.system ?? null;
  const error = resourceError?.message ?? (requestPath ? "" : t("Systemparameter fehlen."));
  const discovery = useDiscovery(system?.id ?? null);
  const { account } = useAuth();
  const nearby = useApiResource<Nearby>(account ? "/api/navigation/nearby" : null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const bodies = (system?.planets ?? []).flatMap((entry) => [
    {
      id: entry.id,
      type: entry.type,
      orbitalIndex: entry.orbitalIndex,
      moonIndex: null,
      trait: entry.trait,
    },
    ...entry.moons.map((moon) => ({ ...moon, orbitalIndex: entry.orbitalIndex, trait: null })),
  ]);
  const body = bodies.find((entry) => entry.id === selectedId);
  const travelLink = (id: string) => (
    <Link
      className="text-link"
      to={"/galaxy?" + new URLSearchParams({ x, y, z, systemId, place: id }).toString()}
    >
      {t("Als Reiseziel wählen")}
    </Link>
  );
  const place = system?.locations.find((entry) => entry.id === selectedId);
  const [tab, setTab] = useState<SystemTab>("overview");
  const traitWords = useTraitWords();
  const { motion, setMotion } = usePreferences();

  return (
    <section className="system-page">
      <div className="eyebrow">{t("SYSTEMNAVIGATION")}</div>
      {loading ? (
        <div className="system-state" role="status">
          {t("Systemdaten werden geladen …")}
        </div>
      ) : null}
      {error ? (
        <div className="system-state system-error" role="alert">
          <p>{error}</p>
          {requestPath && resourceError && isRetryableApiError(resourceError) ? (
            <button type="button" className="secondary-button" onClick={() => void reload()}>
              {t("Erneut versuchen")}
            </button>
          ) : null}
        </div>
      ) : null}
      {system ? (
        <>
          <header className="system-heading">
            <div>
              <h1>{system.name}</h1>
              <p>
                {t("Sektor ")}
                {x} / {y} / {z}
              </p>
              <DiscoveryNote discovery={discovery.data?.discovery ?? null} />
            </div>
            <Link
              className="text-link"
              to={
                "/galaxy?" +
                new URLSearchParams({
                  x,
                  y,
                  z,
                  systemId,
                  ...(searchParams.get("zoom") ? { zoom: searchParams.get("zoom")! } : {}),
                  ...(searchParams.get("panX") ? { panX: searchParams.get("panX")! } : {}),
                  ...(searchParams.get("panY") ? { panY: searchParams.get("panY")! } : {}),
                }).toString()
              }
            >
              {t("Zur Sternenkarte")}
            </Link>
            <Link
              className="text-link"
              to={"/market?" + new URLSearchParams({ systemId, x, y, z }).toString()}
            >
              {t("Markt ansehen")}
            </Link>
          </header>
          <NamingPanel systemId={system.id} onNamed={reload} />
          {account ? <BookmarkEditor sector={{ x, y, z }} systemId={system.id} /> : null}
          <ExplorationPanel
            key={system.id}
            sector={{ x, y, z }}
            systemId={system.id}
            onScanned={async () => {
              await Promise.all([reload(), discovery.reload()]);
            }}
          />
          <StationHints systemId={system.id} />
          <nav className="system-tabs" aria-label={t("Systembereiche")}>
            <button
              type="button"
              className={tab === "overview" ? "active" : ""}
              aria-pressed={tab === "overview"}
              onClick={() => setTab("overview")}
            >
              {t("Übersicht")}
            </button>
            <button
              type="button"
              className={tab === "planets" ? "active" : ""}
              aria-pressed={tab === "planets"}
              onClick={() => setTab("planets")}
            >
              {t("Planeten und Monde")}
            </button>
            <button
              type="button"
              className={tab === "locations" ? "active" : ""}
              aria-pressed={tab === "locations"}
              onClick={() => setTab("locations")}
            >
              {t("Orte")}
            </button>
          </nav>
          {tab === "overview" ? (
            <>
              <section
                className="system-visual-section"
                aria-label={t("Grafische Systemübersicht")}
              >
                <div className="eyebrow">{t("ORBITALE SYSTEMANSICHT")}</div>
                <SystemOrbitMap
                  starType={system.star.type}
                  planets={system.planets}
                  places={[
                    ...(system.inhabited
                      ? [{ id: "station", kind: "station" as const, label: t("Handelsstation") }]
                      : []),
                    ...system.locations.map((entry) => ({
                      id: entry.id,
                      kind: entry.type,
                      label: t(entry.type),
                    })),
                  ]}
                  controls={{
                    turn: t("Ansicht drehen"),
                    zoomIn: t("Hineinzoomen"),
                    zoomOut: t("Herauszoomen"),
                    reset: t("Zentrieren"),
                    motion: t("Bewegung"),
                  }}
                  selectedId={selectedId}
                  onSelect={setSelectedId}
                  motion={motion}
                  onMotion={setMotion}
                  label={t("Schematische Systemansicht mit Zentralstern und Planetenorbits")}
                  starLabel={t("Zentralstern")}
                  orbitLabel={t("Orbit")}
                  moonLabel={t("Mond")}
                />
                <div className="system-choice" aria-live="polite">
                  {body ? (
                    <>
                      <strong>
                        {bodyName(system.name, body)}, {bodyType(t, body.type, body.moonIndex)}
                      </strong>
                      {body.trait ? <span>{traitWords(body.trait).title}</span> : null}
                      <Link
                        className="text-link"
                        to={`/planet?x=${x}&y=${y}&z=${z}&systemId=${system.id}&planetId=${body.id}`}
                      >
                        {t("Oberfläche ansehen")}
                      </Link>
                      {travelLink(body.id)}
                    </>
                  ) : place ? (
                    <>
                      <strong>{t(place.type)}</strong>
                      {travelLink(place.id)}
                    </>
                  ) : selectedId === "station" ? (
                    <>
                      <strong>{t("Handelsstation")}</strong>
                      <Link
                        className="text-link"
                        to={"/market?" + new URLSearchParams({ systemId, x, y, z }).toString()}
                      >
                        {t("Markt ansehen")}
                      </Link>
                      {travelLink("station")}
                    </>
                  ) : (
                    <span>{t("Wähle auf der Karte einen Planeten, Mond oder Ort aus.")}</span>
                  )}
                </div>
                <NearbyShips
                  nearby={nearby.data?.systems.find((entry) => entry.systemId === system.id)}
                />
                <NpcShips
                  ships={nearby.data?.npcs.find((entry) => entry.systemId === system.id)?.ships}
                />
                <p>
                  {t(
                    "Die Darstellung zeigt alle bekannten Bahnen von Planeten und Monden in schematischen Abständen. Sie ist nicht maßstabsgetreu.",
                  )}
                </p>
              </section>
              <div className="system-overview-grid">
                <article className="system-info-card">
                  <div className="eyebrow">{t("ZENTRALSTERN")}</div>
                  <h2>{t(system.star.type)}</h2>
                  {system.trait ? (
                    <p>
                      <strong>{traitWords(system.trait).title}.</strong>{" "}
                      {traitWords(system.trait).effect}
                    </p>
                  ) : null}
                  <p>
                    {t("Leuchtkraft ")}
                    {system.star.luminosity.toFixed(2)}
                  </p>
                </article>
                <article className="system-info-card">
                  <div className="eyebrow">{t("SYSTEMDATEN")}</div>
                  <p>
                    {t("Lokale Koordinaten")}: {system.localX}, {system.localY}, {system.localZ}
                  </p>
                  <p>
                    {system.charted ? system.planets.length : "?"} {t("Planeten")}
                  </p>
                  <p>
                    {system.charted ? bodies.length - system.planets.length : "?"} {t("Monde")}
                  </p>
                  <p>
                    {system.charted ? system.locations.length : "?"} {t("Orte")}
                  </p>
                </article>
              </div>
            </>
          ) : null}
          {tab === "planets" ? (
            <div className="system-detail-list">
              {system.planets.length === 0 ? (
                <p className="system-state">{t("Dieses System ist noch nicht erkundet.")}</p>
              ) : (
                bodies.map((planet) => (
                  <article className="system-info-card" key={planet.id}>
                    <div className="body-heading">
                      <PlanetGlobe planet={planet} size={planet.moonIndex === null ? 72 : 48} />
                      <h2>{bodyName(system.name, planet)}</h2>
                    </div>
                    <p>
                      {bodyType(t, planet.type, planet.moonIndex)}, {orbitName(t, planet)}
                    </p>
                    {planet.trait ? (
                      <p>
                        <strong>{traitWords(planet.trait).title}.</strong>{" "}
                        {traitWords(planet.trait).effect} {traitWords(planet.trait).base}
                      </p>
                    ) : null}
                    <Link
                      className="text-link"
                      to={`/planet?x=${x}&y=${y}&z=${z}&systemId=${system.id}&planetId=${planet.id}`}
                    >
                      {t("Oberfläche ansehen")}
                    </Link>
                  </article>
                ))
              )}
            </div>
          ) : null}
          {tab === "locations" ? (
            <div className="system-detail-list">
              {system.locations.length === 0 ? (
                <p className="system-state">{t("Dieses System ist noch nicht erkundet.")}</p>
              ) : (
                system.locations.map((location) => (
                  <article className="system-info-card" key={location.id}>
                    <h2>{t(location.type)}</h2>
                    {travelLink(location.id)}
                  </article>
                ))
              )}
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { isRetryableApiError } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { PixiPlanetSurface } from "../components/PixiPlanetSurface.js";
import { BasePicture } from "../components/BasePicture.js";
import { useModuleNames } from "./baseWords.js";
import type { ModuleKind, SiteKind } from "./basesModel.js";
import { LandingPanel } from "./LandingPanel.js";
import { bodyType } from "./places.js";
import { bodyName } from "../../shared/bodyNames.js";
import { useTraitWords, type PlanetTrait } from "./traitWords.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

type SurfaceTerrain =
  "rock" | "dust" | "crater" | "ice" | "snow" | "water" | "sand" | "vegetation" | "cloud";

const terrainLabels: Record<SurfaceTerrain, string> = {
  rock: "Fels",
  dust: "Staub",
  crater: "Krater",
  ice: "Eis",
  snow: "Schnee",
  water: "Wasser",
  sand: "Sand",
  vegetation: "Vegetation",
  cloud: "Wolken",
};

type PlanetSurfaceData = {
  planetId: string;
  systemName: string;
  trait: PlanetTrait | null;
  planetType: string;
  orbitalIndex: number;
  moonIndex: number | null;
  width: number;
  height: number;
  terrain: SurfaceTerrain[];
  canLand: boolean;
  landingZones: Array<{ id: string; x: number; y: number; terrain: SurfaceTerrain }>;
};

type PlanetBases = {
  bases: Array<{
    id: string;
    site: string;
    kind: SiteKind;
    name: string;
    ownerName: string | null;
    own: boolean;
    modules: Array<{ kind: ModuleKind; completed: boolean }>;
  }>;
};

export function PlanetSurfacePage() {
  const t = useTranslation();
  const [searchParams] = useSearchParams();
  const systemId = searchParams.get("systemId") ?? "";
  const planetId = searchParams.get("planetId") ?? "";
  const x = searchParams.get("x") ?? "";
  const y = searchParams.get("y") ?? "";
  const z = searchParams.get("z") ?? "";
  const wantedZone = searchParams.get("zone");
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [pixiReady, setPixiReady] = useState(false);
  const requestPath =
    systemId && planetId && x && y && z
      ? (`/api/world/planets/surface?${new URLSearchParams({ systemId, planetId, x, y, z }).toString()}` as const)
      : null;
  const {
    data,
    loading,
    error: resourceError,
    reload,
  } = useApiResource<{ surface: PlanetSurfaceData }>(requestPath);
  const surface = data?.surface ?? null;
  const moduleNames = useModuleNames();
  const { data: built } = useApiResource<PlanetBases>(
    planetId
      ? (`/api/bases/on-planet?${new URLSearchParams({ planetId }).toString()}` as const)
      : null,
  );
  const bases = built?.bases ?? [];
  const traitWords = useTraitWords();
  const trait = surface?.trait ? traitWords(surface.trait) : null;
  const error = resourceError?.message ?? (requestPath ? "" : t("Planetenparameter fehlen."));
  useEffect(() => {
    setSelectedZoneId(
      surface?.landingZones.find((zone) => zone.id === wantedZone)?.id ??
        surface?.landingZones[0]?.id ??
        null,
    );
  }, [surface, wantedZone]);
  const selectedZone = surface?.landingZones.find((zone) => zone.id === selectedZoneId) ?? null;

  return (
    <section className="planet-surface-page">
      <div className="eyebrow">{t("PLANETARE ERKUNDUNG")}</div>
      {loading ? (
        <div className="surface-state" role="status">
          {t("Oberflächendaten werden generiert …")}
        </div>
      ) : null}
      {error ? (
        <div className="surface-state surface-error" role="alert">
          <p>{error}</p>
          {requestPath && resourceError && isRetryableApiError(resourceError) ? (
            <button type="button" className="secondary-button" onClick={() => void reload()}>
              {t("Erneut versuchen")}
            </button>
          ) : null}
        </div>
      ) : null}
      {surface ? (
        <>
          <header className="surface-heading">
            <div>
              <h1>{bodyName(surface.systemName, surface)}</h1>
              <p>
                {bodyType(t, surface.planetType, surface.moonIndex)} · {surface.width} ×{" "}
                {surface.height} {t("Geländefelder")}
              </p>
              {trait ? (
                <p>
                  <strong>{trait.title}.</strong> {trait.effect} {trait.base}
                </p>
              ) : null}
            </div>
            <Link className="text-link" to={`/system?x=${x}&y=${y}&z=${z}&systemId=${systemId}`}>
              {t("Zur Systemansicht")}
            </Link>
          </header>
          <div className="surface-map-wrap">
            <PixiPlanetSurface surface={surface} onReady={setPixiReady} />
            <div className="surface-orbit">
              {bases
                .filter((base) => base.kind === "orbital")
                .map((base) => (
                  <BasePicture key={base.id} {...base} label={base.name} />
                ))}
            </div>
            {surface.landingZones.map((zone) => {
              const base = bases.find((entry) => entry.site === zone.id);
              const left = ((zone.x + 0.5) / surface.width) * 100;
              const top = ((zone.y + 0.5) / surface.height) * 100;
              return base ? (
                <div
                  key={zone.id}
                  className="surface-base"
                  style={{
                    left: `${left}%`,
                    top: `${top}%`,
                    // Never leaves the map and keeps the landing zone clickable.
                    transform: `translate(-${left}%, ${top < 25 ? "18px" : "calc(-100% - 18px)"})`,
                  }}
                >
                  <BasePicture {...base} label={base.name} />
                </div>
              ) : null;
            })}
            {surface.landingZones.map((zone, index) => (
              <button
                type="button"
                key={zone.id}
                className={selectedZoneId === zone.id ? "surface-marker active" : "surface-marker"}
                style={{
                  left: `${((zone.x + 0.5) / surface.width) * 100}%`,
                  top: `${((zone.y + 0.5) / surface.height) * 100}%`,
                }}
                aria-pressed={selectedZoneId === zone.id}
                aria-label={`${t("Landestelle")} ${index + 1}`}
                onClick={() => setSelectedZoneId(zone.id)}
              />
            ))}
            {!pixiReady ? (
              <div className="surface-render-fallback">
                {t(
                  "2D-Renderer wird vorbereitet oder ist nicht verfügbar. Landestellen und Geländedaten bleiben unten zugänglich.",
                )}
              </div>
            ) : null}
          </div>
          {bases.length ? (
            <section className="surface-sites">
              <h2>{t("Basen auf diesem Himmelskörper")}</h2>
              <ul className="surface-bases">
                {bases.map((base) => {
                  const zone = surface.landingZones.findIndex((entry) => entry.id === base.site);
                  return (
                    <li key={base.id}>
                      <div>
                        <strong>{base.name}</strong>
                        <span>
                          {base.ownerName ?? t("Unbekannt")} ·{" "}
                          {zone < 0 ? t("Station im Orbit") : `${t("Landestelle")} ${zone + 1}`}
                        </span>
                        <small>
                          {base.modules
                            .map(
                              (module) =>
                                moduleNames[module.kind] +
                                (module.completed ? "" : ` (${t("Im Bau")})`),
                            )
                            .join(", ")}
                        </small>
                      </div>
                      {base.own ? (
                        <Link className="text-link" to="/stations">
                          {t("Basis verwalten")}
                        </Link>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
          <section className="surface-sites">
            <div className="eyebrow">{t("LANDESTELLEN")}</div>
            <h2>{t("Generierte Landestellen")}</h2>
            {!surface.canLand ? (
              <p className="surface-state">
                {t("Hier gibt es keine feste Oberfläche für eine Landung.")}
              </p>
            ) : (
              <div className="surface-site-list">
                {surface.landingZones.map((zone, index) => (
                  <button
                    type="button"
                    className={selectedZoneId === zone.id ? "surface-site active" : "surface-site"}
                    key={zone.id}
                    aria-pressed={selectedZoneId === zone.id}
                    onClick={() => setSelectedZoneId(zone.id)}
                  >
                    <strong>
                      {t("Landestelle")} {index + 1}
                    </strong>
                    <span>
                      {t("Gelände")}: {t(terrainLabels[zone.terrain])}
                    </span>
                    <small>
                      {zone.x}, {zone.y}
                    </small>
                  </button>
                ))}
              </div>
            )}
            {selectedZone ? (
              <div className="surface-selection">
                <strong>{t("Ausgewählte Landestelle")}</strong>
                <span>
                  {selectedZone.x}, {selectedZone.y} · {t(terrainLabels[selectedZone.terrain])}
                </span>
              </div>
            ) : null}
          </section>
          <LandingPanel
            key={planetId}
            sector={{ x, y, z }}
            systemId={systemId}
            planetId={planetId}
            zoneId={selectedZoneId}
          />
          <p className="settings-note">
            {t(
              "Das Gelände ist für alle Spieler gleich. Flüge innerhalb eines Systems sind sofort möglich und kosten nichts. Jede Landestelle bietet dir einmal einen Fund und ist zugleich ein Bauplatz.",
            )}
          </p>
        </>
      ) : null}
    </section>
  );
}

import { useCallback, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { PixiPlanetSurface } from "../components/PixiPlanetSurface.js";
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
  generatorVersion: number;
  planetType: string;
  width: number;
  height: number;
  terrain: SurfaceTerrain[];
  canLand: boolean;
  landingZones: Array<{ id: string; x: number; y: number; terrain: SurfaceTerrain }>;
};
export function PlanetSurfacePage() {
  const t = useTranslation();
  const [searchParams] = useSearchParams();
  const systemId = searchParams.get("systemId") ?? "";
  const planetId = searchParams.get("planetId") ?? "";
  const x = searchParams.get("x") ?? "";
  const y = searchParams.get("y") ?? "";
  const z = searchParams.get("z") ?? "";
  const [surface, setSurface] = useState<PlanetSurfaceData | null>(null);
  const [selectedZoneId, setSelectedZoneId] = useState<string | null>(null);
  const [pixiReady, setPixiReady] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loadSurface = useCallback(async () => {
    if (!systemId || !planetId || !x || !y || !z) {
      setSurface(null);
      setError(t("Planetenparameter fehlen."));
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    setSurface(null);
    try {
      const query = new URLSearchParams({ systemId, planetId, x, y, z });
      const result = await apiRequest<{ surface: PlanetSurfaceData }>(
        "/api/world/planets/surface?" + query.toString(),
      );
      setSurface(result.surface);
      setSelectedZoneId(result.surface.landingZones[0]?.id ?? null);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : t("Planetenoberfläche konnte nicht geladen werden."),
      );
    } finally {
      setLoading(false);
    }
  }, [systemId, planetId, x, y, z, t]);
  useEffect(() => {
    void loadSurface();
  }, [loadSurface]);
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
          {error}
        </div>
      ) : null}
      {surface ? (
        <>
          <header className="surface-heading">
            <div>
              <h1>{t("Planetenoberfläche")}</h1>
              <p>
                {t(surface.planetType)} · {surface.width} × {surface.height} {t("Geländefelder")} ·{" "}
                {t("Generator v")}
                {surface.generatorVersion}
              </p>
            </div>
            <Link className="text-link" to={`/system?x=${x}&y=${y}&z=${z}&systemId=${systemId}`}>
              {t("Zur Systemansicht")}
            </Link>
          </header>
          <div className="surface-map-wrap">
            <PixiPlanetSurface surface={surface} onReady={setPixiReady} />
            {!pixiReady ? (
              <div className="surface-render-fallback">
                {t(
                  "2D-Renderer wird vorbereitet oder ist nicht verfügbar. Landestellen und Geländedaten bleiben unten zugänglich.",
                )}
              </div>
            ) : null}
          </div>
          <section className="surface-sites">
            <div className="eyebrow">{t("LANDESTELLEN")}</div>
            <h2>{t("Generierte Landestellen")}</h2>
            {!surface.canLand ? (
              <p className="surface-state">
                {t("Dieser Planet besitzt keine stabile Oberfläche für eine Landung.")}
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
                  {selectedZone.x}, {selectedZone.y} · {t(selectedZone.terrain)}
                </span>
                <small>{selectedZone.id}</small>
              </div>
            ) : null}
          </section>
          <p className="settings-note">
            {t(
              "Die Geländeansicht ist prozedural und reproduzierbar. Landestellen sind derzeit reine Erkundungsmarkierungen; Landung, Bau, Besitz und Einrichtungen werden erst mit den zugehörigen serverseitigen Spielsystemen aktiviert.",
            )}
          </p>
        </>
      ) : null}
    </section>
  );
}

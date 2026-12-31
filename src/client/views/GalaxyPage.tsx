import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, readApi, isRetryableApiError } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { subscribeToResumeEvents } from "../api/subscribeToResumeEvents.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { PixiStarField } from "../components/PixiStarField.js";
import { starColors, starRadius } from "../components/starMapVisuals.js";
import { DiscoveryNote, type Discovery } from "./DiscoveryNote.js";
import { ShipLocations, TravelMapLayer, TravelPanel } from "./TravelPanel.js";
import {
  groupShips,
  mapPoint,
  shipPosition,
  type RoutePlan,
  type SystemLocation,
  type TravelState,
} from "./travelModel.js";
import { useLiveReload } from "../api/live.js";
import { useIncidentTitles, type Incidents } from "./incidentsModel.js";
import { AlertSymbol, PlaceSymbol, StarSymbol } from "./MapSymbols.js";
import { centerOn, placeLabels, spreadMarkers, zoomAround } from "./mapLayout.js";
import type { SystemPlaces } from "./PlaceSelect.js";
import { bodyType } from "./places.js";
import { bodyName } from "../../shared/bodyNames.js";
import { useBookmarks } from "./Bookmarks.js";
import { useTraitWords, type PlanetTrait, type StarTrait } from "./traitWords.js";
import { NearbyShips, NpcShips, type Nearby } from "./NearbyShips.js";
import { getSectorEventSystemIds, readGalaxyCoordinate } from "./galaxyViewState.js";

type Sector = {
  id: string;
  coordinates: { x: number; y: number; z: number };
  galacticRegion: string;
  systems: Array<{
    id: string;
    name: string;
    localX: number;
    localY: number;
    localZ: number;
    star: { type: string; luminosity: number };
    trait: StarTrait | null;
    planets: Array<SystemPlaces["planets"][number] & { trait: PlanetTrait | null }>;
    locations: Array<{ id: string; type: string }>;
    charted: boolean;
    inhabited: boolean;
  }>;
};
type WorldEvent = {
  id: number;
  systemId: string;
  systemName: string;
  sector: { x: number; y: number; z: number };
  occurredAt: string;
  discovererName: string | null;
  firstDiscoverer: boolean;
};
/** Zoom steps of the buttons are 0.25. */
const maxZoom = 2.5;
/** Zoom for a first look at the surroundings of the own ship. */
const startZoom = { wide: 1.5, narrow: 1.25 };
/** Visible part of the map at a zoom of 1. Phones show less of it, so that everything stays legible. */
const views = {
  wide: { width: 800, height: 600 },
  narrow: { width: 400, height: 440 },
};
const narrowScreen = "(max-width: 600px)";
const regionNames: Record<string, string> = {
  core: "Galaktischer Kern",
  "spiral-arm": "Spiralarm",
  cluster: "Sternhaufen",
  sparse: "Dünn besiedelt",
};
export function GalaxyPage() {
  const { account } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialCoordinates = useRef({
    x: readGalaxyCoordinate(searchParams, "x"),
    y: readGalaxyCoordinate(searchParams, "y"),
    z: readGalaxyCoordinate(searchParams, "z"),
  });
  const initialZoom = Number(searchParams.get("zoom"));
  const initialPan = { x: Number(searchParams.get("panX")), y: Number(searchParams.get("panY")) };
  const validPan = Object.values(initialPan).every(
    (value) => Number.isFinite(value) && Math.abs(value) <= 100_000,
  );
  // Without coordinates the map opens at the own ship, with a system it opens there.
  const startsAtShip = useRef(!searchParams.has("x"));
  const centerSelected = useRef(searchParams.has("systemId") && !searchParams.has("zoom"));
  const [view, setView] = useState(() =>
    window.matchMedia(narrowScreen).matches ? views.narrow : views.wide,
  );
  useEffect(() => {
    const query = window.matchMedia(narrowScreen);
    const update = () => setView(query.matches ? views.narrow : views.wide);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  /** At the smallest zoom the whole sector is visible. */
  const minZoom = view.width / 800;
  const firstZoom = view === views.narrow ? startZoom.narrow : startZoom.wide;
  const t = useTranslation();
  const { language } = usePreferences();
  const traitWords = useTraitWords();
  const bookmarks = useBookmarks().data?.bookmarks ?? [];
  const [sector, setSector] = useState<Sector | null>(null);
  const [x, setX] = useState(() => String(readGalaxyCoordinate(searchParams, "x")));
  const [y, setY] = useState(() => String(readGalaxyCoordinate(searchParams, "y")));
  const [z, setZ] = useState(() => String(readGalaxyCoordinate(searchParams, "z")));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [retryableError, setRetryableError] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("systemId"));
  // A destination that was chosen in the system view. Later the address only follows the map.
  const [wanted] = useState(() => ({
    systemId: searchParams.get("systemId"),
    place: { id: searchParams.get("place") ?? "", zoneId: searchParams.get("zone") ?? "" },
  }));
  const [restoredView, setRestoredView] = useState(false);
  const [pixiReady, setPixiReady] = useState(false);
  const [zoom, setZoom] = useState(() =>
    initialZoom >= minZoom && initialZoom <= maxZoom
      ? initialZoom
      : searchParams.has("x") && !searchParams.has("systemId")
        ? 1
        : firstZoom,
  );
  const [pan, setPan] = useState(() => (validPan ? initialPan : { x: 0, y: 0 }));
  const drag = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null);
  const map = useRef<SVGSVGElement>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const position = useRef({ zoom, pan });
  position.current = { zoom, pan };
  const requestedCoordinates = useRef({ x: 0, y: 0, z: 0 });
  const loadedCoordinates = useRef({ x: 0, y: 0, z: 0 });
  const hasLoadedSector = useRef(false);
  const sectorRequest = useRef(0);
  const [discoveries, setDiscoveries] = useState<Discovery[]>([]);
  const [recentEvents, setRecentEvents] = useState<WorldEvent[]>([]);
  const selected = useMemo(
    () => sector?.systems.find((system) => system.id === selectedId) ?? null,
    [sector, selectedId],
  );
  const recentEventSystemIds = useMemo(
    () =>
      getSectorEventSystemIds(
        recentEvents,
        sector?.coordinates,
        sector?.systems.map((system) => system.id) ?? [],
      ),
    [recentEvents, sector],
  );
  const selectedEvents = useMemo(
    () =>
      recentEvents.filter(
        (event) =>
          event.systemId === selectedId &&
          sector &&
          event.sector.x === sector.coordinates.x &&
          event.sector.y === sector.coordinates.y &&
          event.sector.z === sector.coordinates.z,
      ),
    [recentEvents, selectedId, sector],
  );
  const incidents = useApiResource<Incidents>(account ? "/api/incidents" : null);
  useLiveReload(["events"], incidents.reload, 60_000);
  const incidentTitle = useIncidentTitles();
  const incidentsAt = (systemId: string) =>
    (incidents.data?.incidents ?? []).filter((entry) => entry.location.systemId === systemId);
  const nearby = useApiResource<Nearby>(account ? "/api/navigation/nearby" : null);
  const nearbyAt = (systemId: string) =>
    nearby.data?.systems.find((entry) => entry.systemId === systemId);
  /** Where the markers appear. Close neighbours move apart until the zoom separates them. */
  const placed = useMemo(
    () =>
      spreadMarkers(
        (sector?.systems ?? []).map((system) => ({
          id: system.id,
          ...mapPoint({ ...system, sector: { x: 0, y: 0, z: 0 } }, { x: 0, y: 0 }),
        })),
        zoom,
      ),
    [sector, zoom],
  );
  const drawn = useMemo(
    () => (sector?.systems ?? []).map((system) => ({ ...system, ...placed.get(system.id)! })),
    [sector, placed],
  );
  const travel = useApiResource<TravelState>(account ? "/api/navigation" : null);
  const { data: travelState, reload: reloadTravel } = travel;
  const [plan, setPlan] = useState<RoutePlan>(() => {
    // A mission or another page can already have chosen the ship.
    const shipId = searchParams.get("ship");
    return { unit: shipId ? { kind: "ship", id: shipId } : null, stops: [], refuel: null };
  });
  /** The chosen ship or fleet, otherwise the first one. */
  const ownShip = useMemo(() => {
    const groups = travelState ? groupShips(travelState) : [];
    const chosen = groups.find(({ fleet, ships }) =>
      plan.unit?.kind === "fleet"
        ? fleet?.id === plan.unit.id
        : ships.some((ship) => ship.shipId === plan.unit?.id),
    );
    return (chosen ?? groups[0])?.ships[0] ?? null;
  }, [travelState, plan.unit]);
  const homeId = ownShip && !ownShip.trip ? ownShip.location.systemId : null;
  const labelSize = 12 / zoom;
  const labels = useMemo(
    () =>
      placeLabels(
        [...drawn]
          .sort((left, right) => right.star.luminosity - left.star.luminosity)
          .filter((system) => zoom >= 1.25 || system.id === selectedId || system.id === homeId)
          .map((system) => ({
            id: system.id,
            text: system.name,
            x: system.x,
            y:
              system.y +
              starRadius(system.star.luminosity) +
              (system.id === homeId ? 14 : 8) +
              labelSize * 0.6,
          })),
        drawn.map((system) => ({
          x: system.x,
          y: system.y,
          radius: starRadius(system.star.luminosity) + 3,
        })),
        labelSize,
        new Set([selectedId, homeId].filter((id) => id !== null)),
      ),
    [drawn, zoom, labelSize, selectedId, homeId],
  );
  useEffect(() => {
    if (!travelState) return;
    const arrivals = travelState.ships.flatMap((ship) =>
      ship.trip && !ship.trip.pausedAt ? [Date.parse(ship.trip.arrivesAt)] : [],
    );
    if (arrivals.length === 0) return;
    const wait = Math.min(...arrivals) - Date.parse(travelState.serverTime);
    // Pirates may stop a ship at any time, so a journey refreshes in between.
    const timer = window.setTimeout(
      () => {
        void reloadTravel();
        window.dispatchEvent(new Event("spacetravel:notifications-updated"));
      },
      Math.min(Math.max(wait, 0) + 500, 30_000),
    );
    return () => window.clearTimeout(timer);
  }, [travelState, reloadTravel]);
  const { reload: reloadNearby } = nearby;
  // Own arrivals and departures change what is in sight, other ships follow at intervals.
  useEffect(() => {
    if (travelState) void reloadNearby();
  }, [travelState, reloadNearby]);
  useLiveReload([], reloadNearby, 60_000);
  const loadSector = useCallback(async (coords: { x: number; y: number; z: number }) => {
    const requestId = ++sectorRequest.current;
    const sameSector =
      hasLoadedSector.current &&
      coords.x === loadedCoordinates.current.x &&
      coords.y === loadedCoordinates.current.y &&
      coords.z === loadedCoordinates.current.z;
    requestedCoordinates.current = coords;
    setLoading(true);
    setError("");
    setRetryableError(false);
    if (!sameSector) {
      if (hasLoadedSector.current) setSelectedId(null);
      setDiscoveries([]);
      setRecentEvents([]);
      setSector(null);
      if (hasLoadedSector.current) setPan({ x: 0, y: 0 });
    }
    try {
      const result = await readApi<{ sector: Sector }>(
        `/api/world/sectors/preview?x=${coords.x}&y=${coords.y}&z=${coords.z}`,
      );
      if (requestId !== sectorRequest.current) return;
      setSector(result.sector);
      loadedCoordinates.current = coords;
      hasLoadedSector.current = true;
      try {
        const ids = result.sector.systems.map((system) => system.id).join(",");
        const bulk = await readApi<{ discoveries: Discovery[] }>(
          `/api/world/systems/discoveries?ids=${ids}`,
        );
        if (requestId === sectorRequest.current) setDiscoveries(bulk.discoveries);
      } catch {
        if (requestId === sectorRequest.current && !sameSector) setDiscoveries([]);
      }
      window.dispatchEvent(new Event("spacetravel:notifications-updated"));
      void readApi<{ events: WorldEvent[] }>("/api/world/events/recent?limit=50")
        .then((activity) => {
          if (requestId === sectorRequest.current) setRecentEvents(activity.events);
        })
        .catch(() => {
          if (requestId === sectorRequest.current && !sameSector) setRecentEvents([]);
        });
    } catch (cause) {
      if (requestId !== sectorRequest.current) return;
      if (!sameSector) setSector(null);
      setRetryableError(cause instanceof Error && isRetryableApiError(cause));
      setError(
        cause instanceof ApiError && cause.status === 404
          ? t("Die Weltvorschau ist auf diesem Server nicht verfügbar.")
          : cause instanceof Error
            ? cause.message
            : t("Sektor konnte nicht geladen werden."),
      );
    } finally {
      if (requestId === sectorRequest.current) setLoading(false);
    }
  }, []);
  function focusOn(
    location: Pick<SystemLocation, "sector" | "localX" | "localY">,
    nextZoom: number,
  ) {
    setX(String(location.sector.x));
    setY(String(location.sector.y));
    setZ(String(location.sector.z));
    void loadSector(location.sector);
    setZoom(nextZoom);
    setPan(centerOn(mapPoint(location, location.sector), nextZoom));
  }
  function focusOwnShip() {
    if (!ownShip || !travelState) return;
    focusOn(shipPosition(ownShip, Date.parse(travelState.serverTime)), Math.max(zoom, firstZoom));
  }
  const waitsForShip = travel.loading && !travelState;
  useEffect(() => {
    if (restoredView || (startsAtShip.current && waitsForShip)) return;
    if (startsAtShip.current && ownShip) focusOwnShip();
    else void loadSector(initialCoordinates.current);
    setRestoredView(true);
  }, [loadSector, restoredView, waitsForShip, ownShip]);
  // The entry in the menu leads back to the own ship while the map is already open.
  useEffect(() => {
    if (restoredView && !searchParams.has("x")) focusOwnShip();
  }, [searchParams]);
  useEffect(() => {
    if (!sector || !centerSelected.current) return;
    centerSelected.current = false;
    const system = sector.systems.find((entry) => entry.id === selectedId);
    if (system) {
      const location = { ...system, sector: sector.coordinates };
      setPan(centerOn(mapPoint(location, sector.coordinates), zoom));
    }
  }, [sector]);
  useEffect(() => {
    if (!restoredView) return;
    const next = new URLSearchParams();
    next.set("x", x);
    next.set("y", y);
    next.set("z", z);
    if (selectedId) next.set("systemId", selectedId);
    next.set("zoom", String(zoom));
    if (pan.x !== 0) next.set("panX", String(Math.round(pan.x * 100) / 100));
    if (pan.y !== 0) next.set("panY", String(Math.round(pan.y * 100) / 100));
    setSearchParams(next, { replace: true });
  }, [restoredView, x, y, z, selectedId, zoom, pan, setSearchParams]);
  useEffect(() => {
    const unsubscribeFromResume = subscribeToResumeEvents(() => {
      void loadSector(requestedCoordinates.current);
    });
    return () => {
      sectorRequest.current++;
      unsubscribeFromResume();
    };
  }, [loadSector]);
  async function submitSector(event: FormEvent) {
    event.preventDefault();
    const coords = { x: Number(x), y: Number(y), z: Number(z) };
    if (
      Object.values(coords).some(
        (value) => !Number.isSafeInteger(value) || Math.abs(value) > 1_000_000,
      )
    ) {
      setRetryableError(false);
      setError(t("Sektorkoordinaten müssen ganze Zahlen zwischen −1.000.000 und 1.000.000 sein."));
      return;
    }
    await loadSector(coords);
  }
  function showOnMap(location: SystemLocation) {
    focusOn(location, zoom);
    setSelectedId(location.systemId);
    document.querySelector(".galaxy-heading")?.scrollIntoView({ block: "start" });
  }
  const zoomTo = useCallback(
    (wanted: number, point = { x: 0, y: 0 }) => {
      const limits = { min: minZoom, max: maxZoom };
      const next = zoomAround(position.current, wanted, point, limits);
      position.current = next;
      setZoom(next.zoom);
      setPan(next.pan);
    },
    [minZoom],
  );
  const zoomBy = useCallback(
    (factor: number, clientX: number, clientY: number) => {
      const bounds = map.current?.getBoundingClientRect();
      if (!bounds) return;
      // Relative to the centre of the map, where the zoom has its origin.
      const point = {
        x: ((clientX - bounds.left) / bounds.width - 0.5) * view.width,
        y: ((clientY - bounds.top) / bounds.height - 0.5) * view.height,
      };
      zoomTo(position.current.zoom * factor, point);
    },
    [view, zoomTo],
  );
  // React listens passively to the wheel, which would scroll the page as well.
  const hasMap = sector !== null;
  useEffect(() => {
    const element = map.current;
    if (!element) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(Math.exp(-Math.sign(event.deltaY) * 0.15), event.clientX, event.clientY);
    };
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, [hasMap, zoomBy]);
  function pointerDown(event: ReactPointerEvent<SVGSVGElement>) {
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (fingers.current.size > 1) {
      drag.current = null;
      pinch.current = 0;
      return;
    }
    drag.current = { x: event.clientX, y: event.clientY, panX: pan.x, panY: pan.y };
  }
  function pointerMove(event: ReactPointerEvent<SVGSVGElement>) {
    if (fingers.current.has(event.pointerId)) {
      fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    }
    const [first, second] = [...fingers.current.values()];
    if (first && second) {
      const distance = Math.hypot(first.x - second.x, first.y - second.y);
      if (pinch.current > 0) {
        zoomBy(distance / pinch.current, (first.x + second.x) / 2, (first.y + second.y) / 2);
      }
      pinch.current = distance;
      return;
    }
    if (!drag.current) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    setPan({
      x: drag.current.panX + ((event.clientX - drag.current.x) * view.width) / bounds.width,
      y: drag.current.panY + ((event.clientY - drag.current.y) * view.height) / bounds.height,
    });
  }
  function pointerUp(event: ReactPointerEvent<SVGSVGElement>) {
    fingers.current.delete(event.pointerId);
    drag.current = null;
  }
  return (
    <div className="galaxy-page">
      <header className="galaxy-heading">
        <div>
          <div className="eyebrow">{t("GALAKTISCHE NAVIGATION")}</div>
          <h1>{t("Sternenkarte")}</h1>
          <p>{t("Wähle ein System, um es anzusehen oder ein Schiff dorthin zu schicken.")}</p>
        </div>
        <div className="galaxy-meta">
          {sector ? (
            <>
              {" "}
              <span>{t(regionNames[sector.galacticRegion] ?? sector.galacticRegion)}</span>
              <span>
                {sector.systems.length}
                {t(" Systeme")}
              </span>
            </>
          ) : null}
        </div>
      </header>
      <form className="sector-controls" onSubmit={submitSector}>
        <div className="sector-coordinate">
          <label htmlFor="sector-x">{t("Sektor X")}</label>
          <input
            id="sector-x"
            type="number"
            min={-1000000}
            max={1000000}
            step={1}
            required
            value={x}
            onChange={(e) => setX(e.target.value)}
          />
        </div>
        <div className="sector-coordinate">
          <label htmlFor="sector-y">{t("Sektor Y")}</label>
          <input
            id="sector-y"
            type="number"
            min={-1000000}
            max={1000000}
            step={1}
            required
            value={y}
            onChange={(e) => setY(e.target.value)}
          />
        </div>
        <div className="sector-coordinate">
          <label htmlFor="sector-z">{t("Sektor Z")}</label>
          <input
            id="sector-z"
            type="number"
            min={-1000000}
            max={1000000}
            step={1}
            required
            value={z}
            onChange={(e) => setZ(e.target.value)}
          />
        </div>
        <button className="primary-button" disabled={loading}>
          {loading ? t("Lädt …") : t("Sektor anzeigen")}
        </button>
      </form>
      {error && (
        <div className="form-error" role="alert">
          <p>{error}</p>
          {retryableError ? (
            <button
              type="button"
              className="secondary-button"
              onClick={() => void loadSector(requestedCoordinates.current)}
            >
              {t("Erneut versuchen")}
            </button>
          ) : null}
        </div>
      )}
      {loading && !sector ? (
        <section className="galaxy-map-placeholder" aria-live="polite">
          {t("Sternensysteme werden generiert …")}
        </section>
      ) : (
        sector && (
          <div className="galaxy-workspace">
            <section className="galaxy-map-wrap" aria-label={t("Interaktive Sternenkarte")}>
              <div className="galaxy-map-toolbar">
                <span>
                  {t("Sektor ")}
                  {sector.coordinates.x} / {sector.coordinates.y} / {sector.coordinates.z}
                </span>
                <div>
                  <button
                    type="button"
                    className="map-control"
                    aria-label={t("Herauszoomen")}
                    onClick={() => zoomTo(zoom - 0.25)}
                  >
                    −
                  </button>
                  <span>{Math.round(zoom * 100)} %</span>
                  <button
                    type="button"
                    className="map-control"
                    aria-label={t("Hineinzoomen")}
                    onClick={() => zoomTo(zoom + 0.25)}
                  >
                    +
                  </button>
                  {ownShip ? (
                    <button type="button" className="map-control" onClick={focusOwnShip}>
                      {t("Mein Standort")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className="map-control"
                    onClick={() => {
                      setZoom(minZoom);
                      setPan({ x: 0, y: 0 });
                    }}
                  >
                    {t("Ganzer Sektor")}
                  </button>
                </div>
              </div>
              <div
                className="galaxy-canvas-wrap"
                style={{ aspectRatio: `${view.width} / ${view.height}` }}
              >
                <PixiStarField
                  systems={drawn}
                  sector={sector.coordinates}
                  region={sector.galacticRegion}
                  view={view}
                  zoom={zoom}
                  pan={pan}
                  onReady={setPixiReady}
                />

                <svg
                  ref={map}
                  className="galaxy-map"
                  viewBox={`0 0 ${view.width} ${view.height}`}
                  role="group"
                  aria-label={t("Sternensysteme; mit Maus oder Finger verschieben")}
                  onPointerDown={pointerDown}
                  onPointerMove={pointerMove}
                  onPointerUp={pointerUp}
                  onPointerLeave={pointerUp}
                  onPointerCancel={pointerUp}
                >
                  <g
                    transform={`translate(${pan.x + view.width / 2} ${pan.y + view.height / 2}) scale(${zoom}) translate(-400 -300)`}
                  >
                    {sector.systems.map((system) => {
                      const { x: sx, y: sy } = placed.get(system.id)!;
                      const visitors = nearbyAt(system.id)?.count ?? 0;
                      const radius = starRadius(system.star.luminosity);
                      const isDiscovered = discoveries.some(
                        (entry) => entry.systemId === system.id,
                      );
                      return (
                        <g
                          key={system.id}
                          className={
                            selectedId === system.id ? "system-marker selected" : "system-marker"
                          }
                        >
                          <circle
                            cx={sx}
                            cy={sy}
                            r={Math.max(radius + 7, 12)}
                            fill="transparent"
                            onClick={() => setSelectedId(system.id)}
                            onKeyDown={(event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                setSelectedId(system.id);
                              }
                            }}
                            role="button"
                            aria-pressed={selectedId === system.id}
                            tabIndex={0}
                            aria-label={
                              system.name +
                              ", " +
                              t(system.star.type) +
                              ", " +
                              (system.charted
                                ? system.planets.length + " " + t("Planeten")
                                : t("Unerforscht")) +
                              (recentEventSystemIds.has(system.id)
                                ? ", " + t("Jüngstes Ereignis")
                                : "") +
                              incidentsAt(system.id)
                                .map((entry) => ", " + incidentTitle(entry.kind))
                                .join("") +
                              (system.inhabited ? "" : ", " + t("Unbewohnt")) +
                              (visitors > 0 ? `, ${t("Schiffe anderer Spieler")}: ${visitors}` : "")
                            }
                          />
                          {system.id === homeId ? (
                            <g className="own-location" pointerEvents="none">
                              <circle cx={sx} cy={sy} r={radius + 11} />
                              <circle
                                cx={sx}
                                cy={sy}
                                r={radius + 11}
                                className="own-location-pulse"
                              />
                            </g>
                          ) : null}
                          {selectedId === system.id ? (
                            <circle
                              className="system-selection"
                              cx={sx}
                              cy={sy}
                              r={radius + 8}
                              pathLength={8}
                            />
                          ) : null}
                          {isDiscovered ? (
                            <circle className="system-discovered" cx={sx} cy={sy} r={radius + 5} />
                          ) : null}
                          {system.inhabited ? (
                            <PlaceSymbol
                              kind="station"
                              x={sx + radius + 5}
                              y={sy + radius + 3}
                              r={2.6}
                            />
                          ) : null}
                          {bookmarks.some((entry) => entry.systemId === system.id) ? (
                            <text x={sx + radius + 4} y={sy - radius} className="system-bookmark">
                              ★
                            </text>
                          ) : null}
                          {visitors > 0 ? (
                            <text
                              x={sx - radius - 5}
                              y={sy + radius + 8}
                              textAnchor="end"
                              className="system-visitors"
                            >
                              ▲{visitors}
                            </text>
                          ) : null}
                          {incidentsAt(system.id).length > 0 ? (
                            <circle
                              className="incident-ring"
                              cx={sx}
                              cy={sy}
                              r={radius + 16}
                              fill="none"
                              stroke="#ff6b7d"
                              strokeWidth="2.4"
                              pointerEvents="none"
                            />
                          ) : null}
                          {incidentsAt(system.id).length > 0 ? (
                            <AlertSymbol x={sx} y={sy - radius - 14} />
                          ) : null}
                          {recentEventSystemIds.has(system.id) ? (
                            <circle
                              cx={sx}
                              cy={sy}
                              r={radius + 12}
                              fill="none"
                              stroke="#ffb36b"
                              strokeWidth="1.8"
                              strokeDasharray="3 2"
                              pointerEvents="none"
                            />
                          ) : null}

                          {pixiReady ? null : (
                            <>
                              <StarSymbol type={system.star.type} x={sx} y={sy} r={radius} />
                              <circle
                                cx={sx}
                                cy={sy}
                                r={radius + 3}
                                fill={starColors[system.star.type] ?? "#d4e5f4"}
                                opacity=".2"
                                pointerEvents="none"
                              />
                              <circle
                                cx={sx}
                                cy={sy}
                                r={radius}
                                fill={starColors[system.star.type] ?? "#d4e5f4"}
                                pointerEvents="none"
                              />
                            </>
                          )}
                        </g>
                      );
                    })}
                    {labels.map((label) => (
                      <text
                        key={label.id}
                        x={label.x}
                        y={label.y}
                        className={label.id === homeId ? "system-label own" : "system-label"}
                        fontSize={labelSize}
                        strokeWidth={3 / zoom}
                      >
                        {label.text}
                      </text>
                    ))}
                    {travelState ? (
                      <TravelMapLayer
                        travel={travelState}
                        viewed={sector.coordinates}
                        placed={placed}
                        selected={plan.unit}
                        onSelect={(unit) => setPlan({ ...plan, unit, refuel: null })}
                      />
                    ) : null}
                  </g>
                </svg>
              </div>
              <div className="galaxy-map-legend">
                <span>
                  <i className="legend-dot red" /> {t("Roter Zwerg")}
                </span>
                <span>
                  <i className="legend-dot yellow" /> {t("Gelber Stern")}
                </span>
                <span>
                  <i className="legend-dot blue" /> {t("Blauer Stern")}
                </span>
                <span>
                  <i className="legend-dot giant" /> {t("Riese")}
                </span>
                <span>
                  <i className="legend-dot neutron" /> {t("Neutronenstern")}
                </span>
                <span>
                  <svg width="12" height="12" viewBox="0 0 12 12">
                    <PlaceSymbol kind="station" x={6} y={6} r={3.4} />
                  </svg>{" "}
                  {t("Bewohnt, mit Station")}
                </span>
                <span>
                  <i className="legend-own-ring" /> {t("Mein Standort")}
                </span>
                <span>▲ {t("Schiffe anderer Spieler")}</span>
                <span>
                  <i className="legend-ring" /> {t("Entdeckt")}
                </span>
                <span>
                  <i className="legend-event-ring" /> {t("Jüngstes Ereignis")}
                </span>
                <span>
                  <i className="legend-incident-ring" /> {t("Laufendes Ereignis")}
                </span>
              </div>
            </section>
            {selected && (
              <aside className="system-detail" aria-label={t("Systemdetails")}>
                <div className="detail-topline">
                  <span className="eyebrow">{t("SYSTEMDETAILS")}</span>
                  <button
                    type="button"
                    className="map-control"
                    onClick={() => setSelectedId(null)}
                    aria-label={t("Details schließen")}
                  >
                    ×
                  </button>
                </div>
                <h2>{selected.name}</h2>
                {bookmarks
                  .filter((entry) => entry.systemId === selected.id && entry.note)
                  .map((entry) => (
                    <p key={entry.owner} className="system-note">
                      ★ {entry.owner ? entry.owner + ": " : ""}
                      {entry.note}
                    </p>
                  ))}
                <div className="system-star">
                  <span
                    className="legend-dot"
                    style={{ color: starColors[selected.star.type] ?? "#d4e5f4" }}
                  />
                  <div>
                    <strong>{t(selected.star.type)}</strong>
                    <span>
                      {t("Leuchtkraft ")}
                      {selected.star.luminosity.toFixed(2)}
                    </span>
                    {selected.trait ? (
                      <span title={traitWords(selected.trait).effect}>
                        ✦ {traitWords(selected.trait).title}
                      </span>
                    ) : null}
                  </div>
                </div>
                <div className="system-stats">
                  <div>
                    <strong>{selected.charted ? selected.planets.length : "?"}</strong>
                    <span>{t("Planeten")}</span>
                  </div>
                  <div>
                    <strong>{selected.charted ? selected.locations.length : "?"}</strong>
                    <span>{t("Orte")}</span>
                  </div>
                  <div>
                    <strong>
                      {selected.localZ.toLocaleString(language === "de" ? "de-DE" : "en-US")}
                    </strong>
                    <span>{t("Höhenlage")}</span>
                  </div>
                </div>
                {selected.charted ? (
                  <>
                    <h3>{t("Planeten")}</h3>
                    <ul className="system-list">
                      {selected.planets.map((planet) => (
                        <li key={planet.id}>
                          <span>
                            {[
                              t(planet.type) +
                                (planet.trait ? ` (${traitWords(planet.trait).title})` : ""),
                              ...planet.moons.map((moon) => bodyType(t, moon.type, moon.moonIndex)),
                            ].join(", ")}
                          </span>
                          <small>{bodyName(selected.name, planet)}</small>
                        </li>
                      ))}
                    </ul>
                    <h3>{t("Orte und Besonderheiten")}</h3>
                    <ul className="system-list">
                      {selected.locations.map((location) => (
                        <li key={location.id}>{t(location.type)}</li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p>{t("Dieses System ist noch nicht erkundet.")}</p>
                )}
                <Link
                  className="text-link system-detail-link"
                  to={`/system?${new URLSearchParams({ x: String(sector.coordinates.x), y: String(sector.coordinates.y), z: String(sector.coordinates.z), systemId: selected.id, zoom: String(zoom), ...(pan.x !== 0 ? { panX: String(pan.x) } : {}), ...(pan.y !== 0 ? { panY: String(pan.y) } : {}) }).toString()}`}
                >
                  {t("Systemansicht öffnen")}
                </Link>
                {incidentsAt(selected.id).map((entry) => (
                  <p key={entry.id} className="incident-note">
                    <strong>{incidentTitle(entry.kind)}</strong>{" "}
                    <Link to="/events">{t("Ereignis ansehen")}</Link>
                  </p>
                ))}
                <NearbyShips nearby={nearbyAt(selected.id)} />
                <NpcShips
                  ships={nearby.data?.npcs.find((entry) => entry.systemId === selected.id)?.ships}
                />
                {travelState ? (
                  <TravelPanel
                    key={selected.id}
                    travel={travelState}
                    destination={{
                      systemId: selected.id,
                      name: selected.name,
                      sector: sector.coordinates,
                      localX: selected.localX,
                      localY: selected.localY,
                      localZ: selected.localZ,
                    }}
                    places={selected}
                    initialPlace={
                      selected.id === wanted.systemId ? wanted.place : { id: "", zoneId: "" }
                    }
                    plan={plan}
                    onPlan={setPlan}
                    onChanged={reloadTravel}
                  />
                ) : null}
                {selectedEvents.length > 0 ? (
                  <section className="system-recent-events" aria-label={t("Jüngste Ereignisse")}>
                    <h3>{t("Jüngste Ereignisse")}</h3>
                    {selectedEvents.map((event) => (
                      <p key={event.id}>
                        <strong>
                          {event.firstDiscoverer ? t("Erstentdeckung") : t("System entdeckt")}
                        </strong>
                        <span>
                          {new Intl.DateTimeFormat(language === "de" ? "de-DE" : "en-US", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          }).format(new Date(event.occurredAt))}
                        </span>
                        {event.discovererName ? (
                          <small>
                            {t("Entdecker")}: {event.discovererName}
                          </small>
                        ) : null}
                      </p>
                    ))}
                  </section>
                ) : null}
                <DiscoveryNote
                  discovery={discoveries.find((entry) => entry.systemId === selected.id) ?? null}
                />
              </aside>
            )}
          </div>
        )
      )}
      {travel.error ? (
        <p className="form-error" role="alert">
          {travel.error.message}
        </p>
      ) : null}
      {travelState ? (
        <ShipLocations
          travel={travelState}
          onShow={(location, unit) => {
            setPlan({ ...plan, unit, refuel: null });
            showOnMap(location);
          }}
          onChanged={reloadTravel}
        />
      ) : null}
    </div>
  );
}

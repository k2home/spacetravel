import { useGameRules } from "../api/gameRules.js";
import { Link } from "react-router-dom";
import { useEffect, useRef, useState } from "react";
import { ApiError, apiRequest, readApi } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { EncounterPanel } from "./EncounterPanel.js";
import { formatMoney } from "./marketModel.js";
import { placeName } from "./places.js";
import { PlaceSelect, type PlaceChoice, type SystemPlaces } from "./PlaceSelect.js";
import {
  finalStop,
  formatDuration,
  groupShips,
  mapPoint,
  startsInOpenSpace,
  tripProgress,
  type SystemLocation,
  type Trip,
  type TravelState,
  type RoutePlan,
  type TravelUnit,
  type TripEvent,
} from "./travelModel.js";

type Preview = {
  graphRevision: string;
  availableFuel: number;
  risk: {
    danger: "secure" | "guarded" | "dangerous";
    attackChance: number;
    patrols: boolean;
    unrest: boolean;
    mission: boolean;
    lossChance: number;
  };
  options: Array<{
    speedFactor: number;
    distance: number;
    durationSeconds: number;
    fuelRequired: number;
    affordable: boolean;
    ships: Array<{
      shipId: string;
      fuelRequired: number;
      costMinorUnits: number;
      /** Fuel bought at stops on the way. */
      fuelCostMinorUnits: number;
      payer: "player" | "crew";
    }>;
    legs: Array<{
      name: string;
      space?: "clear" | "nebula" | "current";
      distance: number;
      durationSeconds: number;
      danger?: "secure" | "guarded" | "dangerous";
      attackChance?: number;
      eventChance?: number;
    }>;
  }>;
  navigationLevel: number;
  safer: {
    stops: SystemLocation[];
    attackChance: number;
    durationSeconds: number;
    fuelRequired: number;
  } | null;
  suggestion: SystemLocation[] | null;
};

const previewPath = (
  unit: TravelUnit,
  route: ReadonlyArray<Pick<SystemLocation, "sector" | "systemId">>,
  refuel: boolean,
) => {
  const { sector, systemId } = route.at(-1)!;
  const query = new URLSearchParams({
    [unit.kind === "fleet" ? "fleetId" : "shipId"]: unit.id,
    x: String(sector.x),
    y: String(sector.y),
    z: String(sector.z),
    systemId,
    refuel: String(refuel),
  });
  for (const stop of route.slice(0, -1)) {
    query.append("stop", [stop.sector.x, stop.sector.y, stop.sector.z, stop.systemId].join());
  }
  return `/api/navigation/preview?${query.toString()}` as const;
};

const startBody = (
  unit: TravelUnit,
  route: ReadonlyArray<Pick<SystemLocation, "sector" | "systemId">>,
) => ({
  ...(unit.kind === "fleet" ? { fleetId: unit.id } : { shipId: unit.id }),
  ...route.at(-1)!.sector,
  systemId: route.at(-1)!.systemId,
  stops: route.slice(0, -1).map((stop) => ({ ...stop.sector, systemId: stop.systemId })),
});

/** Server time that advances every second while a ship is travelling. */
function useServerTime(travel: TravelState): number {
  const running = travel.ships.some((ship) => ship.trip);
  const [now, setNow] = useState(() => Date.parse(travel.serverTime));
  useEffect(() => {
    const offset = Date.parse(travel.serverTime) - Date.now();
    setNow(Date.now() + offset);
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now() + offset), 1_000);
    return () => window.clearInterval(timer);
  }, [travel.serverTime, running]);
  return now;
}

/** Destination panel: pick a ship or fleet, add stops, compare speeds, then confirm separately. */
export function TravelPanel({
  travel,
  destination,
  places,
  initialPlace,
  plan,
  onPlan,
  onChanged,
}: {
  travel: TravelState;
  destination: SystemLocation;
  /** Known places of the destination. */
  places: SystemPlaces;
  initialPlace: PlaceChoice;
  plan: RoutePlan;
  onPlan: (plan: RoutePlan) => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const [chosenSpeed, setChosenSpeed] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [place, setPlace] = useState(initialPlace);
  const placeId = place.zoneId || place.id;
  // Kept after an unanswered request so that a manual retry cannot start a second journey.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const fleets = travel.fleets.filter((entry) => entry.shipIds.length > 0);
  const fleet =
    plan.unit?.kind === "fleet" ? fleets.find((entry) => entry.id === plan.unit?.id) : undefined;
  const single =
    travel.ships.find((entry) => plan.unit?.kind === "ship" && entry.shipId === plan.unit.id) ??
    travel.ships.find((entry) => !entry.trip) ??
    travel.ships[0];
  const ships = fleet
    ? travel.ships.filter((entry) => fleet.shipIds.includes(entry.shipId))
    : single
      ? [single]
      : [];
  const ship = ships.find((entry) => entry.shipId === fleet?.leaderShipId) ?? ships[0];
  const unit: TravelUnit = fleet
    ? { kind: "fleet", id: fleet.id }
    : { kind: "ship", id: ship?.shipId ?? "" };
  // The last journey of the ship or the rules of the fleet are the starting point.
  const last = ship?.trip ?? travel.log.find((trip) => trip.shipId === ship?.shipId);
  const wanted = chosenSpeed ?? fleet?.rules.speedFactor ?? last?.speedFactor ?? 1;
  const rules = useGameRules();
  // Administrators may have changed the levels since the last journey.
  const speedFactor = (rules?.speedFactors ?? [wanted]).reduce((best, entry) =>
    Math.abs(entry - wanted) < Math.abs(best - wanted) ? entry : best,
  );
  const refuel = plan.refuel ?? fleet?.rules.refuel ?? last?.refuel ?? false;
  const route =
    plan.stops.at(-1)?.systemId === destination.systemId
      ? plan.stops
      : [...plan.stops, destination];
  const here = ship && !ship.trip && route[0]!.systemId === ship.location.systemId;
  const preview = useApiResource<Preview>(ship && !here ? previewPath(unit, route, refuel) : null);
  // Refuelling, departure and arrival change the options.
  const condition = ships
    .map((entry) => `${entry.shipId}:${entry.fuel}:${entry.trip?.id}:${entry.trip?.pausedAt}`)
    .join();
  const { reload } = preview;
  const previewed = useRef(condition);
  useEffect(() => {
    if (previewed.current === condition) return;
    previewed.current = condition;
    void reload();
  }, [condition, reload]);
  if (!ship) return null;
  const dangers = {
    secure: t("Gesichert"),
    guarded: t("Teilweise gesichert"),
    dangerous: t("Gefährlich"),
  };
  const speeds = rules?.speedFactors ?? [];
  const priorities = [t("Sparsam"), t("Ausgewogen"), t("Maximales Tempo")];
  const option = preview.data?.options.find((entry) => entry.speedFactor === speedFactor);
  const time = new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" });
  const amount = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 });
  const costs = (
    entries: Preview["options"][number]["ships"],
    kind: "costMinorUnits" | "fuelCostMinorUnits" = "costMinorUnits",
  ) =>
    [
      ["player", ""],
      ["crew", ` (${t("Crew-Kasse")})`],
    ]
      .flatMap(([payer, note]) => {
        const own = entries.filter((entry) => entry.payer === payer);
        const sum = own.reduce((total, entry) => total + entry[kind], 0);
        return own.length ? `${formatMoney(String(sum), 2, language)} Credits${note}` : [];
      })
      .join(", ");
  const share = (value: number) =>
    value.toLocaleString(language, { style: "percent", maximumFractionDigits: 1 });
  const moveUp = (index: number) =>
    plan.stops.map((stop, place) =>
      place === index - 1 ? plan.stops[index]! : place === index ? plan.stops[index - 1]! : stop,
    );

  async function start() {
    if (!csrfToken || saving || !preview.data) return;
    const body = {
      ...startBody(unit, route),
      refuel,
      speedFactor,
      graphRevision: preview.data.graphRevision,
      ...(placeId && route.at(-1)!.systemId === destination.systemId ? { placeId } : {}),
    };
    const fingerprint = JSON.stringify(body);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setSaving(true);
    setError("");
    try {
      await apiRequest("/api/navigation/start", {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: key },
      });
      setPending(null);
      onPlan({ unit, stops: [], refuel: null });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) {
        setPending(null);
        void reload();
      }
      setError(cause instanceof Error ? cause.message : t("Reise konnte nicht gestartet werden."));
    } finally {
      await onChanged();
      setSaving(false);
    }
  }

  /** Within a system no journey is necessary. */
  async function fly() {
    if (!csrfToken || saving) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest("/api/navigation/place", {
        method: "POST",
        csrfToken,
        body: { ...(unit.kind === "fleet" ? { fleetId: unit.id } : { shipId: unit.id }), placeId },
      });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await onChanged();
      setSaving(false);
    }
  }

  return (
    <section className="travel-panel" aria-label={t("Reise planen")}>
      <h3>{t("Reise planen")}</h3>
      <label>
        {t("Schiff oder Flotte")}
        <select
          value={unit.kind + ":" + unit.id}
          onChange={(event) => {
            const [kind, id] = event.target.value.split(/:(.*)/s);
            setChosenSpeed(null);
            onPlan({
              ...plan,
              unit: { kind: kind === "fleet" ? "fleet" : "ship", id: id! },
              refuel: null,
            });
          }}
        >
          {travel.ships.map((entry) => (
            <option key={entry.shipId} value={"ship:" + entry.shipId}>
              {entry.name} ({entry.trip ? t("Unterwegs") : entry.location.name})
            </option>
          ))}
          {fleets.map((entry) => (
            <option key={entry.id} value={"fleet:" + entry.id}>
              {t("Flotte")} {entry.name} ({entry.shipIds.length} {t("Schiffe")})
            </option>
          ))}
        </select>
      </label>
      <PlaceSelect
        sector={destination.sector}
        systemId={destination.systemId}
        places={places}
        value={place}
        onChange={setPlace}
      />
      {plan.stops.length > 0 ? (
        <div>
          <strong>{t("Zwischenziele")}</strong>
          <ol className="travel-stops">
            {plan.stops.map((stop, index) => (
              <li key={stop.systemId + index}>
                <span>{stop.name}</span>
                {index > 0 ? (
                  <button
                    type="button"
                    className="map-control"
                    aria-label={stop.name + ": " + t("Nach oben")}
                    onClick={() => onPlan({ ...plan, stops: moveUp(index) })}
                  >
                    ↑
                  </button>
                ) : null}
                <button
                  type="button"
                  className="map-control"
                  aria-label={stop.name + ": " + t("Zwischenziel entfernen")}
                  onClick={() =>
                    onPlan({ ...plan, stops: plan.stops.filter((_, place) => place !== index) })
                  }
                >
                  ×
                </button>
              </li>
            ))}
          </ol>
        </div>
      ) : null}
      {route === plan.stops ? (
        <p>{t("Wähle auf der Karte das nächste System oder starte die Reise bis hierher.")}</p>
      ) : (
        <button
          type="button"
          className="secondary-button"
          onClick={() => onPlan({ ...plan, unit, stops: [...plan.stops, destination] })}
        >
          {t("Als Zwischenziel merken")}
        </button>
      )}
      {route.length > 1 ? (
        <label className="travel-check">
          <input
            type="checkbox"
            checked={refuel}
            onChange={(event) => onPlan({ ...plan, refuel: event.target.checked })}
          />
          {t("An Zwischenzielen auftanken")}
        </label>
      ) : null}
      {ship.trip && (!ship.trip.pausedAt || ship.trip.halted) ? (
        <p>
          {t(
            "Bereits unterwegs. Eine neue Reise beginnt an der aktuellen Position, unverbrauchter Treibstoff bleibt erhalten.",
          )}
        </p>
      ) : null}
      {here ? (
        <>
          <p>
            {t("Dieses Schiff befindet sich in diesem System.")}{" "}
            {ship.place ? `${t("Standort")}: ${placeName(t, ship.place)}` : ""}
          </p>
          {placeId && placeId !== ship.place?.id && route.length === 1 ? (
            <button
              type="button"
              className="primary-button"
              disabled={saving || !csrfToken}
              onClick={() => void fly()}
            >
              {t("Im System dorthin fliegen")}
            </button>
          ) : null}
        </>
      ) : null}
      {preview.loading && !preview.data ? <p role="status">{t("Route wird berechnet …")}</p> : null}
      {preview.error ? (
        <p className="form-error" role="alert">
          {preview.error.message}
        </p>
      ) : null}
      {preview.data ? (
        <>
          <p>
            {t("Entfernung")}: {preview.data.options[0]?.distance.toLocaleString(language)}{" "}
            {t("LE")}
          </p>
          <p>
            {t("Gefahr am Ziel")}: <strong>{dangers[preview.data.risk.danger]}</strong>,{" "}
            {t("Risiko eines Angriffs")}{" "}
            {preview.data.navigationLevel === 0 && preview.data.risk.attackChance > 0
              ? t("bis zu") + " "
              : ""}
            {share(preview.data.risk.attackChance)}
          </p>
          {(["nebula", "current"] as const).map((space) => {
            const names = (preview.data!.options[0]?.legs ?? [])
              .filter((leg) => leg.space === space)
              .map((leg) => leg.name);
            return names.length ? (
              <p key={space}>
                {space === "nebula"
                  ? t("Ein Nebel bremst den Flug nach")
                  : t("Eine Strömung beschleunigt den Flug nach")}{" "}
                {names.join(", ")}.
              </p>
            ) : null;
          })}
          {preview.data.risk.lossChance > 0 ? (
            <p>
              {t("Gefahr des Schiffsverlusts nach einer Niederlage")}:{" "}
              <strong>{share(preview.data.risk.lossChance)}</strong>.{" "}
              {t("Eine Rettungsbake und stärkere Schilde senken sie.")}
            </p>
          ) : null}
          {preview.data.navigationLevel === 0 ? (
            <p>
              {t("Ein Navigationscomputer berechnet das genaue Risiko und sicherere Routen.")}{" "}
              <Link to="/ships">{t("Schiff ausrüsten")}</Link>
            </p>
          ) : null}
          {preview.data.risk.patrols ? (
            <p>{t("Sicherheitskräfte verfolgen dort gerade Piraten. Das Risiko ist geringer.")}</p>
          ) : null}
          {preview.data.risk.unrest ? (
            <p>
              {t("Überfälle oder ein Krieg machen diesen Sektor gerade gefährlicher.")}{" "}
              <Link to="/events">{t("Ereignisübersicht")}</Link>
            </p>
          ) : null}
          {preview.data.risk.mission ? (
            <p>{t("Eine deiner Missionen führt auf diesem Weg sicher zu einem Kampf.")}</p>
          ) : null}
          <fieldset>
            <legend>{t("Geschwindigkeit")}</legend>
            {preview.data.options.map((entry) => (
              <label key={entry.speedFactor}>
                <input
                  type="radio"
                  name="travel-speed"
                  checked={entry.speedFactor === speedFactor}
                  onChange={() => setChosenSpeed(entry.speedFactor)}
                />
                <span>
                  <strong>
                    {priorities[speeds.indexOf(entry.speedFactor)]} (
                    {Math.round(entry.speedFactor * 100)} %)
                  </strong>{" "}
                  {formatDuration(entry.durationSeconds)}, {t("Treibstoff")}{" "}
                  {amount(entry.fuelRequired)}, {t("Betriebskosten")} {costs(entry.ships)}
                  {entry.ships.some((ship) => ship.fuelCostMinorUnits > 0)
                    ? `, ${t("Auftanken unterwegs")} ${costs(entry.ships, "fuelCostMinorUnits")}`
                    : ""}
                  {entry.affordable ? "" : " (" + t("reicht nicht") + ")"}
                </span>
              </label>
            ))}
          </fieldset>
          {option &&
          (option.legs.length > 1 || ships.length > 1 || preview.data.navigationLevel > 1) ? (
            <details>
              <summary>{t("Abschnitte und Verbrauch")}</summary>
              <ul>
                {option.legs.length > 1 || preview.data.navigationLevel > 1
                  ? option.legs.map((leg, index) => (
                      <li key={"leg" + index}>
                        {t("bis")} {leg.name}: {amount(leg.distance)} {t("LE")},{" "}
                        {formatDuration(leg.durationSeconds)}
                        {leg.danger
                          ? `, ${dangers[leg.danger]}, ${t("Angriff")} ${share(leg.attackChance ?? 0)}, ${t("Reiseereignis")} ${share(leg.eventChance ?? 0)}`
                          : ""}
                      </li>
                    ))
                  : null}
                {ships.length > 1
                  ? option.ships.map((entry) => {
                      const member = ships.find((other) => other.shipId === entry.shipId);
                      return (
                        <li key={entry.shipId}>
                          {member?.name}: {t("Treibstoff")} {amount(entry.fuelRequired)} /{" "}
                          {amount(member?.fuel ?? 0)}, {t("Betriebskosten")} {costs([entry])}
                        </li>
                      );
                    })
                  : null}
              </ul>
            </details>
          ) : null}
          {preview.data.safer ? (
            <div className="travel-suggestion">
              <p>
                {t("Sicherere Route über")} {preview.data.safer.stops.at(-2)?.name}:{" "}
                {t("Risiko eines Angriffs")} {share(preview.data.safer.attackChance)},{" "}
                {formatDuration(preview.data.safer.durationSeconds)}, {t("Treibstoff")}{" "}
                {amount(preview.data.safer.fuelRequired)}
              </p>
              <button
                type="button"
                className="secondary-button"
                onClick={() => {
                  setChosenSpeed(1);
                  onPlan({ unit, stops: preview.data!.safer!.stops.slice(0, -1), refuel });
                }}
              >
                {t("Sicherere Route übernehmen")}
              </button>
            </div>
          ) : null}
          {preview.data.suggestion ? (
            <div className="travel-suggestion">
              <p>
                {t("Der Treibstoff reicht nicht. Vorschlag mit Tankstopps:")}{" "}
                {preview.data.suggestion.map((stop) => stop.name).join(", ")}
              </p>
              <button
                type="button"
                className="secondary-button"
                onClick={() =>
                  onPlan({ unit, stops: preview.data!.suggestion!.slice(0, -1), refuel: true })
                }
              >
                {t("Vorschlag übernehmen")}
              </button>
            </div>
          ) : null}
          {ship.trip && option ? (
            <p>
              {t("Bisher")}: {finalStop(ship.trip).name}
              {ship.trip.halted
                ? ""
                : ", " +
                  time.format(new Date(ship.trip.finalArrivesAt ?? ship.trip.arrivesAt))}{" "}
              <br />
              {t("Neu")}: {route.at(-1)!.name},{" "}
              {time.format(
                new Date(Date.parse(travel.serverTime) + option.durationSeconds * 1_000),
              )}
            </p>
          ) : null}
          <button
            type="button"
            className="primary-button"
            disabled={saving || preview.loading || !csrfToken || !option?.affordable}
            onClick={() => void start()}
          >
            {ship.trip ? t("Kurs ändern") : t("Reise starten")}
          </button>
        </>
      ) : null}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

const zoneNames: Record<string, string> = {
  bow: "Bug",
  port: "Backbord",
  starboard: "Steuerbord",
  aft: "Heck",
};

function EventList({ events = [] }: { events?: TripEvent[] | undefined }) {
  if (events.length === 0) return null;
  return (
    <ul className="trip-events">
      {events.map((event) => (
        <li key={event.id}>
          <EventText event={event} />
        </li>
      ))}
    </ul>
  );
}

/** One line of the travel log for something that happened on the way. */
function EventText({ event }: { event: TripEvent }) {
  const t = useTranslation();
  const { detail } = event;
  const outcomes: Record<string, string> = {
    won: t("Gewonnen"),
    escaped: t("Entkommen"),
    surrendered: t("Fracht abgegeben"),
    defeated: t("Besiegt"),
    rescued: t("Von Sicherheitskräften gerettet"),
  };
  const places = { wreck: t("Wrack"), anomaly: t("Anomalie") };
  const titles: Record<TripEvent["kind"], string> = {
    trader: t("Händler teilen Treibstoff"),
    patrol: t("Patrouille hilft bei Reparaturen"),
    cargo: t("Treibende Fracht gefunden"),
    scan: t("System im Vorbeiflug gescannt"),
    hazard: t("Trümmerfeld"),
    discovery: detail.place ? places[detail.place] : t("Entdeckung"),
    attack: t("Angriff"),
  };
  const choices = {
    through: t("durchflogen"),
    detour: t("umflogen"),
    investigate: t("untersucht"),
    ignore: t("nicht untersucht"),
  };
  const items = detail.items?.map((item) => `${item.quantity} × ${t(item.itemName)}`).join(", ");
  const parts = [
    detail.choice ? choices[detail.choice] : "",
    detail.systemName ?? "",
    detail.fuel ? `${t("Treibstoff")} +${detail.fuel}` : "",
    detail.hull ? `${t("Hülle")} ${detail.hull > 0 ? "+" : ""}${detail.hull}` : "",
    items ?? "",
    detail.items?.length === 0 ? t("nichts eingeladen") : "",
    detail.outcome ? (outcomes[detail.outcome] ?? "") : "",
  ].filter(Boolean);
  return (
    <>
      {titles[event.kind]}
      {parts.length ? ": " + parts.join(", ") : ""}
    </>
  );
}

/** All ships with location, arrival and fuel, plus the log of finished journeys. */
export function ShipLocations({
  travel,
  onShow,
  onChanged,
}: {
  travel: TravelState;
  onShow: (location: SystemLocation, unit: TravelUnit) => void;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const now = useServerTime(travel);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const time = new Intl.DateTimeFormat(language, { dateStyle: "short", timeStyle: "short" });
  const shipName = (id: string) =>
    travel.ships.find((ship) => ship.shipId === id)?.name ?? t("Verkauftes Schiff");

  const originName = (trip: Trip) =>
    startsInOpenSpace(trip) ? t("freiem Raum") : trip.origin.name;

  async function perform(action: () => Promise<unknown>, failure: string) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setError("");
    try {
      await action();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : failure);
    } finally {
      await onChanged();
      setSaving(false);
    }
  }

  const post = (path: string, body: unknown) =>
    apiRequest(path, { method: "POST", csrfToken: csrfToken!, body });

  /** Course change back to the last visited system at normal speed. */
  async function turnBack(unit: TravelUnit, location: SystemLocation) {
    const { graphRevision } = await readApi<Preview>(previewPath(unit, [location], false));
    await post("/api/navigation/start", {
      ...startBody(unit, [location]),
      speedFactor: 1,
      graphRevision,
      idempotencyKey: createIdempotencyKey(),
    });
  }

  return (
    <section className="ship-locations" aria-label={t("Schiffe und Reisen")}>
      <EncounterPanel
        condition={travel.ships.map((ship) => ship.trip?.pausedAt ?? "").join()}
        onChanged={onChanged}
      />
      <h2>{t("Schiffe und Reisen")}</h2>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <ul>
        {groupShips(travel).map(({ fleet, ships }) => {
          const ship = ships[0]!;
          const { trip } = ship;
          const unit: TravelUnit = fleet
            ? { kind: "fleet", id: fleet.id }
            : { kind: "ship", id: ship.shipId };
          const further = trip?.stops ?? [];
          return (
            <li key={ship.shipId}>
              <div>
                <strong>{fleet ? t("Flotte") + " " + fleet.name : ship.name}</strong>
                {trip ? (
                  <>
                    <span>
                      {t("Unterwegs von")} {originName(trip)} {t("nach")}{" "}
                      {[trip.destination, ...further].map((stop) => stop.name).join(", ")}
                      {ship.heading ? ` (${placeName(t, ship.heading)})` : ""}
                    </span>
                    <progress
                      value={tripProgress(trip, now)}
                      max={1}
                      aria-label={t("Reisefortschritt")}
                    />
                    <span>
                      {trip.decision ? (
                        <strong>
                          {trip.decision.kind === "hazard"
                            ? t(
                                "Trümmerfeld voraus. Hindurch geht es schneller, kostet aber Hülle.",
                              )
                            : trip.decision.detail.place === "anomaly"
                              ? t("Anomalie entdeckt. Eine Untersuchung kostet 2 Treibstoff.")
                              : t("Wrack entdeckt. Eine Untersuchung kostet 2 Treibstoff.")}
                        </strong>
                      ) : trip.halted ? (
                        <strong>
                          {fleet
                            ? t("Angehalten, weil ein Schiff der Flotte ausgefallen ist")
                            : t("Angehalten")}
                        </strong>
                      ) : trip.pausedAt ? (
                        <strong>{t("Von Piraten angehalten")}</strong>
                      ) : (
                        <>
                          {t("Ankunft in")}{" "}
                          {formatDuration((Date.parse(trip.arrivesAt) - now) / 1_000)} (
                          {time.format(new Date(trip.arrivesAt))})
                          {further.length > 0 && trip.finalArrivesAt
                            ? `, ${t("am letzten Ziel")} ${time.format(new Date(trip.finalArrivesAt))}`
                            : ""}
                        </>
                      )}
                    </span>
                  </>
                ) : (
                  <span>
                    {t("Standort")}: {ship.location.name}
                    {ship.place ? `, ${placeName(t, ship.place)}` : ""}
                  </span>
                )}
                <EventList events={trip?.events} />
                {ships.map((member) => (
                  <span key={member.shipId}>
                    {fleet ? member.name + ", " : ""}
                    {t("Treibstoff")}:{" "}
                    {member.fuel.toLocaleString(language, { maximumFractionDigits: 1 })} /{" "}
                    {member.maxFuel}
                    {member.hull !== undefined && member.hull < (member.maxHull ?? 0)
                      ? `, ${t("Hülle")} ${Math.round(member.hull)} / ${member.maxHull}`
                      : ""}
                    {member.damageZones?.length
                      ? `, ${t("Beschädigt")}: ${member.damageZones.map((zone) => t(zoneNames[zone] ?? zone)).join(", ")}`
                      : ""}
                  </span>
                ))}
              </div>
              <div className="ship-location-actions">
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => onShow(trip?.destination ?? ship.location, unit)}
                >
                  {trip ? t("Ziel auf Karte zeigen") : t("Auf Karte zeigen")}
                </button>
                {trip?.decision
                  ? (trip.decision.kind === "hazard"
                      ? ([
                          ["through", t("Hindurchfliegen")],
                          ["detour", t("Umfliegen")],
                        ] as const)
                      : ([
                          ["investigate", t("Untersuchen")],
                          ["ignore", t("Weiterfliegen")],
                        ] as const)
                    ).map(([choice, label]) => (
                      <button
                        key={choice}
                        type="button"
                        className="secondary-button"
                        disabled={saving || !csrfToken}
                        onClick={() =>
                          void perform(
                            () =>
                              post("/api/navigation/event", {
                                eventId: trip.decision!.id,
                                choice,
                              }),
                            t("Aktion konnte nicht ausgeführt werden."),
                          )
                        }
                      >
                        {label}
                      </button>
                    ))
                  : null}
                {trip?.halted && !trip.decision ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={saving || !csrfToken}
                    onClick={() =>
                      void perform(
                        () => post("/api/navigation/resume", { shipId: ship.shipId }),
                        t("Weiterflug fehlgeschlagen."),
                      )
                    }
                  >
                    {t("Weiterfliegen")}
                  </button>
                ) : null}
                {trip ? (
                  (trip.pausedAt && !trip.halted) ||
                  (trip.destination.systemId === ship.location.systemId &&
                    further.length === 0) ? null : (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={saving || !csrfToken}
                      onClick={() =>
                        void perform(
                          () => turnBack(unit, ship.location),
                          t("Umkehren fehlgeschlagen."),
                        )
                      }
                    >
                      {t("Umkehren nach")} {ship.location.name}
                    </button>
                  )
                ) : (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={saving || !csrfToken || ship.fuel >= ship.maxFuel}
                    onClick={() =>
                      void perform(
                        () => post("/api/navigation/refuel", { shipId: ship.shipId }),
                        t("Auftanken fehlgeschlagen."),
                      )
                    }
                  >
                    {t("Auftanken")}
                    {ship.fuelPriceMinorUnits
                      ? ` (${formatMoney(String(ship.fuelPriceMinorUnits), 2, language)} Credits)`
                      : ""}
                  </button>
                )}
                {ship.emergencyCredits ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={saving || !csrfToken}
                    onClick={() =>
                      void perform(
                        () =>
                          post("/api/navigation/emergency", {
                            shipId: ship.shipId,
                            idempotencyKey: createIdempotencyKey(),
                          }),
                        t("Notruf fehlgeschlagen."),
                      )
                    }
                  >
                    {t("Notruf: voller Tank für")} {ship.emergencyCredits.toLocaleString(language)}{" "}
                    {t("Credits")}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <details>
        <summary>
          {t("Reiseprotokoll")} ({travel.log.length})
        </summary>
        {travel.log.length ? (
          <ul>
            {travel.log.map((trip) => (
              <li key={trip.id}>
                <span>
                  {time.format(new Date(trip.finishedAt ?? trip.arrivesAt))}:{" "}
                  {shipName(trip.shipId)}, {originName(trip)} {t("nach")} {trip.destination.name},{" "}
                  {t("Treibstoff")}{" "}
                  {trip.fuelUsed.toLocaleString(language, { maximumFractionDigits: 1 })}
                  {trip.status === "cancelled" ? ` (${t("Kurs geändert")})` : ""}
                </span>
                <EventList events={trip.events} />
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("Noch keine Reise abgeschlossen.")}</p>
        )}
      </details>
    </section>
  );
}

/** Routes and markers on the map of the viewed sector. A fleet shows only its leading ship. */
export function TravelMapLayer({
  travel,
  viewed,
  placed,
  selected,
  onSelect,
}: {
  travel: TravelState;
  /** Drawn places of the systems, which can differ from the exact ones. */
  placed: ReadonlyMap<string, { x: number; y: number }>;
  viewed: { x: number; y: number; z: number };
  selected: TravelUnit | null;
  onSelect: (unit: TravelUnit) => void;
}) {
  const t = useTranslation();
  const now = useServerTime(travel);
  return (
    <g className="travel-layer">
      {groupShips(travel).map(({ fleet, ships }) => {
        const ship = ships[0]!;
        const { trip } = ship;
        const route = trip
          ? [trip.origin, trip.destination, ...(trip.stops ?? [])]
          : [ship.location];
        const levels = route.map((stop) => stop.sector.z);
        if (viewed.z < Math.min(...levels) || viewed.z > Math.max(...levels)) return null;
        const points = route.map((stop) => placed.get(stop.systemId) ?? mapPoint(stop, viewed));
        const [start, end = start] = points;
        const progress = trip ? tripProgress(trip, now) : 0;
        const x = start!.x + (end!.x - start!.x) * progress;
        const y = start!.y + (end!.y - start!.y) * progress;
        const unit: TravelUnit = fleet
          ? { kind: "fleet", id: fleet.id }
          : { kind: "ship", id: ship.shipId };
        const active = selected?.kind === unit.kind && selected.id === unit.id;
        const label = fleet ? t("Flotte") + " " + fleet.name : ship.name;
        return (
          <g key={ship.shipId}>
            {trip ? (
              <>
                <polyline
                  className="travelled"
                  points={`${start!.x},${start!.y} ${x},${y}`}
                  pointerEvents="none"
                />
                <polyline
                  points={[{ x, y }, ...points.slice(1)]
                    .map((point) => `${point.x},${point.y}`)
                    .join(" ")}
                  pointerEvents="none"
                />
              </>
            ) : null}
            <path
              // Seen from above with the bow towards the destination. A parked ship waits above the star.
              d="M0 -10L2.4 -3L8.5 4.5V7L2.6 5.2L1.6 8H-1.6L-2.6 5.2L-8.5 7V4.5L-2.4 -3Z"
              transform={
                trip
                  ? `translate(${x} ${y}) rotate(${(Math.atan2(end!.y - start!.y, end!.x - start!.x) * 180) / Math.PI + 90})`
                  : `translate(${x} ${y - 22})`
              }
              className={active ? "selected" : ""}
              role="button"
              tabIndex={0}
              aria-pressed={active}
              aria-label={label}
              onClick={() => onSelect(unit)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onSelect(unit);
              }}
            >
              <title>{label}</title>
            </path>
          </g>
        );
      })}
    </g>
  );
}

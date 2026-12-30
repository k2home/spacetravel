import { useEffect, useRef, useState } from "react";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { EncounterPanel } from "./EncounterPanel.js";
import {
  formatDuration,
  mapPoint,
  startsInOpenSpace,
  tripProgress,
  type SystemLocation,
  type Trip,
  type TravelState,
  type TravelingShip,
} from "./travelModel.js";

type Preview = {
  graphRevision: string;
  availableFuel: number;
  risk: { danger: "secure" | "guarded" | "dangerous"; attackChance: number };
  options: Array<{
    speedFactor: number;
    distance: number;
    durationSeconds: number;
    fuelRequired: number;
    affordable: boolean;
  }>;
};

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

/** Destination panel: pick a ship, compare speeds, then confirm the journey separately. */
export function TravelPanel({
  travel,
  destination,
  onChanged,
}: {
  travel: TravelState;
  destination: { sector: { x: number; y: number; z: number }; systemId: string };
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const [shipId, setShipId] = useState("");
  const [speedFactor, setSpeedFactor] = useState(1);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Kept after an unanswered request so that a manual retry cannot start a second journey.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const ship =
    travel.ships.find((entry) => entry.shipId === shipId) ??
    travel.ships.find((entry) => !entry.trip) ??
    travel.ships[0];
  const here = ship && !ship.trip && ship.location.systemId === destination.systemId;
  const target = {
    shipId: ship?.shipId ?? "",
    x: destination.sector.x,
    y: destination.sector.y,
    z: destination.sector.z,
    systemId: destination.systemId,
  };
  const preview = useApiResource<Preview>(
    ship && !here
      ? "/api/navigation/preview?" +
          new URLSearchParams(
            Object.entries(target).map(([key, value]) => [key, String(value)]),
          ).toString()
      : null,
  );
  // Refuelling, departure and arrival change the options.
  const condition = `${ship?.shipId}:${ship?.fuel}:${ship?.trip?.id}`;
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
  const option = preview.data?.options.find((entry) => entry.speedFactor === speedFactor);

  async function start() {
    if (!csrfToken || saving || !preview.data) return;
    const body = { ...target, speedFactor, graphRevision: preview.data.graphRevision };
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

  return (
    <section className="travel-panel" aria-label={t("Reise planen")}>
      <h3>{t("Reise planen")}</h3>
      <label>
        {t("Schiff")}
        <select value={ship.shipId} onChange={(event) => setShipId(event.target.value)}>
          {travel.ships.map((entry) => (
            <option key={entry.shipId} value={entry.shipId}>
              {entry.name} ({entry.trip ? t("Unterwegs") : entry.location.name})
            </option>
          ))}
        </select>
      </label>
      {ship.trip && !ship.trip.pausedAt ? (
        <p>
          {t(
            "Dieses Schiff ist unterwegs. Eine neue Reise beginnt an seiner aktuellen Position, unverbrauchter Treibstoff bleibt erhalten.",
          )}
        </p>
      ) : null}
      {here ? <p>{t("Dieses Schiff befindet sich in diesem System.")}</p> : null}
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
            {preview.data.risk.attackChance.toLocaleString(language, { style: "percent" })}
          </p>
          <fieldset>
            <legend>{t("Geschwindigkeit")}</legend>
            {preview.data.options.map((entry) => (
              <label key={entry.speedFactor}>
                <input
                  type="radio"
                  name="travel-speed"
                  checked={entry.speedFactor === speedFactor}
                  onChange={() => setSpeedFactor(entry.speedFactor)}
                />
                <span>
                  <strong>{Math.round(entry.speedFactor * 100)} %</strong>{" "}
                  {formatDuration(entry.durationSeconds)}, {t("Treibstoff")}{" "}
                  {entry.fuelRequired.toLocaleString(language, { maximumFractionDigits: 1 })}
                  {entry.affordable ? "" : " (" + t("reicht nicht") + ")"}
                </span>
              </label>
            ))}
          </fieldset>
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

/** All ships with location, arrival and fuel, plus the log of finished journeys. */
export function ShipLocations({
  travel,
  onShow,
  onChanged,
}: {
  travel: TravelState;
  onShow: (location: SystemLocation) => void;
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

  /** Course change back to the last visited system at normal speed. */
  async function turnBack(ship: TravelingShip) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setError("");
    const { sector, systemId } = ship.location;
    const target = { shipId: ship.shipId, ...sector, systemId };
    const query = new URLSearchParams(
      Object.entries(target).map(([key, value]) => [key, String(value)]),
    );
    try {
      const { graphRevision } = await apiRequest<Preview>(
        "/api/navigation/preview?" + query.toString(),
      );
      await apiRequest("/api/navigation/start", {
        method: "POST",
        csrfToken,
        body: { ...target, speedFactor: 1, graphRevision, idempotencyKey: createIdempotencyKey() },
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Umkehren fehlgeschlagen."));
    } finally {
      await onChanged();
      setSaving(false);
    }
  }

  async function refuel(ship: TravelingShip) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setError("");
    try {
      await apiRequest("/api/navigation/refuel", {
        method: "POST",
        csrfToken,
        body: { shipId: ship.shipId },
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("Auftanken fehlgeschlagen."));
    } finally {
      await onChanged();
      setSaving(false);
    }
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
        {travel.ships.map((ship) => (
          <li key={ship.shipId}>
            <div>
              <strong>{ship.name}</strong>
              {ship.trip ? (
                <>
                  <span>
                    {t("Unterwegs von")} {originName(ship.trip)} {t("nach")}{" "}
                    {ship.trip.destination.name}
                  </span>
                  <progress
                    value={tripProgress(ship.trip, now)}
                    max={1}
                    aria-label={t("Reisefortschritt")}
                  />
                  <span>
                    {ship.trip.pausedAt ? (
                      <strong>{t("Von Piraten angehalten")}</strong>
                    ) : (
                      <>
                        {t("Ankunft in")}{" "}
                        {formatDuration((Date.parse(ship.trip.arrivesAt) - now) / 1_000)} (
                        {time.format(new Date(ship.trip.arrivesAt))})
                      </>
                    )}
                  </span>
                </>
              ) : (
                <span>
                  {t("Standort")}: {ship.location.name}
                </span>
              )}
              <span>
                {t("Treibstoff")}:{" "}
                {ship.fuel.toLocaleString(language, { maximumFractionDigits: 1 })} / {ship.maxFuel}
              </span>
            </div>
            <div className="ship-location-actions">
              <button
                type="button"
                className="secondary-button"
                onClick={() => onShow(ship.trip?.destination ?? ship.location)}
              >
                {ship.trip ? t("Ziel auf Karte zeigen") : t("Auf Karte zeigen")}
              </button>
              {ship.trip ? (
                ship.trip.pausedAt ||
                ship.trip.destination.systemId === ship.location.systemId ? null : (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={saving || !csrfToken}
                    onClick={() => void turnBack(ship)}
                  >
                    {t("Umkehren nach")} {ship.location.name}
                  </button>
                )
              ) : (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={saving || !csrfToken || ship.fuel >= ship.maxFuel}
                  onClick={() => void refuel(ship)}
                >
                  {t("Auftanken")}
                </button>
              )}
            </div>
          </li>
        ))}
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

/** Routes and ship markers on the map of the viewed sector. */
export function TravelMapLayer({
  travel,
  viewed,
}: {
  travel: TravelState;
  viewed: { x: number; y: number; z: number };
}) {
  const now = useServerTime(travel);
  return (
    <g className="travel-layer" pointerEvents="none">
      {travel.ships.map((ship) => {
        const { trip } = ship;
        const from = trip?.origin ?? ship.location;
        const to = trip?.destination ?? ship.location;
        if (from.sector.z !== viewed.z && to.sector.z !== viewed.z) return null;
        const start = mapPoint(from, viewed);
        const end = mapPoint(to, viewed);
        const progress = trip ? tripProgress(trip, now) : 0;
        const x = start.x + (end.x - start.x) * progress;
        const y = start.y + (end.y - start.y) * progress;
        return (
          <g key={ship.shipId}>
            {trip ? <line x1={start.x} y1={start.y} x2={end.x} y2={end.y} /> : null}
            <path d={`M${x} ${y - 9}l5 -9h-10z`}>
              <title>{ship.name}</title>
            </path>
          </g>
        );
      })}
    </g>
  );
}

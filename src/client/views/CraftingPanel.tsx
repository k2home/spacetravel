import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { formatDuration } from "./travelModel.js";

type Place = "station" | "ship";
type Recipe = {
  id: string;
  itemName: string;
  output: number;
  seconds: number;
  blueprint: boolean;
  materials: Array<{ itemId: string; name: string; quantity: number }>;
};
type Job = {
  itemName: string;
  quantity: number;
  delivered: number;
  status: "running" | "finished";
  refined: number;
  startedAt: string;
  finishesAt: string;
};
type Crafting = {
  serverTime: string;
  maxRuns: number;
  shipDurationFactor: number;
  recipes: Recipe[];
  chances: { fine: number; superior: number };
  ships: Array<{
    shipId: string;
    places: Place[];
    stationDurationFactor: number;
    materials: Record<string, number>;
    job: Job | null;
  }>;
};

/** Recipes, available materials and the current job of the selected ship. */
export function CraftingPanel({
  shipId,
  onChanged,
}: {
  shipId: string;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Crafting>("/api/crafting");
  const [selectedPlace, setPlace] = useState<Place>("station");
  const [requestedRuns, setRuns] = useState(1);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  // Kept after an unanswered request so that a manual retry cannot start a second job.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const ship = data?.ships.find((entry) => entry.shipId === shipId);
  const job = ship?.job;
  const running = job?.status === "running";

  useEffect(() => {
    if (!running || !data) return;
    const offset = Date.parse(data.serverTime) - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const clock = window.setInterval(tick, 1_000);
    // Finished goods that do not fit wait for room, so keep looking at a moderate pace.
    const wait = Math.max(5_000, Date.parse(job.finishesAt) - Date.parse(data.serverTime) + 500);
    const timer = window.setTimeout(() => void reload(), Math.min(wait, 3_600_000));
    return () => {
      window.clearInterval(clock);
      window.clearTimeout(timer);
    };
  }, [running, job?.finishesAt, data, reload]);

  if (!data || !ship) {
    return error ? (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    ) : (
      <p role="status">{t("Rezepte werden geladen …")}</p>
    );
  }
  const place = ship.places.includes(selectedPlace) ? selectedPlace : ship.places[0];
  const runs = Math.min(Math.max(1, Math.trunc(requestedRuns)), data.maxRuns);
  const factor = place === "ship" ? data.shipDurationFactor : ship.stationDurationFactor;
  const remaining = job ? (Date.parse(job.finishesAt) - now) / 1_000 : 0;

  async function start(recipeId: string) {
    if (!csrfToken || saving || !place) return;
    const body = { shipId, recipeId, place, runs };
    const fingerprint = JSON.stringify(body);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setSaving(true);
    setActionError("");
    try {
      await apiRequest("/api/crafting/start", {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: key },
      });
      setPending(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) setPending(null);
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await Promise.all([reload(), onChanged()]);
      setSaving(false);
    }
  }

  return (
    <div className="mining-panel">
      <h3>{t("Herstellung")}</h3>
      {actionError ? (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {job ? (
        <div className="mining-operation" role="status">
          <span>
            {running ? t("In Arbeit") : t("Zuletzt hergestellt")}: {job.quantity} ×{" "}
            {t(job.itemName)}
            {job.refined ? ` · ${t("davon in besserer Qualität")}: ${job.refined}` : ""}
          </span>
          {running ? (
            <small>
              {remaining > 0
                ? t("Fertig in") + " " + formatDuration(remaining)
                : t("Fertig. Der Frachtraum hat nicht genug Platz für alles.")}
            </small>
          ) : null}
        </div>
      ) : null}
      {place ? (
        <div className="crafting-options">
          <label>
            {t("Werkstatt")}
            <select value={place} onChange={(event) => setPlace(event.target.value as Place)}>
              {ship.places.map((entry) => (
                <option key={entry} value={entry}>
                  {entry === "station" ? t("Station") : t("Bordwerkstatt")}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Durchläufe")}
            <input
              type="number"
              min={1}
              max={data.maxRuns}
              value={runs}
              onChange={(event) => setRuns(event.target.valueAsNumber || 1)}
            />
          </label>
          <small>
            {place === "station"
              ? t("Bis zur Fertigstellung bleibt das Schiff an der Station.")
              : t("An Bord dauert es länger, dafür kann das Schiff weiterreisen.")}
          </small>
        </div>
      ) : (
        <p>
          {t(
            "Zum Herstellen muss das Schiff an einer Station mit Werkstatt liegen oder eine Bordwerkstatt besitzen.",
          )}
        </p>
      )}
      <p>
        <small>
          {t("Chance auf bessere Module")}: {t("fein")} {Math.round(data.chances.fine * 100)} %,{" "}
          {t("meisterhaft")} {Math.round(data.chances.superior * 100)} %.{" "}
        </small>
        <Link className="text-link" to="/research">
          {t("Forschung und Baupläne")}
        </Link>
      </p>
      <ul>
        {data.recipes.map((recipe) => {
          const complete = recipe.materials.every(
            (material) => (ship.materials[material.itemId] ?? 0) >= material.quantity * runs,
          );
          return (
            <li key={recipe.id}>
              <div>
                <strong>
                  {recipe.output * runs} × {t(recipe.itemName)}
                </strong>
                {recipe.blueprint ? <span>{t("Aus einem Bauplan gelernt")}</span> : null}
                <span>
                  {recipe.materials
                    .map(
                      (material) =>
                        `${t(material.name)} ${ship.materials[material.itemId] ?? 0}/${material.quantity * runs}`,
                    )
                    .join(", ")}
                </span>
                <span>
                  {t("Dauer")}: {formatDuration(recipe.seconds * runs * factor)}
                </span>
              </div>
              <button
                type="button"
                disabled={saving || !csrfToken || running || !place || !complete}
                onClick={() => void start(recipe.id)}
              >
                {t("Herstellen")}
              </button>
            </li>
          );
        })}
      </ul>
      <p>
        <small>{t("Materialien und fertige Waren liegen im Frachtraum dieses Schiffs.")}</small>
      </p>
    </div>
  );
}

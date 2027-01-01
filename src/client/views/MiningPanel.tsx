import { fillIn, percentOf } from "../api/gameRules.js";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";
import { bodyType, orbitName } from "./places.js";
import { formatDuration } from "./travelModel.js";

type Forecast = {
  units: number;
  seconds: number;
  fillsHold: boolean;
  revenueMinorUnits: string | null;
};
type Operation = {
  forecast: Forecast | null;
  planetId: string;
  resourceName: string;
  unitsPerHour: number;
  minedUnits: number;
  status: "running" | "finished";
  finishReason: "stopped" | "cargo_full" | "depleted" | "module_missing" | null;
};
type Deposit = {
  forecast: Forecast;
  planetId: string;
  planetType: string;
  orbitalIndex: number;
  moonIndex: number | null;
  resourceId: string;
  resourceName: string;
  available: number;
  capacity: number;
  unitsPerHour: number;
  requiredModule: string;
  moduleInstalled: boolean;
  /** Speed without the module, 0 if that is not possible. */
  bareShare: number;
};
type MiningShip = {
  shipId: string;
  systemName: string;
  inTransit: boolean;
  operation: Operation | null;
  deposits: Deposit[];
};

/** When mining ends by itself, and what stations of the region pay for the result. */
function Outlook({ forecast }: { forecast: Forecast }) {
  const t = useTranslation();
  const { language } = usePreferences();
  if (forecast.units < 1) return null;
  return (
    <small>
      {forecast.fillsHold ? t("Frachtraum voll in etwa") : t("Vorkommen leer in etwa")}{" "}
      {formatDuration(forecast.seconds)} · {forecast.units.toLocaleString(language)}{" "}
      {t("Einheiten")}
      {forecast.revenueMinorUnits
        ? ` · ${t("Erlös in der Region etwa")} ${formatMoney(forecast.revenueMinorUnits, 2, language)} Credits`
        : ""}
    </small>
  );
}

/** Deposits in the system of the selected ship and its automatic mining operation. */
export function MiningPanel({
  shipId,
  onChanged,
}: {
  shipId: string;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<{ ships: MiningShip[] }>("/api/mining");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  // Kept after an unanswered request so that a manual retry cannot start mining twice.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const ship = data?.ships.find((entry) => entry.shipId === shipId);
  const running = ship?.operation?.status === "running";

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => void reload(), 30_000);
    return () => window.clearInterval(timer);
  }, [running, reload]);

  const moduleNames: Record<string, string> = {
    "mining-laser": t("Bergbaulaser"),
    "gas-collector": t("Gassammler"),
  };
  const reasons: Record<NonNullable<Operation["finishReason"]>, string> = {
    stopped: t("Abbau beendet."),
    cargo_full: t("Der Frachtraum ist voll."),
    depleted: t("Das Vorkommen ist erschöpft und regeneriert sich mit der Zeit."),
    module_missing: t("Das nötige Abbaumodul ist nicht mehr eingebaut."),
  };

  async function run(path: string, method: "POST" | "PUT", body: Record<string, unknown>) {
    if (!csrfToken || saving) return;
    const fingerprint = JSON.stringify([path, body]);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setSaving(true);
    setActionError("");
    try {
      await apiRequest(path, { method, csrfToken, body: { ...body, idempotencyKey: key } });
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

  if (error && !data) {
    return (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    );
  }
  if (!ship) return <p role="status">{t("Vorkommen werden geladen …")}</p>;
  const { operation } = ship;
  return (
    <div className="mining-panel">
      <h3>{t("Rohstoffabbau")}</h3>
      {actionError ? (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {operation ? (
        <div className="mining-operation" role="status">
          <span>
            {running ? t("Abbau läuft") : t("Letzter Abbau")}: {t(operation.resourceName)},{" "}
            {operation.minedUnits.toLocaleString(language)} {t("Einheiten")}
          </span>
          {running && operation.forecast ? <Outlook forecast={operation.forecast} /> : null}
          {operation.finishReason ? <small>{reasons[operation.finishReason]}</small> : null}
          {running ? (
            <button
              type="button"
              disabled={saving || !csrfToken}
              onClick={() => void run("/api/mining/stop", "POST", { shipId })}
            >
              {t("Abbau beenden")}
            </button>
          ) : null}
        </div>
      ) : null}
      {ship.inTransit ? (
        <p>{t("Während einer Reise ist kein Abbau möglich.")}</p>
      ) : (
        <>
          <p>
            {t("Vorkommen bei")} {ship.systemName}
          </p>
          {ship.deposits.length === 0 ? (
            <p>
              {t("Hier gibt es keine abbaubaren Vorkommen.")}{" "}
              <Link to="/galaxy">{t("Anderes System suchen")}</Link>
            </p>
          ) : null}
          <ul>
            {ship.deposits.map((deposit) => (
              <li key={deposit.planetId + deposit.resourceId}>
                <div>
                  <strong>{t(deposit.resourceName)}</strong>
                  <span>
                    {bodyType(t, deposit.planetType, deposit.moonIndex)}, {orbitName(t, deposit)}
                  </span>
                  <span>
                    {deposit.available.toLocaleString(language)} /{" "}
                    {deposit.capacity.toLocaleString(language)} {t("Einheiten")},{" "}
                    {deposit.unitsPerHour} {t("pro Stunde")}
                  </span>
                  {running ? null : <Outlook forecast={deposit.forecast} />}
                </div>
                {!deposit.moduleInstalled && deposit.bareShare > 0 ? (
                  <small>
                    {fillIn(t("Ohne passendes Modul mit {percent} % Tempo"), {
                      percent: percentOf(deposit.bareShare),
                    })}
                  </small>
                ) : null}
                {deposit.moduleInstalled || deposit.bareShare > 0 ? (
                  <button
                    type="button"
                    disabled={saving || !csrfToken || running || deposit.available < 1}
                    onClick={() =>
                      void run("/api/mining/start", "POST", {
                        shipId,
                        planetId: deposit.planetId,
                        resourceId: deposit.resourceId,
                      })
                    }
                  >
                    {t("Abbauen")}
                  </button>
                ) : null}
                {deposit.moduleInstalled ? null : (
                  <button
                    type="button"
                    disabled={saving || !csrfToken || running}
                    onClick={() =>
                      void run("/api/ships/modules", "PUT", {
                        shipId,
                        moduleId: deposit.requiredModule,
                      })
                    }
                  >
                    {t("Einbauen")}: {moduleNames[deposit.requiredModule] ?? deposit.requiredModule}
                  </button>
                )}
              </li>
            ))}
          </ul>
          <p>
            <small>
              {t(
                "Bergbaulaser und Gassammler gehören zur Grundausstattung und belegen denselben Modulplatz.",
              )}
            </small>
          </p>
        </>
      )}
    </div>
  );
}

import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { orbitName } from "./places.js";

type Exploration = {
  status: "unknown" | "known" | "explored";
  ships: Array<{ id: string; name: string; level: 1 | 2 }>;
  survey: { level: 1 | 2; scannedAt: string } | null;
  locations: Array<{
    id: string;
    type: string;
    visited: boolean;
    finds: Array<{ itemName: string; quantity: number }>;
    secret:
      | { solved: false; keyName: string; keys: number }
      | { solved: true; finder: string | null; itemName: string }
      | null;
  }>;
  published: { level: 1 | 2; scannedAt: string; playerName: string | null } | null;
  probes: Array<{ id: string; name: string }>;
  hiddenLocations: number;
  deposits: Array<{
    planetId: string;
    orbitalIndex: number;
    moonIndex: number | null;
    resourceNames: string[];
  }>;
};

export function ExplorationPanel({
  sector,
  systemId,
  onScanned,
}: {
  sector: { x: string; y: string; z: string };
  systemId: string;
  onScanned: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { account, csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Exploration>(
    account
      ? "/api/exploration/system?" + new URLSearchParams({ systemId, ...sector }).toString()
      : null,
  );
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");

  if (!account) {
    return (
      <section className="system-info-card exploration">
        <h2>{t("Erkundung")}</h2>
        <Link to="/login">{t("Anmelden, um zu entdecken")}</Link>
      </section>
    );
  }
  const ship = data?.ships.find((entry) => entry.id === selected) ?? data?.ships[0];
  const statuses: Record<Exploration["status"], string> = {
    unknown: t("Unbekannt"),
    known: t("Bekannt"),
    explored: t("Vollständig erkundet"),
  };

  async function run(
    action: "scan" | "investigate" | "solve" | "probe" | "adopt",
    extra: Record<string, string> = {},
  ) {
    if (!csrfToken || busy) return;
    setBusy(true);
    setActionError("");
    try {
      await apiRequest("/api/exploration/" + action, {
        method: "POST",
        csrfToken,
        body: {
          x: Number(sector.x),
          y: Number(sector.y),
          z: Number(sector.z),
          systemId,
          shipId: ship?.id,
          ...extra,
        },
      });
      if (action === "scan") await onScanned();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <section className="system-info-card exploration" aria-busy={busy}>
      <h2>{t("Erkundung")}</h2>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {!data && !error ? <p role="status">{t("Erkundungsdaten werden geladen …")}</p> : null}
      {data ? (
        <>
          <p>
            {t("Status")}: <strong>{statuses[data.status]}</strong>
            {data.survey ? (
              <>
                {" · "}
                {data.survey.level === 2 ? t("Tiefenscan") : t("Einfacher Scan")},{" "}
                {new Date(data.survey.scannedAt).toLocaleString(language, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </>
            ) : null}
          </p>
          {data.ships.length > 1 ? (
            <label>
              {t("Schiff")}{" "}
              <select value={ship?.id} onChange={(event) => setSelected(event.target.value)}>
                {data.ships.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {ship ? (
            <button
              type="button"
              className="primary-button"
              disabled={busy || !csrfToken}
              onClick={() => void run("scan")}
            >
              {ship.level === 2 ? t("Tiefenscan starten") : t("System scannen")}
            </button>
          ) : (
            <p>{t("Zum Scannen und Untersuchen muss eines deiner Schiffe hier sein.")}</p>
          )}
          {data.probes.map((entry) => (
            <button
              key={entry.id}
              type="button"
              className="secondary-button"
              disabled={busy || !csrfToken}
              onClick={() => void run("probe", { shipId: entry.id })}
            >
              {t("Sonde starten von")} {entry.name}
            </button>
          ))}
          {data.published ? (
            <p>
              {data.published.level === 2
                ? t("Es gibt veröffentlichte Daten eines Tiefenscans.")
                : t("Es gibt veröffentlichte Daten eines einfachen Scans.")}{" "}
              {data.published.playerName ? `${t("Quelle")}: ${data.published.playerName}. ` : ""}
              <button
                type="button"
                className="secondary-button"
                disabled={busy || !csrfToken}
                onClick={() => void run("adopt")}
              >
                {t("Ins Logbuch übernehmen")}
              </button>
            </p>
          ) : null}
          {data.locations.length ? (
            <>
              <h3>{t("Gefundene Orte")}</h3>
              <ul className="exploration-list">
                {data.locations.map((location) => (
                  <li key={location.id}>
                    <span>
                      {t(location.type)}
                      {location.finds.length ? (
                        <small>
                          {t("Fund")}:{" "}
                          {location.finds
                            .map((find) => `${find.quantity} × ${t(find.itemName)}`)
                            .join(", ")}
                        </small>
                      ) : null}
                      {location.secret?.solved ? (
                        <small>
                          {t(location.secret.itemName)}:{" "}
                          {t("einmalig in der Galaxie, gefunden von")}{" "}
                          {location.secret.finder ?? t("unbekannt")}
                        </small>
                      ) : null}
                      {location.secret && !location.secret.solved ? (
                        <>
                          <small>
                            {t(
                              "Dieser Ort birgt ein Geheimnis. Zum Lösen brauchst du einen Tiefenscanner und im Frachtraum:",
                            )}{" "}
                            {location.secret.keys} × {t(location.secret.keyName)}
                          </small>
                          {ship ? (
                            <button
                              type="button"
                              className="secondary-button"
                              disabled={busy || !csrfToken || ship.level < 2}
                              onClick={() => void run("solve", { locationId: location.id })}
                            >
                              {t("Geheimnis lösen")}
                            </button>
                          ) : null}
                        </>
                      ) : null}
                    </span>
                    {location.visited ? (
                      <small>{t("Untersucht")}</small>
                    ) : ship ? (
                      <button
                        type="button"
                        className="secondary-button"
                        disabled={busy || !csrfToken}
                        onClick={() => void run("investigate", { locationId: location.id })}
                      >
                        {t("Untersuchen")}
                      </button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {data.hiddenLocations > 0 ? (
            <p>
              {t("Unklare Signale")}: {data.hiddenLocations}.{" "}
              {t("Ein Tiefenscanner aus Werft oder Werkstatt zeigt, was dahintersteckt.")}
            </p>
          ) : null}
          {data.deposits.length ? (
            <>
              <h3>{t("Rohstoffvorkommen")}</h3>
              <ul className="exploration-list">
                {data.deposits.map((planet) => (
                  <li key={planet.planetId}>
                    <span>{orbitName(t, planet)}</span>
                    <span>{planet.resourceNames.map((name) => t(name)).join(", ")}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <Link to="/logbook">{t("Zum Logbuch")}</Link>
        </>
      ) : null}
    </section>
  );
}

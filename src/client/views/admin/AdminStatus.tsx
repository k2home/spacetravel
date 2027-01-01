import { useState } from "react";
import { apiRequest } from "../../api/http.js";
import { useApiResource } from "../../api/useApiResource.js";
import { useAuth } from "../../auth/AuthProvider.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { AdminMail } from "./AdminMail.js";
import { LoadState, Notice, ReasonForm, useAdminAction, useFormats } from "./tools.js";

type Status = {
  startedAt: string;
  memoryMegabytes: number;
  requests: {
    total: number;
    rejected: number;
    failed: number;
    averageMs: number;
    slowestMs: number;
  };
  jobs: Array<{
    name: string;
    intervalMs: number;
    runs: number;
    failures: number;
    running: number;
    lastStartedAt: string | null;
    lastDurationMs: number | null;
    lastFailedAt: string | null;
  }>;
  errors: Array<{ at: string; source: string; details: Record<string, unknown> }>;
  failedWork: Array<{
    job: string;
    itemId: string;
    attempts: number;
    details: Record<string, unknown>;
    firstFailedAt: string;
    lastFailedAt: string;
    retryAt: string | null;
  }>;
  liveConnections: number;
  databaseMs: number;
  databaseMegabytes: number;
  databaseConnections: number;
  players: number;
  activePlayers: number;
  runningTrips: number;
  world: {
    sectors: number;
    systems: number;
    stations: number;
    generatorVersions: number[];
    politicsHoursBehind: number | null;
    economyHoursBehind: number | null;
  };
};

export function AdminStatus() {
  const t = useTranslation();
  const { date, number } = useFormats();
  const { data, loading, error, reload } = useApiResource<Status>("/api/admin/status");
  if (!data) return <LoadState loading={loading} error={error} />;
  const behind = (hours: number | null) =>
    hours === null
      ? t("noch nicht gestartet")
      : hours <= 1
        ? t("aktuell")
        : `${number(hours)} ${t("Stunden im Rückstand")}`;
  const facts = (entries: Array<[string, string | number]>) => (
    <dl className="admin-facts">
      {entries.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{typeof value === "number" ? number(value) : value}</dd>
        </div>
      ))}
    </dl>
  );
  return (
    <>
      <article className="market-station">
        <h2>{t("Server")}</h2>
        <button type="button" disabled={loading} onClick={() => void reload()}>
          {t("Aktualisieren")}
        </button>
        <LoadState loading={false} error={error} />
        {facts([
          [t("Läuft seit"), date(data.startedAt)],
          [t("Arbeitsspeicher"), `${number(data.memoryMegabytes)} MB`],
          [t("Live-Verbindungen"), data.liveConnections],
          [t("Anfragen"), data.requests.total],
          [t("Abgelehnte Anfragen"), data.requests.rejected],
          [t("Fehlgeschlagene Anfragen"), data.requests.failed],
          [t("Antwortzeit im Mittel"), `${number(data.requests.averageMs)} ms`],
          [t("Langsamste Antwort"), `${number(data.requests.slowestMs)} ms`],
          [t("Größe der Datenbank"), `${number(data.databaseMegabytes)} MB`],
          [t("Datenbankverbindungen"), data.databaseConnections],
        ])}
        <h3>{t("Spielwelt")}</h3>
        {facts([
          [t("Konten"), data.players],
          [t("Heute aktiv"), data.activePlayers],
          [t("Laufende Flüge"), data.runningTrips],
          [t("Entdeckte Sektoren"), data.world.sectors],
          [t("Systeme"), data.world.systems],
          [t("Stationen"), data.world.stations],
          [t("Version der Galaxie"), data.world.generatorVersions.join(", ") || "–"],
          [t("Politik"), behind(data.world.politicsHoursBehind)],
          [t("Wirtschaft"), behind(data.world.economyHoursBehind)],
        ])}
        <Diagnostics />
      </article>
      <article className="market-station">
        <h2>{t("Hintergrundaufgaben")}</h2>
        <div className="admin-table">
          <table>
            <thead>
              <tr>
                <th scope="col">{t("Aufgabe")}</th>
                <th scope="col">{t("Abstand")}</th>
                <th scope="col">{t("Läufe")}</th>
                <th scope="col">{t("Fehler")}</th>
                <th scope="col">{t("Letzter Lauf")}</th>
                <th scope="col">{t("Dauer")}</th>
              </tr>
            </thead>
            <tbody>
              {data.jobs.map((job) => (
                <tr key={job.name}>
                  <td>{job.name}</td>
                  <td>{number(job.intervalMs / 1_000)} s</td>
                  <td>{number(job.runs)}</td>
                  <td className={job.failures ? "supply-short" : undefined}>
                    {number(job.failures)}
                  </td>
                  <td>{date(job.lastStartedAt)}</td>
                  <td>{job.lastDurationMs === null ? "–" : `${number(job.lastDurationMs)} ms`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <FailedWork entries={data.failedWork} reload={reload} />
        <h3>{t("Letzte Fehler")}</h3>
        {data.errors.length === 0 ? <p>{t("Seit dem Start gab es keine Fehler.")}</p> : null}
        <ul className="admin-log">
          {data.errors.map((entry, index) => (
            <li key={entry.at + index}>
              <details>
                <summary>
                  {date(entry.at)} · {entry.source} · {String(entry.details.error ?? "")}
                </summary>
                <pre>{JSON.stringify(entry.details, null, 2)}</pre>
              </details>
            </li>
          ))}
        </ul>
      </article>
      <AdminMail />
      <ServerUpdate />
    </>
  );
}

/** Due work that failed, for example an arrival. Everything else goes on without it. */
function FailedWork({
  entries,
  reload,
}: {
  entries: Status["failedWork"];
  reload: () => Promise<void>;
}) {
  const t = useTranslation();
  const { date, number } = useFormats();
  const { busy, notice, send } = useAdminAction(reload);
  return (
    <>
      <h3>{t("Zurückgestellte Arbeit")}</h3>
      <Notice value={notice} />
      {entries.length === 0 ? <p>{t("Keine Arbeit ist zurückgestellt.")}</p> : null}
      <ul className="admin-log">
        {entries.map((entry) => (
          <li key={entry.job + entry.itemId}>
            <details>
              <summary>
                {entry.job} · {t("Versuche")}: {number(entry.attempts)} ·{" "}
                {entry.retryAt
                  ? `${t("Nächster Versuch")}: ${date(entry.retryAt)}`
                  : t("Wartet auf dich")}
              </summary>
              <p>
                {t("Zuerst")}: {date(entry.firstFailedAt)} · {t("Zuletzt")}:{" "}
                {date(entry.lastFailedAt)}
              </p>
              <pre>{JSON.stringify({ id: entry.itemId, ...entry.details }, null, 2)}</pre>
              <ReasonForm
                title={t("Erneut versuchen")}
                action={t("Starten")}
                busy={busy}
                onSubmit={(reason) =>
                  void send("/api/admin/work/retry", {
                    job: entry.job,
                    itemId: entry.itemId,
                    reason,
                  })
                }
              />
            </details>
          </li>
        ))}
      </ul>
    </>
  );
}

function Diagnostics() {
  const t = useTranslation();
  const [requested, setRequested] = useState(false);
  const { data, loading, error, reload } = useApiResource<Record<string, number>>(
    requested ? "/api/admin/diagnostics" : null,
  );
  const names: Record<string, string> = {
    invalidPlayerVersions: t("Ungültige Spielstände"),
    invalidWorldSectors: t("Ungültige Sektoren"),
    expiredPendingIdempotency: t("Hängengebliebene Vorgänge"),
    duplicateWorldEvents: t("Doppelte Ereignisse"),
    inventoryCapacityViolations: t("Überfüllte Lager"),
    inventoryOperationsWithoutEvents: t("Lagerbewegungen ohne Beleg"),
  };
  const problems = Object.entries(data ?? {}).filter(([, count]) => count > 0);
  return (
    <>
      <button
        type="button"
        disabled={loading}
        onClick={() => (requested ? void reload() : setRequested(true))}
      >
        {t("Daten prüfen")}
      </button>
      <LoadState loading={loading} error={error} />
      {data && !loading ? (
        problems.length ? (
          <ul role="status">
            {problems.map(([key, count]) => (
              <li key={key}>
                {names[key] ?? key}: {count}
              </li>
            ))}
          </ul>
        ) : (
          <p role="status">{t("Die Prüfung hat keine Unstimmigkeiten gefunden.")}</p>
        )
      ) : null}
    </>
  );
}

function ServerUpdate() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ status?: string; message?: string } | null>(null);
  const [failure, setFailure] = useState("");
  async function run(start: boolean) {
    setBusy(true);
    setFailure("");
    try {
      setState(
        start
          ? await apiRequest("/api/admin/update", { method: "POST", csrfToken })
          : await apiRequest("/api/admin/update/status"),
      );
    } catch (cause) {
      const fallback = start
        ? t("Update konnte nicht gestartet werden.")
        : t("Update-Status konnte nicht geladen werden.");
      setFailure(cause instanceof Error ? cause.message : fallback);
    } finally {
      setBusy(false);
    }
  }
  return (
    <article className="market-station">
      <h2>{t("Server aktualisieren")}</h2>
      <p>
        {t(
          "Das Update lädt den neuesten Stand des installierten GitHub-Branches. Vor dem Update wird automatisch ein PostgreSQL-Backup erstellt.",
        )}
      </p>
      <div className="admin-form">
        <button type="button" disabled={busy || !csrfToken} onClick={() => void run(true)}>
          {t("Update starten")}
        </button>
        <button type="button" disabled={busy} onClick={() => void run(false)}>
          {t("Status aktualisieren")}
        </button>
      </div>
      {state ? (
        <p role="status">
          {t("Status")}: {state.status ?? "–"}
          {state.message ? ` · ${state.message}` : ""}
        </p>
      ) : null}
      {failure ? (
        <p className="form-error" role="alert">
          {failure}
        </p>
      ) : null}
    </article>
  );
}

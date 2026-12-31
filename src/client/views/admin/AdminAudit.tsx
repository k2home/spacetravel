import { useState } from "react";
import { readApi } from "../../api/http.js";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { LoadState, useFormats } from "./tools.js";

type Event = {
  id: number;
  occurredAt: string;
  actorName: string | null;
  action: string;
  targetName: string | null;
  metadata: Record<string, string | number | boolean>;
};
/** Administrators can change the size of a page, but not below this. */
const smallestPage = 10;

export function AuditList({ playerId }: { playerId?: string }) {
  const t = useTranslation();
  const { date } = useFormats();
  const path = (before: number) =>
    `/api/admin/audit?${playerId ? `playerId=${playerId}&` : ""}before=${before}` as const;
  const { data, loading, error } = useApiResource<{ events: Event[] }>(path(0));
  const [older, setOlder] = useState<Event[]>([]);
  const [finished, setFinished] = useState(false);
  const [failure, setFailure] = useState<Error | null>(null);
  const actions: Record<string, string> = {
    "account.bootstrap_admin.created": t("Erstes Administratorkonto angelegt"),
    "account.deleted": t("Konto gelöscht"),
    "account.deletion.requested": t("Löschung beantragt"),
    "account.deletion.withdrawn": t("Löschung zurückgenommen"),
    "account.invite.created": t("Einladung erstellt"),
    "account.invite.revoked": t("Einladung widerrufen"),
    "account.login": t("Angemeldet"),
    "account.login.failed": t("Anmeldung fehlgeschlagen"),
    "account.logout": t("Abgemeldet"),
    "account.password_reset.completed": t("Passwort zurückgesetzt"),
    "account.password_reset.requested": t("Neues Passwort angefordert"),
    "account.profile.updated": t("Profil geändert"),
    "account.registered": t("Registriert"),
    "account.role.changed": t("Rolle geändert"),
    "account.session.revoked": t("Sitzung beendet"),
    "account.status.changed": t("Kontostatus geändert"),
    "chat.message.removed": t("Chatnachricht entfernt"),
    "faction.relation": t("Beziehung zweier Fraktionen geändert"),
    "incident.stopped": t("Ereignis beendet"),
    "incident.triggered": t("Ereignis ausgelöst"),
    "money.corrected": t("Guthaben korrigiert"),
    "report.closed": t("Meldung erledigt"),
    "settings.changed": t("Spielwerte geändert"),
    "station.edited": t("Station geändert"),
    "work.retried": t("Fehlgeschlagene Arbeit erneut gestartet"),
  };
  // The newest page may have moved on since older ones were loaded.
  const first = data?.events ?? [];
  const lastId = first.at(-1)?.id ?? 0;
  const events = [...first, ...older.filter((event) => event.id < lastId)];
  async function more() {
    setFailure(null);
    try {
      const next = await readApi<{ events: Event[] }>(path(events.at(-1)!.id));
      setOlder([...events.filter((event) => event.id < lastId), ...next.events]);
      setFinished(next.events.length < first.length);
    } catch (cause) {
      setFailure(cause instanceof Error ? cause : new Error(String(cause)));
    }
  }
  return (
    <>
      <LoadState loading={loading && !data} error={error ?? failure} />
      {data && events.length === 0 ? <p>{t("Noch keine Einträge.")}</p> : null}
      <ul className="admin-log">
        {events.map((event) => (
          <li key={event.id}>
            <div>
              <strong>{actions[event.action] ?? event.action}</strong>
              <small>
                {date(event.occurredAt)} · {event.actorName ?? t("System")}
                {event.targetName ? ` · ${t("Betrifft")}: ${event.targetName}` : ""}
              </small>
              {typeof event.metadata.reason === "string" ? (
                <span>
                  {t("Begründung")}: {event.metadata.reason}
                </span>
              ) : null}
              <small>
                {Object.entries(event.metadata)
                  .filter(([key]) => key !== "reason")
                  .map(([key, value]) => `${key}: ${String(value)}`)
                  .join(" · ")}
              </small>
            </div>
          </li>
        ))}
      </ul>
      {!finished && first.length >= smallestPage ? (
        <button type="button" onClick={() => void more()}>
          {t("Ältere Einträge")}
        </button>
      ) : null}
    </>
  );
}

export function AdminAudit() {
  const t = useTranslation();
  return (
    <article className="market-station">
      <h2>{t("Protokoll")}</h2>
      <AuditList />
    </article>
  );
}

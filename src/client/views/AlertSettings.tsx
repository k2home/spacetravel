import { useEffect, useState, type FormEvent } from "react";
import { alertKinds, type AlertKind } from "../../shared/alerts.js";
import type { AlertSettingsView } from "../../server/alerts/service.js";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { pushActive, pushSupported, startPush, stopPush } from "../app/push.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import "./AlertSettings.css";

/** What most players want to know first. */
const usualKinds: readonly AlertKind[] = ["danger", "travel", "work", "people"];

function useKindWords(): Record<AlertKind, readonly [name: string, examples: string]> {
  const t = useTranslation();
  return {
    danger: [t("Gefahr"), t("Angriffe, Überfälle auf Basen, nötige Entscheidungen")],
    travel: [t("Reisen und Aufträge"), t("Ankunft, Halt, beendete Schiffsaufträge")],
    work: [t("Arbeit"), t("Abbau, Bau und Forschung beendet")],
    trade: [t("Handel"), t("Verkäufe, Transporte, Tauschvorschläge")],
    people: [t("Mitspieler"), t("Private Nachrichten und Freundschaftsanfragen")],
    crew: [t("Crew"), t("Aufgaben, Termine, Abstimmungen, Einsätze")],
    progress: [t("Erfolge"), t("Erfolge, Baupläne, Ergebnisse von Ereignissen")],
  };
}

export function AlertSettings() {
  const t = useTranslation();
  const words = useKindWords();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const resource = useApiResource<AlertSettingsView>("/api/alerts");
  const [saved, setSaved] = useState<AlertSettingsView | null>(null);
  const [active, setActive] = useState(false);
  const [code, setCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const settings = saved ?? resource.data;
  useEffect(() => {
    void pushActive().then(setActive, () => setActive(false));
  }, []);
  if (!settings || !csrfToken) {
    return resource.error ? (
      <div className="settings-group">
        <h2>{t("Benachrichtigungen")}</h2>
        <p role="alert">{resource.error.message}</p>
      </div>
    ) : null;
  }
  const { push, mail } = settings;
  const pushPossible = push.publicKey !== null && pushSupported();

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setMessage("");
    try {
      await action();
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : t("Das hat nicht geklappt."));
    } finally {
      setBusy(false);
    }
  }
  const save = async (next: { push: readonly AlertKind[]; mail: readonly AlertKind[] }) =>
    setSaved(
      await apiRequest<AlertSettingsView>("/api/alerts", {
        method: "POST",
        body: { ...next, language },
        csrfToken,
      }),
    );
  const toggle = (way: "push" | "mail", kind: AlertKind) => {
    const kinds = settings[way].kinds;
    const next = kinds.includes(kind) ? kinds.filter((entry) => entry !== kind) : [...kinds, kind];
    void run(() => save({ push: push.kinds, mail: mail.kinds, [way]: next }));
  };
  const switchBrowser = () =>
    run(async () => {
      if (active) {
        await stopPush(csrfToken);
        setActive(false);
        return;
      }
      if (!(await startPush(push.publicKey!, csrfToken))) {
        setMessage(
          t("Dein Browser erlaubt keine Meldungen. Gib sie in den Einstellungen der Seite frei."),
        );
        return;
      }
      setActive(true);
      if (push.kinds.length === 0) await save({ push: usualKinds, mail: mail.kinds });
    });
  const requestCode = () =>
    run(async () => {
      await apiRequest("/api/alerts/code", { method: "POST", body: { language }, csrfToken });
      setCode("");
    });
  const confirmCode = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      setSaved(
        await apiRequest<AlertSettingsView>("/api/alerts/confirm", {
          method: "POST",
          body: { code },
          csrfToken,
        }),
      );
      setCode(null);
    });
  };

  return (
    <div className="settings-group">
      <h2>{t("Benachrichtigungen")}</h2>
      <p>{t("Erfahre auch bei geschlossenem Spiel, was passiert ist.")}</p>
      {pushPossible ? (
        <button
          type="button"
          className="secondary-button"
          disabled={busy}
          aria-pressed={active}
          onClick={() => void switchBrowser()}
        >
          {active
            ? t("Meldungen in diesem Browser ausschalten")
            : t("Meldungen in diesem Browser einschalten")}
        </button>
      ) : (
        <p>
          {push.publicKey === null || !window.isSecureContext
            ? t("Meldungen im Browser brauchen eine Adresse mit HTTPS.")
            : t(
                "Dieser Browser kann keine Meldungen zeigen. Auf iPhone und iPad klappt es, wenn du das Spiel als App installierst.",
              )}
        </p>
      )}
      {!mail.available ? (
        <p>{t("Dieser Server verschickt keine E-Mails.")}</p>
      ) : mail.confirmed ? null : code === null ? (
        <>
          <p>{t("Für Meldungen per E-Mail bestätigst du einmal deine Adresse.")}</p>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => void requestCode()}
          >
            {t("Code per E-Mail schicken")}
          </button>
        </>
      ) : (
        <form className="alert-code" onSubmit={confirmCode}>
          <label>
            {t("Code aus der E-Mail")}
            <input
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(event) => setCode(event.target.value)}
            />
          </label>
          <button className="secondary-button" disabled={busy}>
            {t("Adresse bestätigen")}
          </button>
        </form>
      )}
      {message ? <p role="alert">{message}</p> : null}
      <table className="alert-kinds">
        <thead>
          <tr>
            <th scope="col">{t("Art")}</th>
            <th scope="col">{t("Browser")}</th>
            <th scope="col">{t("E-Mail")}</th>
          </tr>
        </thead>
        <tbody>
          {alertKinds.map((kind) => (
            <tr key={kind}>
              <th scope="row">
                {words[kind][0]}
                <small>{words[kind][1]}</small>
              </th>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${words[kind][0]}: ${t("Browser")}`}
                  checked={push.kinds.includes(kind)}
                  disabled={busy || push.publicKey === null}
                  onChange={() => toggle("push", kind)}
                />
              </td>
              <td>
                <input
                  type="checkbox"
                  aria-label={`${words[kind][0]}: ${t("E-Mail")}`}
                  checked={mail.kinds.includes(kind)}
                  disabled={busy || !mail.available || !mail.confirmed}
                  onChange={() => toggle("mail", kind)}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        {t(
          "E-Mails sammeln die Ereignisse und kommen nur, wenn du sie nicht schon im Spiel gelesen hast.",
        )}
      </p>
    </div>
  );
}

import { useRef, useState, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import "./FeedbackButton.css";

export type Feedback = ApiResponses["/api/feedback"]["feedback"][number];
type Kind = Feedback["kind"];

export function useFeedbackKinds(): Record<Kind, string> {
  const t = useTranslation();
  return {
    bug: t("Fehler im Spiel"),
    idea: t("Idee oder Wunsch"),
    balance: t("Zu leicht, zu schwer oder zu teuer"),
    praise: t("Das gefällt mir"),
  };
}

/** Opens a form on every page, so that an impression is written down where it arises. */
export function FeedbackButton() {
  const t = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="account-link feedback-button"
        aria-haspopup="dialog"
        aria-label={t("Rückmeldung")}
        onClick={() => {
          setOpen(true);
          dialog.current?.showModal();
        }}
      >
        <span aria-hidden="true">✎</span> <span className="feedback-label">{t("Rückmeldung")}</span>
      </button>
      <dialog
        ref={dialog}
        className="feedback-dialog"
        aria-labelledby="feedback-title"
        onClose={() => setOpen(false)}
      >
        {open ? <FeedbackForm onClose={() => dialog.current?.close()} /> : null}
      </dialog>
    </>
  );
}

function FeedbackForm({ onClose }: { onClose: () => void }) {
  const t = useTranslation();
  const kinds = useFeedbackKinds();
  const { csrfToken } = useAuth();
  const { pathname } = useLocation();
  const earlier = useApiResource<ApiResponses["/api/feedback"]>("/api/feedback");
  const [kind, setKind] = useState<Kind>("idea");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await apiRequest("/api/feedback", {
        method: "POST",
        csrfToken,
        body: { kind, text: text.trim(), page: pathname },
      });
      setText("");
      setNotice({ text: t("Danke! Deine Rückmeldung ist angekommen."), failed: false });
      await earlier.reload();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : t("Die Aktion ist fehlgeschlagen.");
      setNotice({ text: message, failed: true });
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <header>
        <h2 id="feedback-title">{t("Rückmeldung zum Spiel")}</h2>
        <button type="button" className="secondary-button" onClick={onClose}>
          {t("Schließen")}
        </button>
      </header>
      <form className="admin-form" onSubmit={(event) => void submit(event)}>
        <label>
          {t("Worum geht es?")}
          <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
            {(Object.keys(kinds) as Kind[]).map((key) => (
              <option key={key} value={key}>
                {kinds[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Was möchtest du uns sagen?")}
          <textarea
            value={text}
            required
            maxLength={1_000}
            rows={5}
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <small>
          {t(
            "Die Verwaltung sieht deinen Spielernamen, diesen Text und auf welcher Seite du gerade bist.",
          )}
        </small>
        <button
          type="submit"
          className="primary-button"
          disabled={busy || !csrfToken || !text.trim()}
        >
          {t("Absenden")}
        </button>
      </form>
      {notice ? (
        <p
          className={notice.failed ? "form-error" : "form-success"}
          role={notice.failed ? "alert" : "status"}
        >
          {notice.text}
        </p>
      ) : null}
      <EarlierFeedback feedback={earlier.data?.feedback ?? []} />
    </>
  );
}

function EarlierFeedback({ feedback }: { feedback: readonly Feedback[] }) {
  const t = useTranslation();
  const kinds = useFeedbackKinds();
  const { language } = usePreferences();
  if (feedback.length === 0) return null;
  return (
    <section>
      <h3>{t("Deine letzten Rückmeldungen")}</h3>
      <ul>
        {feedback.map((entry) => (
          <li key={entry.id}>
            <small>
              {kinds[entry.kind]} ·{" "}
              {new Date(entry.createdAt).toLocaleDateString(language, { dateStyle: "medium" })}
            </small>
            <p>{entry.body}</p>
            {entry.answer ? (
              <p className="feedback-answer">
                <strong>{t("Antwort")}:</strong> {entry.answer}
              </p>
            ) : (
              <small>{t("Noch nicht beantwortet")}</small>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

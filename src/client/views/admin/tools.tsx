import { useState, type FormEvent, type ReactNode } from "react";
import { ApiError, apiRequest } from "../../api/http.js";
import { useAuth } from "../../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../../preferences/PreferencesProvider.js";
import { formatMoney } from "../marketModel.js";

export const roles = ["player", "moderator", "admin"] as const;
export const accountStates = ["active", "suspended", "disabled"] as const;
export type Currency = { name: string; fractionDigits: number };
/** Tells whether the server has confirmed the action. */
export type Send = (
  path: string,
  body: Record<string, unknown>,
  method?: "PATCH",
) => Promise<boolean>;

/** Sends one action at a time and shows its result where it was started. */
export function useAdminAction(reload: () => Promise<void>) {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);
  const messages: Record<string, string> = {
    FORBIDDEN: t("Dafür reichen deine Rechte nicht aus."),
    LAST_ADMIN: t("Das letzte aktive Administratorkonto muss bestehen bleiben."),
    SELF_ROLE_CHANGE: t("Die eigene Rolle kannst du nicht ändern."),
    SELF_SUSPENSION_BLOCKED: t("Das eigene Konto kannst du nicht sperren."),
    SELF_CORRECTION: t("Das eigene Guthaben kannst du nicht korrigieren."),
    INSUFFICIENT_FUNDS: t("So viel Geld ist nicht vorhanden."),
    MONEY_ACCOUNT_NOT_FOUND: t("Der Spieler hat noch kein Geldkonto."),
    REPORT_CLOSED: t("Diese Meldung ist schon erledigt oder betrifft dich selbst."),
    FEEDBACK_CLOSED: t("Diese Rückmeldung ist schon beantwortet."),
    INVITE_CLOSED: t("Diese Einladung ist nicht mehr offen."),
    INCIDENT_RUNNING: t("Dort läuft bereits ein solches Ereignis."),
    INCIDENT_IMPOSSIBLE: t("Dieses Ereignis ist in diesem Sektor nicht möglich."),
    INCIDENT_NOT_FOUND: t("Dieses Ereignis läuft nicht mehr."),
    CONSTRUCTION_INCOMPLETE: t("Die Station ist noch im Bau."),
    REASON_REQUIRED: t("Bitte gib eine Begründung mit mindestens drei Zeichen an."),
    SETTINGS_CONTRADICT: t("Ein Mindestwert darf nicht über seinem Höchstwert liegen."),
    VALIDATION_FAILED: t("Bitte prüfe deine Eingaben."),
  };
  async function perform(action: () => Promise<unknown>): Promise<boolean> {
    let done = false;
    setBusy(true);
    setNotice(null);
    try {
      await action();
      done = true;
      setNotice({ text: t("Gespeichert."), failed: false });
    } catch (cause) {
      const code = cause instanceof ApiError ? (cause.code ?? "") : "";
      const text = cause instanceof Error ? cause.message : t("Die Aktion ist fehlgeschlagen.");
      setNotice({ text: messages[code] ?? text, failed: true });
    } finally {
      setBusy(false);
    }
    await reload();
    return done;
  }
  const send: Send = (path, body, method) =>
    perform(() => apiRequest(path, { method: method ?? "POST", csrfToken, body }));
  return { busy: busy || !csrfToken, notice, send };
}

export function Notice({ value }: { value: { text: string; failed: boolean } | null }) {
  if (!value) return null;
  return (
    <p
      className={value.failed ? "form-error" : "form-success"}
      role={value.failed ? "alert" : "status"}
    >
      {value.text}
    </p>
  );
}

/** Every change needs a reason, which ends up in the audit log. */
export function ReasonForm({
  title,
  action,
  busy,
  onSubmit,
  children,
  label,
}: {
  title: string;
  /** Instead of "Begründung". */
  label?: string;
  action: string;
  busy: boolean;
  onSubmit: (reason: string) => void;
  children?: ReactNode;
}) {
  const t = useTranslation();
  const [reason, setReason] = useState("");
  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit(reason.trim());
    setReason("");
  }
  return (
    <details className="admin-action">
      <summary>{title}</summary>
      <form className="admin-form" onSubmit={submit}>
        {children}
        <label>
          {label ?? t("Begründung")}
          <input
            value={reason}
            required
            minLength={3}
            maxLength={300}
            onChange={(event) => setReason(event.target.value)}
          />
        </label>
        <button type="submit" disabled={busy || reason.trim().length < 3}>
          {action}
        </button>
      </form>
    </details>
  );
}

export function SearchForm({
  label,
  onSearch,
}: {
  label: string;
  onSearch: (text: string) => void;
}) {
  const t = useTranslation();
  const [text, setText] = useState("");
  return (
    <form
      className="admin-form"
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSearch(text.trim());
      }}
    >
      <label>
        {label}
        <input
          type="search"
          value={text}
          maxLength={254}
          onChange={(event) => setText(event.target.value)}
        />
      </label>
      <button type="submit">{t("Suchen")}</button>
    </form>
  );
}

export function useFormats() {
  const { language } = usePreferences();
  return {
    date: (value: string | null) =>
      value === null
        ? "–"
        : new Date(value).toLocaleString(language, { dateStyle: "short", timeStyle: "short" }),
    money: (minorUnits: string, currency: Currency) =>
      (minorUnits.startsWith("-") ? "−" : "") +
      formatMoney(minorUnits.replace("-", ""), currency.fractionDigits, language) +
      " " +
      currency.name,
    number: (value: number) => value.toLocaleString(language),
  };
}

export function LoadState({ loading, error }: { loading: boolean; error: Error | null }) {
  const t = useTranslation();
  if (error) {
    return (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    );
  }
  return loading ? <p role="status">{t("Wird geladen …")}</p> : null;
}

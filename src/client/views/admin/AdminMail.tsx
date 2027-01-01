import { useState } from "react";
import type { ApiResponses } from "../../../shared/contracts.js";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { LoadState, Notice, useAdminAction } from "./tools.js";

type Undelivered = ReadonlyArray<{ to: string; reason: string }>;

/** Shows what keeps messages from arriving and the DNS record that has to be copied. */
export function AdminMail() {
  const t = useTranslation();
  const { data, loading, error, reload } =
    useApiResource<ApiResponses["/api/admin/mail"]>("/api/admin/mail");
  const { busy, notice, send } = useAdminAction(reload);
  const [email, setEmail] = useState("");
  const [copied, setCopied] = useState("");
  const states = {
    ok: t("Der DNS-Eintrag stimmt."),
    missing: t("Der DNS-Eintrag fehlt noch. Ohne ihn lehnen die meisten Anbieter die Mails ab."),
    different: t("Im DNS steht ein anderer Wert. Bitte ersetze ihn."),
    unknown: t("Der DNS-Eintrag ließ sich gerade nicht prüfen."),
  };
  const copyable = (label: string, value: string) => (
    <label>
      {label}
      <textarea
        readOnly
        rows={value.length > 100 ? 5 : 1}
        value={value}
        onFocus={(event) => event.target.select()}
      />
      <button
        type="button"
        onClick={() => {
          // Without HTTPS browsers offer no clipboard. The marked text can still be copied by hand.
          void navigator.clipboard?.writeText(value).then(
            () => setCopied(value),
            () => setCopied(""),
          );
        }}
      >
        {copied === value ? t("Kopiert") : t("Kopieren")}
      </button>
    </label>
  );
  const list = (title: string, entries: Undelivered) =>
    entries.length ? (
      <>
        <h3>{title}</h3>
        <ul className="admin-log">
          {entries.map((entry, index) => (
            <li key={entry.to + index}>
              <strong>{entry.to}</strong> {entry.reason}
            </li>
          ))}
        </ul>
      </>
    ) : null;
  return (
    <article className="market-station">
      <h2>{t("Mailversand")}</h2>
      <LoadState loading={loading && !data} error={error} />
      {data && !data.configured ? (
        <p>
          {data.domainKnown
            ? t("Der Mailserver ist noch nicht eingerichtet. Das nächste Update holt das nach.")
            : t(
                "Der Server kennt seine Domain noch nicht, deshalb kann er keine Mails verschicken. Trage sie auf dem Server mit diesem Befehl ein, danach folgt der Mailversand von selbst:",
              )}
          {data.domainKnown ? null : (
            <code>
              {" "}
              sudo SPACETRAVEL_DOMAIN={window.location.hostname} bash
              /opt/spacetravel/scripts/install.sh
            </code>
          )}
        </p>
      ) : null}
      {data?.configured ? (
        <>
          <p>
            {t("Absender")}: {data.from}
          </p>
          {data.server ? (
            <p className={data.server.outgoing.open ? undefined : "form-error"}>
              {data.server.outgoing.open
                ? t("Der Server erreicht andere Mailserver über Port 25.")
                : t(
                    "Port 25 nach außen ist gesperrt. Bitte lass ihn beim Internetanbieter freischalten.",
                  )}
              {data.server.outgoing.address ? ` (${data.server.outgoing.address})` : ""}
            </p>
          ) : null}
          {data.dkim ? (
            <>
              <p className={data.dkim.state === "ok" ? "form-success" : "form-error"}>
                {states[data.dkim.state]}
              </p>
              {data.dkim.state === "ok" ? null : (
                <div className="admin-form">
                  <p>{t("Lege beim Anbieter deiner Domain diesen Eintrag vom Typ TXT an:")}</p>
                  {copyable(t("Name"), data.dkim.name)}
                  {copyable(t("Wert"), data.dkim.value)}
                </div>
              )}
            </>
          ) : null}
          <form
            className="admin-form"
            onSubmit={(event) => {
              event.preventDefault();
              void send("/api/admin/mail/test", { email: email.trim() });
            }}
          >
            <label>
              {t("Testnachricht an")}
              <input
                type="email"
                required
                maxLength={254}
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <button type="submit" disabled={busy}>
              {t("Testnachricht senden")}
            </button>
            <button type="button" disabled={loading} onClick={() => void reload()}>
              {t("Aktualisieren")}
            </button>
          </form>
          <Notice
            value={
              notice && !notice.failed
                ? {
                    ...notice,
                    text: t(
                      "Der Mailserver hat die Nachricht angenommen. Kommt sie nicht an, steht der Grund nach dem Aktualisieren hier.",
                    ),
                  }
                : notice
            }
          />
          {data.server ? list(t("Wartende Nachrichten"), data.server.waiting) : null}
          {data.server ? list(t("Zuletzt abgelehnt"), data.server.rejected) : null}
        </>
      ) : null}
    </article>
  );
}

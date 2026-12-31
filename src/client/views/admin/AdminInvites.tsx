import { useState } from "react";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { LoadState, Notice, roles, useAdminAction, useFormats } from "./tools.js";

type Invite = {
  id: string;
  email: string;
  role: (typeof roles)[number];
  createdAt: string;
  expiresAt: string;
  creatorName: string | null;
  state: "open" | "used" | "revoked" | "expired";
};

export function AdminInvites() {
  const t = useTranslation();
  const { date } = useFormats();
  const { data, loading, error, reload } = useApiResource<{ invites: Invite[] }>(
    "/api/admin/invites",
  );
  const { busy, notice, send } = useAdminAction(reload);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Invite["role"]>("player");
  const states: Record<Invite["state"], string> = {
    open: t("Offen"),
    used: t("Angenommen"),
    revoked: t("Widerrufen"),
    expired: t("Abgelaufen"),
  };
  return (
    <article className="market-station">
      <h2>{t("Spieler einladen")}</h2>
      <form
        className="admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          void send("/api/admin/invites", { email: email.trim(), role }).then((done) => {
            if (done) setEmail("");
          });
        }}
      >
        <label>
          {t("E-Mail-Adresse")}
          <input
            type="email"
            required
            maxLength={254}
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label>
          {t("Rolle")}
          <select value={role} onChange={(event) => setRole(event.target.value as Invite["role"])}>
            {roles.map((entry) => (
              <option key={entry} value={entry}>
                {t(entry)}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" disabled={busy}>
          {t("Einladung versenden")}
        </button>
      </form>
      <Notice value={notice} />
      <h3>{t("Einladungen")}</h3>
      <LoadState loading={loading && !data} error={error} />
      {data?.invites.length === 0 ? <p>{t("Noch keine Einladungen.")}</p> : null}
      <ul>
        {data?.invites.map((invite) => (
          <li key={invite.id}>
            <div>
              <strong>{invite.email}</strong>
              <small>
                {t(invite.role)} · {states[invite.state]} · {t("Gültig bis")}{" "}
                {date(invite.expiresAt)}
                {invite.creatorName ? ` · ${t("Eingeladen von")} ${invite.creatorName}` : ""}
              </small>
            </div>
            {invite.state === "open" ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void send("/api/admin/invites/revoke", { id: invite.id })}
              >
                {t("Einladung zurückziehen")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </article>
  );
}

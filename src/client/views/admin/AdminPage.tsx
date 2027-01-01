import type { ReactNode } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../../auth/AuthProvider.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { AdminAudit } from "./AdminAudit.js";
import { AdminBalance } from "./AdminBalance.js";
import { AdminEconomy } from "./AdminEconomy.js";
import { AdminFeedback } from "./AdminFeedback.js";
import { AdminInvites } from "./AdminInvites.js";
import { AdminPlayers } from "./AdminPlayers.js";
import { AdminReports } from "./AdminReports.js";
import { AdminSettings } from "./AdminSettings.js";
import { AdminStatus } from "./AdminStatus.js";
import { AdminWorld } from "./AdminWorld.js";

/** The server checks every permission again. This only hides what would not work. */
export function AdminPage() {
  const t = useTranslation();
  const { account } = useAuth();
  const [params, setParams] = useSearchParams();
  if (!account || account.roles.every((role) => role === "player")) {
    return <Navigate to="/" replace />;
  }
  const tabs: Array<{ id: string; label: string; content: ReactNode }> = [
    { id: "players", label: t("Spieler"), content: <AdminPlayers /> },
    { id: "reports", label: t("Meldungen"), content: <AdminReports /> },
    { id: "feedback", label: t("Rückmeldungen"), content: <AdminFeedback /> },
    ...(account.roles.includes("admin")
      ? [
          { id: "invites", label: t("Einladungen"), content: <AdminInvites /> },
          { id: "economy", label: t("Wirtschaft"), content: <AdminEconomy /> },
          { id: "balance", label: t("Balance"), content: <AdminBalance /> },
          { id: "world", label: t("Welt"), content: <AdminWorld /> },
          { id: "settings", label: t("Spielwerte"), content: <AdminSettings /> },
          { id: "status", label: t("Serverstatus"), content: <AdminStatus /> },
        ]
      : []),
    { id: "audit", label: t("Protokoll"), content: <AdminAudit /> },
  ];
  const current = tabs.find((tab) => tab.id === params.get("tab")) ?? tabs[0]!;
  return (
    <section className="market-page social-page admin-page">
      <header>
        <div className="eyebrow">{t("ADMINISTRATION")}</div>
        <h1>{t("Verwaltung")}</h1>
      </header>
      <nav className="social-conversations" aria-label={t("Bereiche der Verwaltung")}>
        {tabs.map((tab) => (
          <button
            type="button"
            key={tab.id}
            aria-pressed={tab === current}
            onClick={() => setParams({ tab: tab.id })}
          >
            {tab.label}
          </button>
        ))}
      </nav>
      {current.content}
    </section>
  );
}

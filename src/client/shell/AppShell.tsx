import { useEffect, useSyncExternalStore } from "react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { connectLive } from "../api/live.js";
import { release } from "../api/release.js";
import { useGameAudio } from "../audio/useGameAudio.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { NotificationLink } from "../components/NotificationFeed.js";

const navigation = [
  { to: "/", label: "nav.overview", icon: "⌂", end: true },
  { to: "/galaxy", label: "nav.galaxy", icon: "✧" },
  { to: "/ships", label: "nav.ships", icon: "◇" },
  { to: "/inventory", label: "nav.inventory", icon: "▤" },
  { to: "/market", label: "nav.market", icon: "⇄" },
  { to: "/missions", label: "nav.missions", icon: "◎" },
  { to: "/social", label: "nav.social", icon: "✉" },
  { to: "/crew", label: "nav.crew", icon: "◉" },
  { to: "/stations", label: "nav.stations", icon: "⌖" },
];
export function AppShell() {
  const { account, status, error, refreshAccount } = useAuth();
  const location = useLocation();
  const t = useTranslation();
  const outdated = useSyncExternalStore(release.subscribe, release.isOutdated);
  const accountId = account?.id;
  useGameAudio(location.pathname, accountId !== undefined);
  useEffect(
    () => (accountId ? connectLive(() => void refreshAccount()) : undefined),
    [accountId, refreshAccount],
  );
  if (status === "checking") {
    return (
      <main className="content" id="main-content">
        <p role="status">{t("shell.checking")}</p>
      </main>
    );
  }
  if (status === "error") {
    return (
      <main className="content" id="main-content">
        <section className="section-placeholder" aria-labelledby="session-error-title">
          <h1 id="session-error-title">{t("shell.sessionUnavailable")}</h1>
          <p role="alert">{error ?? t("shell.sessionRetry")}</p>
          <button className="primary-button" type="button" onClick={() => void refreshAccount()}>
            {t("shell.retry")}
          </button>
        </section>
      </main>
    );
  }
  if (!account) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}${location.hash}` }}
      />
    );
  }
  const links = account.roles.some((role) => role !== "player")
    ? [...navigation, { to: "/admin", label: "Verwaltung", icon: "⚙" }]
    : navigation;
  const connection = t("shell.signedIn");
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t("Zum Inhalt springen")}
      </a>
      <aside className="sidebar" aria-label={t("Hauptnavigation")}>
        <NavLink className="brand" to="/" end>
          <span className="brand-mark" aria-hidden="true">
            ✦
          </span>
          <span>
            <strong>SPACETRAVEL</strong>
            <small>{t("EXPLORATION NETWORK")}</small>
          </span>
        </NavLink>
        <div className="nav-caption">{t("shell.navCaption")}</div>
        <nav className="nav-list">
          {links.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end ?? false}
              className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
            >
              <span className="nav-icon" aria-hidden="true">
                {item.icon}
              </span>
              <span>{t(item.label as Parameters<typeof t>[0])}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="status-dot" aria-hidden="true" />
          <span>SpaceTravel-Client</span>
        </div>
      </aside>
      <div className="main-column">
        <header className="topbar">
          <div className="topbar-context">
            <span className="eyebrow">{t("shell.context")}</span>
            <span className="connection-state" role="status">
              {connection}
            </span>
          </div>
          <div className="topbar-actions">
            <NotificationLink />
            <NavLink className="account-link" to="/settings">
              {t("settings.link")}
            </NavLink>
            <NavLink className="account-link" to={account ? "/account" : "/login"}>
              {account ? account.playerName : t("shell.login")}
            </NavLink>
          </div>
        </header>
        {outdated ? (
          <p className="release-notice" role="status">
            {t("Eine neue Version von SpaceTravel ist da.")}{" "}
            <button
              className="primary-button"
              type="button"
              onClick={() => window.location.reload()}
            >
              {t("Seite neu laden")}
            </button>
          </p>
        ) : null}
        <main className="content" id="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

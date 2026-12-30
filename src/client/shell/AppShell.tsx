import { NavLink, Outlet } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

const navigation = [
  { to: "/", label: "nav.overview", icon: "⌂", end: true },
  { to: "/galaxy", label: "nav.galaxy", icon: "✧" },
  { to: "/ships", label: "nav.ships", icon: "◇" },
  { to: "/inventory", label: "nav.inventory", icon: "▤" },
  { to: "/market", label: "nav.market", icon: "⇄" },
  { to: "/missions", label: "nav.missions", icon: "◎" },
  { to: "/crew", label: "nav.crew", icon: "◉" },
  { to: "/stations", label: "nav.stations", icon: "⌖" },
];
export function AppShell() {
  const { account, status, error } = useAuth();
  const t = useTranslation();
  const connection =
    status === "checking"
      ? t("shell.checking")
      : status === "error"
        ? (error ?? t("shell.signedOut"))
        : account
          ? t("shell.signedIn")
          : t("shell.signedOut");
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
          {navigation.map((item) => (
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
            <NavLink className="account-link" to="/settings">
              {t("settings.link")}
            </NavLink>
            <NavLink className="account-link" to={account ? "/account" : "/login"}>
              {account ? account.playerName : t("shell.login")}
            </NavLink>
          </div>
        </header>
        <main className="content" id="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

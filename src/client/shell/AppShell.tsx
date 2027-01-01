import { useEffect, useState, useSyncExternalStore } from "react";
import { Navigate, NavLink, Outlet, useLocation } from "react-router-dom";
import { connectLive } from "../api/live.js";
import { release } from "../api/release.js";
import { useGameAudio } from "../audio/useGameAudio.js";
import { renewPush } from "../app/push.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { NotificationLink } from "../components/NotificationFeed.js";
import { FeedbackButton } from "./FeedbackButton.js";
import { HeaderStatus } from "./HeaderStatus.js";

type NavItem = { to: string; label: string; icon: string; end?: boolean };
const overview: NavItem = { to: "/", label: "nav.overview", icon: "⌂", end: true };
const galaxy: NavItem = { to: "/galaxy", label: "nav.galaxy", icon: "✧" };
const ships: NavItem = { to: "/ships", label: "nav.ships", icon: "◇" };
const market: NavItem = { to: "/market", label: "nav.market", icon: "⇄" };
const groups: Array<{ label: string | null; items: NavItem[] }> = [
  { label: null, items: [overview] },
  {
    label: "Fliegen",
    items: [
      galaxy,
      ships,
      { to: "/missions", label: "nav.missions", icon: "◎" },
      { to: "/logbook", label: "Logbuch", icon: "✎" },
    ],
  },
  {
    label: "Wirtschaft",
    items: [
      market,
      { to: "/inventory", label: "nav.inventory", icon: "▤" },
      { to: "/stations", label: "Basen", icon: "⌖" },
      { to: "/research", label: "Forschung", icon: "⚗" },
    ],
  },
  {
    label: "Gemeinschaft",
    items: [
      { to: "/social", label: "nav.social", icon: "✉" },
      { to: "/players", label: "Mitspieler", icon: "★" },
      { to: "/crew", label: "nav.crew", icon: "◉" },
      { to: "/factions", label: "Fraktionen", icon: "⚑" },
      { to: "/events", label: "Ereignisse", icon: "✦" },
    ],
  },
  {
    label: "Hilfe",
    items: [
      { to: "/tutorial", label: "Erste Schritte", icon: "➤" },
      { to: "/codex", label: "Nachschlagewerk", icon: "?" },
      { to: "/settings", label: "nav.settings", icon: "☰" },
    ],
  },
];
const admin: NavItem = { to: "/admin", label: "Verwaltung", icon: "⚙" };
/** Always visible on a phone. Everything else opens with the fifth button. */
const mobileItems = [overview, galaxy, ships, market];

function NavEntry({ item }: { item: NavItem }) {
  const t = useTranslation();
  return (
    <NavLink
      to={item.to}
      end={item.end ?? false}
      className={({ isActive }) => (isActive ? "nav-link active" : "nav-link")}
    >
      <span className="nav-icon" aria-hidden="true">
        {item.icon}
      </span>
      <span>{t(item.label)}</span>
    </NavLink>
  );
}

export function AppShell() {
  const { account, status, csrfToken, error, refreshAccount } = useAuth();
  const location = useLocation();
  const t = useTranslation();
  const outdated = useSyncExternalStore(release.subscribe, release.isOutdated);
  const accountId = account?.id;
  const [menuOpen, setMenuOpen] = useState(false);
  useEffect(() => setMenuOpen(false), [location.pathname]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menuOpen]);
  useGameAudio(location.pathname, accountId !== undefined);
  useEffect(
    () => (accountId ? connectLive(() => void refreshAccount()) : undefined),
    [accountId, refreshAccount],
  );
  useEffect(() => {
    // Without it only the messages of the browser are missing.
    if (accountId && csrfToken) renewPush(csrfToken).catch(() => undefined);
  }, [accountId, csrfToken]);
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
  const staff = account.roles.some((role) => role !== "player");
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        {t("Zum Inhalt springen")}
      </a>
      <aside
        id="main-menu"
        className={menuOpen ? "sidebar open" : "sidebar"}
        aria-label={t("Hauptnavigation")}
      >
        <NavLink className="brand" to="/" end>
          <span className="brand-mark" aria-hidden="true">
            ✦
          </span>
          <strong>SPACETRAVEL</strong>
        </NavLink>
        <nav className="nav-groups">
          {groups.map((group) => (
            <div className="nav-list" key={group.label ?? "overview"}>
              {group.label ? <div className="nav-caption">{t(group.label)}</div> : null}
              {group.items.map((item) => (
                <NavEntry key={item.to} item={item} />
              ))}
              {staff && group.label === "Hilfe" ? <NavEntry item={admin} /> : null}
            </div>
          ))}
        </nav>
      </aside>
      <nav className="mobile-nav" aria-label={t("Schnellzugriff")}>
        {mobileItems.map((item) => (
          <NavEntry key={item.to} item={item} />
        ))}
        <button
          type="button"
          className={menuOpen ? "nav-link active" : "nav-link"}
          aria-expanded={menuOpen}
          aria-controls="main-menu"
          onClick={() => setMenuOpen(!menuOpen)}
        >
          <span className="nav-icon" aria-hidden="true">
            {menuOpen ? "×" : "⋯"}
          </span>
          <span>{menuOpen ? t("Schließen") : t("Mehr")}</span>
        </button>
      </nav>
      <div className="main-column">
        <header className="topbar">
          <HeaderStatus />
          <div className="topbar-actions">
            <FeedbackButton />
            <NotificationLink />
            <NavLink className="account-link" to="/account">
              {account.playerName}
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

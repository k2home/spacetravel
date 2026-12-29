import { NavLink, Outlet } from "react-router-dom";

const navigation = [
  { to: "/", label: "Übersicht", icon: "⌂", end: true },
  { to: "/galaxy", label: "Sternenkarte", icon: "✧" },
  { to: "/ships", label: "Schiffe", icon: "◇" },
  { to: "/inventory", label: "Inventar", icon: "▤" },
  { to: "/market", label: "Handel", icon: "⇄" },
  { to: "/missions", label: "Missionen", icon: "◎" },
  { to: "/crew", label: "Crew", icon: "◉" },
  { to: "/stations", label: "Stationen", icon: "⌖" },
];

export function AppShell() {
  return (
    <div className="app-shell">
      <aside className="sidebar" aria-label="Hauptnavigation">
        <NavLink className="brand" to="/" end>
          <span className="brand-mark" aria-hidden="true">
            ✦
          </span>
          <span>
            <strong>SPACETRAVEL</strong>
            <small>EXPLORATION NETWORK</small>
          </span>
        </NavLink>
        <div className="nav-caption">KOMMANDOBEREICHE</div>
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
              <span>{item.label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="status-dot" aria-hidden="true" />
          <span>Client-Grundgerüst</span>
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          <div className="topbar-context">
            <span className="eyebrow">PERSÖNLICHES KOMMANDOZENTRUM</span>
            <span className="connection-state">Verbindungsstatus wird vorbereitet</span>
          </div>
          <NavLink className="account-link" to="/login">
            Anmeldung
          </NavLink>
        </header>
        <main className="content" id="main-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

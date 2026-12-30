import { createHashRouter, type RouteObject } from "react-router-dom";
import { AppShell } from "./shell/AppShell.js";
import { AccountPage } from "./views/AccountPage.js";
import { CodexPage } from "./views/CodexPage.js";
import { EventsPage } from "./views/EventsPage.js";
import { DashboardPage } from "./views/DashboardPage.js";
import { ForgotPasswordPage } from "./views/ForgotPasswordPage.js";
import { GalaxyPage } from "./views/GalaxyPage.js";
import { InviteAcceptPage } from "./views/InviteAcceptPage.js";
import { LoginPage } from "./views/LoginPage.js";
import { NotFoundPage } from "./views/NotFoundPage.js";
import { PlanetSurfacePage } from "./views/PlanetSurfacePage.js";
import { PasswordResetPage } from "./views/PasswordResetPage.js";
import { SectionPage } from "./views/SectionPage.js";
import { SettingsPage } from "./views/SettingsPage.js";
import { SystemPage } from "./views/SystemPage.js";
import { TasksPage } from "./views/TasksPage.js";
import { TutorialPage } from "./views/TutorialPage.js";

export const appRoutes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <DashboardPage /> },
      { path: "galaxy", element: <GalaxyPage /> },
      {
        path: "ships",
        element: (
          <SectionPage
            title="Schiffe und Flotten"
            description="Schiffsstatus, Ausrüstung und Flottenverwaltung."
          />
        ),
      },
      {
        path: "inventory",
        element: (
          <SectionPage
            title="Inventar und Lager"
            description="Gegenstände, Fracht und verfügbare Lagerkapazitäten."
          />
        ),
      },
      {
        path: "market",
        element: (
          <SectionPage
            title="Handel und Märkte"
            description="Regionale Angebote und Handelsaktivitäten."
          />
        ),
      },
      {
        path: "missions",
        element: (
          <SectionPage
            title="Missionen und Ereignisse"
            description="Aufträge, Fraktionen und wichtige Ereignisse."
          />
        ),
      },
      {
        path: "crew",
        element: (
          <SectionPage
            title="Crew und Kommunikation"
            description="Crew-Verwaltung und soziale Funktionen."
          />
        ),
      },
      {
        path: "stations",
        element: (
          <SectionPage
            title="Stationen und Basen"
            description="Eigene Standorte und ihre Verwaltung."
          />
        ),
      },
      { path: "account", element: <AccountPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "tutorial", element: <TutorialPage /> },
      { path: "codex", element: <CodexPage /> },
      { path: "tasks", element: <TasksPage /> },
      { path: "events", element: <EventsPage /> },
      { path: "system", element: <SystemPage /> },
      { path: "planet", element: <PlanetSurfacePage /> },
    ],
  },
  { path: "/login", element: <LoginPage /> },
  { path: "/invite/accept", element: <InviteAcceptPage /> },
  { path: "/password/forgot", element: <ForgotPasswordPage /> },
  { path: "/password/reset", element: <PasswordResetPage /> },
  { path: "*", element: <NotFoundPage /> },
];

export function createAppRouter() {
  return createHashRouter(appRoutes);
}

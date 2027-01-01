import { createHashRouter, Navigate, type RouteObject } from "react-router-dom";
import { AppShell } from "./shell/AppShell.js";
import { AccountPage } from "./views/AccountPage.js";
import { AdminPage } from "./views/admin/AdminPage.js";
import { BasesPage } from "./views/BasesPage.js";
import { CodexPage } from "./views/CodexPage.js";
import { EventsPage } from "./views/EventsPage.js";
import { CrewPage } from "./views/CrewPage.js";
import { CrewDevelopmentPage } from "./views/CrewDevelopmentPage.js";
import { CrewOperationsPage } from "./views/CrewOperationsPage.js";
import { CrewPlanPage } from "./views/CrewPlanPage.js";
import { CrewShipsPage } from "./views/CrewShipsPage.js";
import { DashboardPage } from "./views/DashboardPage.js";
import { FactionsPage } from "./views/FactionsPage.js";
import { ForgotPasswordPage } from "./views/ForgotPasswordPage.js";
import { GalaxyPage } from "./views/GalaxyPage.js";
import { InviteAcceptPage } from "./views/InviteAcceptPage.js";
import { InventoryPage } from "./views/InventoryPage.js";
import { LoginPage } from "./views/LoginPage.js";
import { MissionsPage } from "./views/MissionsPage.js";
import { NotFoundPage } from "./views/NotFoundPage.js";
import { PlanetSurfacePage } from "./views/PlanetSurfacePage.js";
import { PlayersPage } from "./views/PlayersPage.js";
import { PasswordResetPage } from "./views/PasswordResetPage.js";
import { LogbookPage } from "./views/LogbookPage.js";
import { MarketPage } from "./views/MarketPage.js";
import { RegisterPage } from "./views/RegisterPage.js";
import { ResearchPage } from "./views/ResearchPage.js";
import { SettingsPage } from "./views/SettingsPage.js";
import { ShipsPage } from "./views/ShipsPage.js";
import { SocialPage } from "./views/SocialPage.js";
import { SystemPage } from "./views/SystemPage.js";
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
        element: <ShipsPage />,
      },
      { path: "inventory", element: <InventoryPage /> },
      { path: "market", element: <MarketPage /> },
      { path: "factions", element: <FactionsPage /> },
      { path: "social", element: <SocialPage /> },
      { path: "players", element: <PlayersPage /> },
      { path: "research", element: <ResearchPage /> },
      { path: "logbook", element: <LogbookPage /> },
      { path: "missions", element: <MissionsPage /> },
      { path: "crew", element: <CrewPage /> },
      { path: "crew/plan", element: <CrewPlanPage /> },
      { path: "crew/development", element: <CrewDevelopmentPage /> },
      { path: "crew/ships", element: <CrewShipsPage /> },
      { path: "crew/operations", element: <CrewOperationsPage /> },
      {
        path: "stations",
        element: <BasesPage />,
      },
      { path: "account", element: <AccountPage /> },
      { path: "admin", element: <AdminPage /> },
      { path: "settings", element: <SettingsPage /> },
      { path: "tutorial", element: <TutorialPage /> },
      { path: "codex", element: <CodexPage /> },
      // The personal checklist became part of the introduction.
      { path: "tasks", element: <Navigate to="/tutorial" replace /> },
      { path: "events", element: <EventsPage /> },
      { path: "system", element: <SystemPage /> },
      { path: "planet", element: <PlanetSurfacePage /> },
    ],
  },
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  { path: "/invite/accept", element: <InviteAcceptPage /> },
  { path: "/password/forgot", element: <ForgotPasswordPage /> },
  { path: "/password/reset", element: <PasswordResetPage /> },
  { path: "*", element: <NotFoundPage /> },
];

export function createAppRouter() {
  return createHashRouter(appRoutes);
}

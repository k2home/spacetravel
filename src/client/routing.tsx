import { createHashRouter, type RouteObject } from "react-router-dom";
import { AppShell } from "./shell/AppShell.js";
import { DashboardPage } from "./views/DashboardPage.js";
import { LoginPage } from "./views/LoginPage.js";
import { NotFoundPage } from "./views/NotFoundPage.js";
import { SectionPage } from "./views/SectionPage.js";

export const appRoutes: RouteObject[] = [
  {
    path: "/",
    element: <AppShell />,
    children: [
      { index: true, element: <DashboardPage /> },
      {
        path: "galaxy",
        element: (
          <SectionPage
            title="Sternenkarte"
            description="Die Galaxie und ihre Sternensysteme werden hier erkundbar."
          />
        ),
      },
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
    ],
  },
  { path: "/login", element: <LoginPage /> },
  { path: "*", element: <NotFoundPage /> },
];

export function createAppRouter() {
  return createHashRouter(appRoutes);
}

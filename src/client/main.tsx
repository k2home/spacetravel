import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "react-router-dom";
import { prepareApp } from "./app/install.js";
import { AuthProvider } from "./auth/AuthProvider.js";
import { PreferencesProvider } from "./preferences/PreferencesProvider.js";
import { createAppRouter } from "./routing.js";
import "./styles.css";

prepareApp();

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error('Required application root element "#root" was not found.');

createRoot(rootElement).render(
  <StrictMode>
    <PreferencesProvider>
      <AuthProvider>
        <RouterProvider router={createAppRouter()} />
      </AuthProvider>
    </PreferencesProvider>
  </StrictMode>,
);

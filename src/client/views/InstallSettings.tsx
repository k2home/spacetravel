import { useSyncExternalStore } from "react";
import { installOffer, runsAsApp } from "../app/install.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

export function InstallSettings() {
  const t = useTranslation();
  const offered = useSyncExternalStore(installOffer.subscribe, installOffer.available);
  return (
    <div className="settings-group">
      <h2>{t("Als App installieren")}</h2>
      {runsAsApp() ? (
        <p>{t("SpaceTravel läuft gerade als App.")}</p>
      ) : offered ? (
        <>
          <p>{t("Das Spiel bekommt ein eigenes Symbol und ein Fenster ohne Adressleiste.")}</p>
          <button
            type="button"
            className="secondary-button"
            onClick={() => void installOffer.accept()}
          >
            {t("Jetzt installieren")}
          </button>
        </>
      ) : !window.isSecureContext ? (
        <p>{t("Zum Installieren muss das Spiel über eine Adresse mit HTTPS laufen.")}</p>
      ) : (
        <p>
          {t(
            "Wähle im Menü deines Browsers „Installieren“ oder „Zum Startbildschirm hinzufügen“. Auf iPhone und iPad findest du das unter „Teilen“, „Zum Home-Bildschirm“.",
          )}
        </p>
      )}
    </div>
  );
}

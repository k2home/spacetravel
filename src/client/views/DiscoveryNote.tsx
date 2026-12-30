import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

export type Discovery = {
  systemId: string;
  discoveredAt: string;
  discovererName: string | null;
  firstDiscoverer: boolean;
};

export function useDiscovery(systemId: string | null) {
  return useApiResource<{ discovery: Discovery | null }>(
    systemId ? "/api/world/systems/discovery?systemId=" + encodeURIComponent(systemId) : null,
  );
}

export function DiscoveryNote({ discovery }: { discovery: Discovery | null }) {
  const t = useTranslation();
  const { language } = usePreferences();
  return (
    <div className="discovery-status">
      {discovery ? (
        <>
          {t("Entdeckt am ")}
          {new Intl.DateTimeFormat(language === "de" ? "de-DE" : "en-US", {
            dateStyle: "medium",
          }).format(new Date(discovery.discoveredAt))}
          {discovery.discovererName ? " " + t("von ") + discovery.discovererName : ""}
          {discovery.firstDiscoverer ? t(" · Erstentdeckung") : ""}
        </>
      ) : (
        <>{t("Noch keine öffentliche Entdeckung registriert.")}</>
      )}
    </div>
  );
}

import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { CrewLog, type CrewLogEntry } from "./CrewLog.js";

/** What the crew has done. These entries cause no notifications. */
export function CrewHints() {
  const t = useTranslation();
  const { data, reload } = useApiResource<{ crew: { log: CrewLogEntry[] } | null }>("/api/crew");
  useLiveReload(["crew"], reload, 60_000);
  if (!data?.crew?.log.length) return null;
  return (
    <section className="notification-panel" aria-label={t("Aktionen deiner Crew")}>
      <h2>{t("Aktionen deiner Crew")}</h2>
      <p className="notification-scope">
        {t("Diese Hinweise erscheinen nur hier und lösen keine Benachrichtigung aus.")}
      </p>
      <CrewLog entries={data.crew.log.slice(0, 20)} />
    </section>
  );
}

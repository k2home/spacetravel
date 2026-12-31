import { Link } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

/** Stations tell docked players about uninhabited systems that nobody has discovered. */
export function StationHints({ systemId }: { systemId?: string }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { account } = useAuth();
  const { data } = useApiResource<ApiResponses["/api/exploration/hints"]>(
    account ? "/api/exploration/hints" : null,
  );
  const stations = (data?.stations ?? []).filter(
    (entry) => entry.hints.length > 0 && (systemId === undefined || entry.systemId === systemId),
  );
  if (stations.length === 0) return null;
  return (
    <section className="system-info-card station-hints">
      <h2>{t("Hinweise der Station")}</h2>
      <p>
        {t(
          "Händler berichten von unbewohnten Systemen, die noch niemand erforscht hat. Daten von dort sind besonders wertvoll.",
        )}
      </p>
      {stations.map((station) => (
        <div key={station.systemId}>
          {systemId === undefined ? <h3>{station.systemName}</h3> : null}
          <ul className="exploration-list">
            {station.hints.map((hint) => (
              <li key={hint.systemId}>
                <span>
                  {hint.systemName}
                  <small>
                    {t("Entfernung")}: {hint.distance.toLocaleString(language)}
                  </small>
                </span>
                <Link
                  className="text-link"
                  to={
                    "/galaxy?" +
                    new URLSearchParams({
                      x: String(hint.sector.x),
                      y: String(hint.sector.y),
                      z: String(hint.sector.z),
                      systemId: hint.systemId,
                    }).toString()
                  }
                >
                  {t("Als Reiseziel wählen")}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

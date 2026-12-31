import { useState } from "react";
import { Link } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

/** Lets the founder of the first base choose a name for the system. */
export function NamingPanel({
  systemId,
  onNamed,
}: {
  /** Only this system. Without it all systems that wait for a name appear. */
  systemId?: string;
  onNamed?: () => Promise<void>;
}) {
  const t = useTranslation();
  const { account, csrfToken } = useAuth();
  const { data, reload } = useApiResource<ApiResponses["/api/world/names"]>(
    account ? "/api/world/names" : null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const systems = (data?.systems ?? []).filter(
    (entry) => systemId === undefined || entry.systemId === systemId,
  );
  if (systems.length === 0) return null;

  async function send(path: string, body: Record<string, string>, named: boolean) {
    if (!csrfToken || busy) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(path, { method: "POST", csrfToken, body });
      if (named) await onNamed?.();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <section className="system-info-card naming-panel" aria-busy={busy}>
      <h2>{t("Gib dem System einen Namen")}</h2>
      <p>
        {t(
          "Du hast hier als Erstes gebaut. Wähle einen Namen, den ab dann alle sehen. Er lässt sich später nicht ändern.",
        )}
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {systems.map((system) => (
        <div key={system.systemId}>
          <Link
            className="text-link"
            to={`/system?x=${system.sector.x}&y=${system.sector.y}&z=${system.sector.z}&systemId=${system.systemId}`}
          >
            {system.systemName}
          </Link>
          <div className="name-choices">
            {system.suggestions.map((name) => (
              <button
                key={name}
                type="button"
                className="primary-button"
                disabled={busy || !csrfToken}
                onClick={() =>
                  void send("/api/world/names", { systemId: system.systemId, name }, true)
                }
              >
                {name}
              </button>
            ))}
            <button
              type="button"
              className="secondary-button"
              disabled={busy || !csrfToken}
              onClick={() =>
                void send("/api/world/names/suggestions", { systemId: system.systemId }, false)
              }
            >
              {t("Andere Vorschläge")}
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}

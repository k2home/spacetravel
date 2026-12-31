import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Configuration = {
  version: number;
  modules: Record<string, string | null>;
  changedAt: string;
};

/** Every set of modules this ship has had. It loads when somebody opens it. */
export function ShipHistory({
  shipId,
  names,
}: {
  shipId: string;
  names: ReadonlyMap<string, string>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { data, error } = useApiResource<{ configurations: Configuration[] }>(
    `/api/ships/configurations?shipId=${encodeURIComponent(shipId)}`,
  );
  if (error) {
    return (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    );
  }
  return (
    <ol className="crew-log">
      {(data?.configurations ?? []).map((entry) => {
        const fitted = Object.values(entry.modules).filter((id): id is string => id !== null);
        return (
          <li key={entry.version}>
            <small>
              {t("Version")} {entry.version} ·{" "}
              {new Date(entry.changedAt).toLocaleString(language, {
                dateStyle: "short",
                timeStyle: "short",
              })}
            </small>
            <span>
              {fitted.length
                ? fitted.map((id) => t(names.get(id) ?? id)).join(", ")
                : t("Keine Module eingebaut")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

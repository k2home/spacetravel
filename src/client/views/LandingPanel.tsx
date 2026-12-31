import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { placeName, type LocalPlace } from "./places.js";

type Ground = {
  scanned: boolean;
  ships: Array<{ id: string; name: string; place: LocalPlace | null }>;
  owner: { name: string | null; own: boolean } | null;
  zones: Array<{
    id: string;
    visited: boolean;
    finds: Array<{ itemName: string; quantity: number }>;
    built: boolean;
  }>;
  resourceNames: string[] | null;
};

/** What a player can do at a planet or moon, or at the chosen landing zone. */
export function LandingPanel({
  sector,
  systemId,
  planetId,
  zoneId,
}: {
  sector: { x: string; y: string; z: string };
  systemId: string;
  planetId: string;
  zoneId: string | null;
}) {
  const t = useTranslation();
  const { account, csrfToken } = useAuth();
  const query = new URLSearchParams({ ...sector, systemId, planetId }).toString();
  const { data, error, reload } = useApiResource<Ground>(
    account ? "/api/exploration/ground?" + query : null,
  );
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  if (!account) return <Link to="/login">{t("Anmelden, um zu landen")}</Link>;

  const ship = data?.ships.find((entry) => entry.id === selected) ?? data?.ships[0];
  const zone = data?.zones.find((entry) => entry.id === zoneId);
  const goal = zoneId ?? planetId;
  const there = ship?.place?.id === goal;

  async function run(path: string, body: Record<string, unknown>) {
    if (!csrfToken || busy) return;
    setBusy(true);
    setActionError("");
    try {
      await apiRequest(path, { method: "POST", csrfToken, body });
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <section className="surface-sites landing-panel" aria-busy={busy}>
      <h2>{t("Aktionen vor Ort")}</h2>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {data ? (
        <>
          <p>
            {data.owner
              ? `${t("Gehört")} ${data.owner.name ?? t("Unbekannt")}`
              : t("Niemand hat diesen Himmelskörper beansprucht.")}{" "}
            {data.resourceNames?.length
              ? `${t("Rohstoffvorkommen")}: ${data.resourceNames.map((name) => t(name)).join(", ")}`
              : null}
          </p>
          {data.ships.length > 1 ? (
            <label>
              {t("Schiff")}{" "}
              <select value={ship?.id} onChange={(event) => setSelected(event.target.value)}>
                {data.ships.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {ship ? (
            <p role="status">
              {ship.name}: {ship.place ? placeName(t, ship.place) : t("Im System, ohne festen Ort")}
            </p>
          ) : (
            <p>{t("Keines deiner Schiffe ist in diesem System.")}</p>
          )}
          {zone?.visited ? (
            <p>
              {t("Umgebung erkundet")}
              {zone.finds.length
                ? `. ${t("Fund")}: ${zone.finds
                    .map((find) => `${find.quantity} × ${t(find.itemName)}`)
                    .join(", ")}`
                : ""}
            </p>
          ) : null}
          {zone?.built ? (
            <p>
              {data.owner?.own
                ? t("Auf dieser Landestelle steht eine Basis.")
                : t("Dort steht eine fremde Basis. Landen ist hier nicht möglich.")}
            </p>
          ) : null}
          <div className="landing-actions">
            {ship && !there && !(zone?.built && !data.owner?.own) ? (
              <button
                type="button"
                className="primary-button"
                disabled={busy || !csrfToken}
                onClick={() =>
                  void run("/api/navigation/place", { shipId: ship.id, placeId: goal })
                }
              >
                {zone ? t("Hier landen") : t("In den Orbit fliegen")}
              </button>
            ) : null}
            {ship && there && zone && !zone.visited ? (
              <button
                type="button"
                className="primary-button"
                disabled={busy || !csrfToken || !data.scanned}
                onClick={() =>
                  void run("/api/exploration/zone", {
                    x: Number(sector.x),
                    y: Number(sector.y),
                    z: Number(sector.z),
                    systemId,
                    shipId: ship.id,
                    zoneId: zone.id,
                  })
                }
              >
                {t("Umgebung erkunden")}
              </button>
            ) : null}
            {data.owner?.own && !zone?.built ? (
              <Link
                className="text-link"
                to={"/stations" + (zone ? "?" + new URLSearchParams({ site: zone.id }) : "")}
              >
                {t("Basis bauen")}
              </Link>
            ) : null}
            {!data.owner && ship ? (
              <Link className="text-link" to="/stations">
                {t("Beanspruchen")}
              </Link>
            ) : null}
            <Link
              className="text-link"
              to={
                "/galaxy?" +
                new URLSearchParams({
                  ...sector,
                  systemId,
                  place: planetId,
                  ...(zone ? { zone: zone.id } : {}),
                }).toString()
              }
            >
              {t("Als Reiseziel wählen")}
            </Link>
          </div>
          {ship && there && zone && !zone.visited && !data.scanned ? (
            <p>{t("Scanne das System zuerst mit deinem Schiff.")}</p>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

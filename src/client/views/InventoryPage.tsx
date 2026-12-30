import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useApiResource } from "../api/useApiResource.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { capacityPercent, sumCargoCapacity } from "./inventoryModel.js";

type CargoShip = {
  id: string;
  name: string;
  cargoUsed: number;
  cargoCapacity: number;
};
type ShipsResponse = { ships: CargoShip[] };

export function InventoryPage() {
  const t = useTranslation();
  const { data, loading, error, reload } = useApiResource<ShipsResponse>("/api/ships");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const ships = useMemo(() => data?.ships ?? [], [data]);
  const totals = sumCargoCapacity(ships);

  return (
    <section className="inventory-page">
      <header className="inventory-heading">
        <div>
          <div className="eyebrow">{t("LAGER UND FRACHT")}</div>
          <h1>{t("Inventar und Lager")}</h1>
          <p>{t("Behalte die bekannten Frachtkapazitäten deiner Schiffe im Blick.")}</p>
        </div>
        <div className="inventory-heading-actions" role="group" aria-label={t("Darstellung")}>
          <button
            type="button"
            aria-pressed={layout === "list"}
            onClick={() => setLayout("list")}
          >
            {t("Liste")}
          </button>
          <button
            type="button"
            aria-pressed={layout === "grid"}
            onClick={() => setLayout("grid")}
          >
            {t("Raster")}
          </button>
        </div>
      </header>

      {loading && !data ? <p role="status">{t("Frachtdaten werden geladen …")}</p> : null}
      {error ? (
        <div className="inventory-error" role="alert">
          <span>{error.message}</span>
          <button type="button" onClick={() => void reload()}>
            {t("Erneut versuchen")}
          </button>
        </div>
      ) : null}

      {data ? (
        <>
          <section className="inventory-summary" aria-label={t("Frachtübersicht")}>
            <div>
              <span>{t("Belegte Frachtkapazität")}</span>
              <strong>
                {totals.used} / {totals.capacity}
              </strong>
            </div>
            <div>
              <span>{t("Verwaltete Schiffe")}</span>
              <strong>{ships.length}</strong>
            </div>
            <div>
              <span>{t("Freie Kapazität")}</span>
              <strong>{totals.available}</strong>
            </div>
          </section>

          <section
            className={
              "inventory-cargo-list " + (layout === "grid" ? "grid-layout" : "list-layout")
            }
            aria-label={t("Schiffsfracht")}
          >
            {ships.map((ship) => {
              const percent = capacityPercent(ship.cargoUsed, ship.cargoCapacity);
              return (
                <article className="inventory-cargo-card" key={ship.id}>
                  <div className="inventory-cargo-card-heading">
                    <div>
                      <span className="eyebrow">{t("SCHIFFSLAGER")}</span>
                      <h2>{ship.name}</h2>
                    </div>
                    <Link to="/ships">{t("Schiff öffnen")} ↗</Link>
                  </div>
                  <div className="inventory-capacity-label">
                    <strong>
                      {ship.cargoUsed} / {ship.cargoCapacity}
                    </strong>
                    <span>{t("Frachtkapazität")}</span>
                  </div>
                  <div
                    className="inventory-capacity-track"
                    role="progressbar"
                    aria-label={t("Belegte Frachtkapazität")}
                    aria-valuemin={0}
                    aria-valuemax={ship.cargoCapacity}
                    aria-valuenow={ship.cargoUsed}
                  >
                    <span style={{ width: percent + "%" }} />
                  </div>
                  <p className="inventory-capacity-footnote">
                    {Math.max(0, ship.cargoCapacity - ship.cargoUsed)} {t("Einheiten frei")}
                  </p>
                </article>
              );
            })}
            {ships.length === 0 ? (
              <p className="inventory-empty">
                {t("Es sind noch keine Schiffe mit Frachtkapazität vorhanden.")}
              </p>
            ) : null}
          </section>
        </>
      ) : null}

      <aside className="inventory-scope-note">
        <strong>{t("Gegenstandsverwaltung noch nicht verfügbar")}</strong>
        <p>
          {t(
            "Der aktuelle Spielstand speichert bereits die belegte und gesamte Frachtkapazität je Schiff, aber noch keine einzelnen Gegenstände oder Lagerbestände. Deshalb werden hier ausschließlich bestätigte Kapazitätsdaten angezeigt; Verschieben, Stapeln und Gegenstandsaktionen werden erst mit dem serverseitigen Inventarsystem freigeschaltet.",
          )}
        </p>
      </aside>
    </section>
  );
}

import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import {
  ShipSchematic,
  type ShipDamageZone,
  type ShipDesignId,
} from "../components/ShipSchematic.js";
import { ShipUpgradeDeckPreview } from "../components/ShipUpgradeDeckPreview.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

type ShipClass = ShipDesignId;
type ShipSlot = "drive" | "reactor" | "utility" | "cargo";
type ManagedShip = {
  id: string;
  name: string;
  class: ShipClass;
  hull: number;
  maxHull: number;
  shield: number;
  maxShield: number;
  fuel: number;
  maxFuel: number;
  energy: number;
  maxEnergy: number;
  cargoUsed: number;
  cargoCapacity: number;
  status: "operational" | "damaged" | "critical";
  damageZones: ShipDamageZone[];
  activity: { label: string; status: "idle" | "in_progress"; progress: number } | null;
  modules: Record<ShipSlot, string | null>;
};
type Fleet = {
  id: string;
  name: string;
  shipIds: string[];
  leaderShipId: string | null;
  createdAt: string;
};
type ShipModule = {
  id: string;
  name: string;
  slot: ShipSlot;
  description: string;
  compatibleClasses: ShipClass[];
  stats: Record<string, number>;
  cost: number;
};
type Overview = { ships: ManagedShip[]; fleets: Fleet[]; modules: ShipModule[] };

const shipTypes: Array<{ variant: ShipDesignId; name: string; description: string }> = [
  {
    variant: "scout",
    name: "Aufklärer",
    description: "Kompakte Silhouette für Erkundungs- und Aufklärungsaufgaben.",
  },
  {
    variant: "courier",
    name: "Kurier",
    description: "Ausgewogene Silhouette für Transport und Versorgung.",
  },
  {
    variant: "frigate",
    name: "Fregatte",
    description: "Verstärkte Silhouette für Begleitschutz und längere Einsätze.",
  },
];
const slots: ShipSlot[] = ["drive", "reactor", "utility", "cargo"];

export function ShipsPage() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, loading, error, reload } = useApiResource<Overview>("/api/ships");
  const ships = data?.ships ?? [];
  const fleets = data?.fleets ?? [];
  const modules = data?.modules ?? [];
  const [section, setSection] = useState<"ships" | "fleets">("ships");
  const [selectedShipId, setSelectedShipId] = useState<string | null>(null);
  const [detailTab, setDetailTab] = useState<"status" | "equipment" | "cargo">("status");
  const [name, setName] = useState("");
  const [shipName, setShipName] = useState("");
  const [shipClass, setShipClass] = useState<ShipClass>("scout");
  const [fleetName, setFleetName] = useState("");
  const [selectedFleetId, setSelectedFleetId] = useState<string | null>(null);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const selectedShip = ships.find((ship) => ship.id === selectedShipId) ?? null;
  const selectedFleet = fleets.find((fleet) => fleet.id === selectedFleetId) ?? null;

  useEffect(() => {
    if (!selectedShipId && ships[0]) setSelectedShipId(ships[0].id);
    if (selectedShipId && !ships.some((ship) => ship.id === selectedShipId))
      setSelectedShipId(ships[0]?.id ?? null);
  }, [selectedShipId, ships]);

  useEffect(() => {
    setShipName(selectedShip?.name ?? "");
  }, [selectedShip?.id, selectedShip?.name]);

  useEffect(() => {
    const interval = window.setInterval(() => void reload(), 15_000);
    return () => window.clearInterval(interval);
  }, [reload]);

  async function perform(
    path: string,
    method: "POST" | "PUT" | "DELETE" | "PATCH",
    body: Record<string, unknown>,
  ) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setFeedback(null);
    setActionError(null);
    try {
      await apiRequest(path, { method, csrfToken, body });
      setFeedback(t("Änderung wurde gespeichert."));
      setSelectedModuleId(null);
      await reload();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      setSaving(false);
    }
  }

  async function createShip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (name.trim().length < 2) return;
    await perform("/api/ships", "POST", { name, class: shipClass });
    setName("");
  }

  async function createFleet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fleetName.trim().length < 2) return;
    await perform("/api/fleets", "POST", { name: fleetName });
    setFleetName("");
  }

  const selectedModule = modules.find((module) => module.id === selectedModuleId) ?? null;
  const replacedModule =
    selectedModule && selectedShip
      ? (modules.find((module) => module.id === selectedShip.modules[selectedModule.slot]) ?? null)
      : null;
  const comparisonStats = selectedModule
    ? [
        ...new Set([
          ...Object.keys(replacedModule?.stats ?? {}),
          ...Object.keys(selectedModule.stats),
        ]),
      ]
    : [];

  return (
    <section className="ships-page">
      <header className="ships-heading">
        <div>
          <div className="eyebrow">{t("FLOTTENKOMMANDO")}</div>
          <h1>{t("Schiffe und Flotten")}</h1>
          <p>{t("Verwalte Schiffe, Ausrüstung und gemeinsame Flotten.")}</p>
        </div>
        <div className="ships-overview-counts">
          <span>
            <strong>{ships.length}</strong> {t("Schiffe")}
          </span>
          <span>
            <strong>{fleets.length}</strong> {t("Flotten")}
          </span>
        </div>
      </header>

      {loading && !data ? <p role="status">{t("Schiffsdaten werden geladen …")}</p> : null}
      {error ? (
        <p className="personal-ship-error" role="alert">
          {error.message}
        </p>
      ) : null}
      {actionError ? (
        <p className="personal-ship-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {feedback ? (
        <p className="personal-ship-success" role="status">
          {feedback}
        </p>
      ) : null}

      <div className="ships-workspace">
        <section className="ships-list-panel" aria-label={t("Schiffsverwaltung")}>
          <div className="ships-tabs" role="tablist" aria-label={t("Verwaltungsbereich")}>
            <button
              type="button"
              role="tab"
              aria-selected={section === "ships"}
              className={section === "ships" ? "active" : ""}
              onClick={() => setSection("ships")}
            >
              {t("Schiffe")}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={section === "fleets"}
              className={section === "fleets" ? "active" : ""}
              onClick={() => setSection("fleets")}
            >
              {t("Flotten")}
            </button>
          </div>

          {section === "ships" ? (
            <>
              <div className="ships-list" aria-label={t("Eigene Schiffe")}>
                {ships.map((ship) => (
                  <button
                    type="button"
                    className={"ship-list-item" + (ship.id === selectedShipId ? " selected" : "")}
                    key={ship.id}
                    onClick={() => {
                      setSelectedShipId(ship.id);
                      setDetailTab("status");
                    }}
                  >
                    <span className={"ship-status-dot " + ship.status} aria-hidden="true" />
                    <span className="ship-list-copy">
                      <strong>{ship.name}</strong>
                      <small>
                        {t(
                          ship.class === "scout"
                            ? "Aufklärer"
                            : ship.class === "courier"
                              ? "Kurier"
                              : "Fregatte",
                        )}{" "}
                        · {ship.hull}/{ship.maxHull} {t("Hülle")}
                      </small>
                    </span>
                    <span className="ship-list-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
                {ships.length === 0 && !loading ? (
                  <p className="ships-empty">{t("Noch keine Schiffe vorhanden.")}</p>
                ) : null}
              </div>
              <form className="ship-create-form" onSubmit={(event) => void createShip(event)}>
                <h3>{t("Weiteres Schiff hinzufügen")}</h3>
                <label>
                  {t("Schiffsname")}
                  <input
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    minLength={2}
                    maxLength={32}
                    required
                  />
                </label>
                <label>
                  {t("Schiffsklasse")}
                  <select
                    value={shipClass}
                    onChange={(event) => setShipClass(event.target.value as ShipClass)}
                  >
                    <option value="scout">{t("Aufklärer")}</option>
                    <option value="courier">{t("Kurier")}</option>
                    <option value="frigate">{t("Fregatte")}</option>
                  </select>
                </label>
                <button type="submit" disabled={!csrfToken || saving || ships.length >= 20}>
                  {saving ? t("Wird gespeichert …") : t("Schiff erstellen")}
                </button>
                <small>{t("Bis zu 20 eigene Schiffe.")}</small>
              </form>
            </>
          ) : (
            <>
              <div className="ships-list" aria-label={t("Eigene Flotten")}>
                {fleets.map((fleet) => (
                  <button
                    type="button"
                    className={"ship-list-item" + (fleet.id === selectedFleetId ? " selected" : "")}
                    key={fleet.id}
                    onClick={() => setSelectedFleetId(fleet.id)}
                  >
                    <span className="fleet-symbol" aria-hidden="true">
                      ◇
                    </span>
                    <span className="ship-list-copy">
                      <strong>{fleet.name}</strong>
                      <small>
                        {fleet.shipIds.length} {t("Schiffe")} · {t("Führung")}:{" "}
                        {ships.find((ship) => ship.id === fleet.leaderShipId)?.name ??
                          t("Nicht festgelegt")}
                      </small>
                    </span>
                    <span className="ship-list-chevron" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
                {fleets.length === 0 ? (
                  <p className="ships-empty">{t("Noch keine Flotten vorhanden.")}</p>
                ) : null}
              </div>
              <form className="ship-create-form" onSubmit={(event) => void createFleet(event)}>
                <h3>{t("Neue Flotte erstellen")}</h3>
                <label>
                  {t("Flottenname")}
                  <input
                    value={fleetName}
                    onChange={(event) => setFleetName(event.target.value)}
                    minLength={2}
                    maxLength={32}
                    required
                  />
                </label>
                <button type="submit" disabled={!csrfToken || saving || fleets.length >= 20}>
                  {saving ? t("Wird gespeichert …") : t("Flotte erstellen")}
                </button>
              </form>
              {selectedFleet ? (
                <div className="fleet-membership">
                  <h3>{t("Flottenzusammensetzung")}</h3>
                  {ships.map((ship) => {
                    const assigned = selectedFleet.shipIds.includes(ship.id);
                    return (
                      <label className="fleet-member-toggle" key={ship.id}>
                        <input
                          type="checkbox"
                          checked={assigned}
                          disabled={!csrfToken || saving}
                          onChange={(event) =>
                            void perform("/api/fleets/membership", "PUT", {
                              fleetId: selectedFleet.id,
                              shipId: ship.id,
                              assigned: event.target.checked,
                            })
                          }
                        />
                        <span>{ship.name}</span>
                        {ship.id === selectedFleet.leaderShipId ? (
                          <small>{t("Führungsschiff")}</small>
                        ) : null}
                      </label>
                    );
                  })}
                </div>
              ) : null}
            </>
          )}
        </section>

        {selectedShip ? (
          <aside className="ship-detail-panel" aria-label={t("Schiffdetailverwaltung")}>
            <div className="ship-detail-heading">
              <div>
                <div className="eyebrow">{t("SCHIFFSDETAILS")}</div>
                <h2>{selectedShip.name}</h2>
                <p>
                  {t(
                    selectedShip.class === "scout"
                      ? "Aufklärer"
                      : selectedShip.class === "courier"
                        ? "Kurier"
                        : "Fregatte",
                  )}
                </p>
              </div>
              <span className={"ship-status-pill " + selectedShip.status}>
                {t(
                  selectedShip.status === "operational"
                    ? "Einsatzbereit"
                    : selectedShip.status === "damaged"
                      ? "Beschädigt"
                      : "Kritisch",
                )}
              </span>
            </div>
            <form
              className="ship-rename-form"
              onSubmit={(event) => {
                event.preventDefault();
                void perform("/api/ships/name", "PATCH", {
                  shipId: selectedShip.id,
                  name: shipName,
                });
              }}
            >
              <label htmlFor="selected-ship-name">{t("Schiffsname")}</label>
              <div>
                <input
                  id="selected-ship-name"
                  value={shipName}
                  onChange={(event) => setShipName(event.target.value)}
                  minLength={2}
                  maxLength={32}
                  required
                />
                <button
                  type="submit"
                  disabled={!csrfToken || saving || shipName.trim() === selectedShip.name}
                >
                  {t("Namen speichern")}
                </button>
              </div>
            </form>
            <div className="ship-detail-tabs" role="tablist" aria-label={t("Schiffdetails")}>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "status"}
                className={detailTab === "status" ? "active" : ""}
                onClick={() => setDetailTab("status")}
              >
                {t("Status")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "equipment"}
                className={detailTab === "equipment" ? "active" : ""}
                onClick={() => setDetailTab("equipment")}
              >
                {t("Ausrüstung")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "cargo"}
                className={detailTab === "cargo" ? "active" : ""}
                onClick={() => setDetailTab("cargo")}
              >
                {t("Ladung")}
              </button>
            </div>
            {detailTab === "status" ? (
              <>
                <ShipSchematic
                  variant={selectedShip.class}
                  label={t("Schiffsschadensübersicht")}
                  designLabel={selectedShip.name}
                  damage={selectedShip.damageZones}
                />
                <div className="ship-resource-grid">
                  {(
                    [
                      [t("Hülle"), selectedShip.hull, selectedShip.maxHull],
                      [t("Schilde"), selectedShip.shield, selectedShip.maxShield],
                      [t("Treibstoff"), selectedShip.fuel, selectedShip.maxFuel],
                      [t("Energie"), selectedShip.energy, selectedShip.maxEnergy],
                    ] as const
                  ).map(([label, current, maximum]) => (
                    <div className="ship-resource" key={label}>
                      <div>
                        <span>{label}</span>
                        <strong>
                          {current} / {maximum}
                        </strong>
                      </div>
                      <progress value={current} max={Math.max(1, maximum)} />
                    </div>
                  ))}
                </div>
                {selectedShip.status !== "operational" ? (
                  <div className="ship-warning" role="alert">
                    <strong>⚠ {t("Schiff benötigt Aufmerksamkeit")}</strong>
                    <p>
                      {t(
                        "Beschädigte Schiffssysteme sollten vor dem nächsten Einsatz geprüft werden.",
                      )}
                    </p>
                    <button type="button" onClick={() => setDetailTab("equipment")}>
                      {t("Ausrüstung prüfen")}
                    </button>
                  </div>
                ) : null}
                <div className="ship-activity">
                  <strong>{t("Aktivität")}</strong>
                  {selectedShip.activity ? (
                    <>
                      <span>{t(selectedShip.activity.label)}</span>
                      <progress value={selectedShip.activity.progress} max={100} />
                    </>
                  ) : (
                    <span>{t("Keine laufende Aktivität")}</span>
                  )}
                </div>
              </>
            ) : null}
            {detailTab === "equipment" ? (
              <div className="ship-equipment">
                <div className="ship-module-layout">
                  <ShipSchematic
                    variant={selectedShip.class}
                    label={t("Modulplätze des Schiffs")}
                    designLabel={selectedShip.name}
                  />
                  <div className="ship-module-slots">
                    {slots.map((slot) => {
                      const installed = modules.find(
                        (module) => module.id === selectedShip.modules[slot],
                      );
                      return (
                        <div
                          className={"ship-module-slot " + (installed ? "occupied" : "empty")}
                          key={slot}
                        >
                          <span>
                            {t(
                              slot === "drive"
                                ? "Antrieb"
                                : slot === "reactor"
                                  ? "Reaktor"
                                  : slot === "utility"
                                    ? "Utility"
                                    : "Fracht",
                            )}
                          </span>
                          <strong>{installed?.name ?? t("Freier Modulplatz")}</strong>
                          <small>{installed ? t("Belegt") : t("Frei")}</small>
                          {installed ? (
                            <button
                              type="button"
                              disabled={!csrfToken || saving}
                              onClick={() =>
                                void perform("/api/ships/module", "DELETE", {
                                  shipId: selectedShip.id,
                                  slot,
                                })
                              }
                            >
                              {t("Ausbauen")}
                            </button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
                <h3>{t("Verfügbare Module")}</h3>
                <div className="ship-module-catalog">
                  {modules.map((module) => {
                    const compatible = module.compatibleClasses.includes(selectedShip.class);
                    return (
                      <button
                        type="button"
                        key={module.id}
                        className={
                          "ship-module-option" + (selectedModuleId === module.id ? " selected" : "")
                        }
                        onClick={() => setSelectedModuleId(module.id)}
                      >
                        <span className={compatible ? "compatibility-ok" : "compatibility-no"}>
                          {compatible ? "✓" : "×"}
                        </span>
                        <span>
                          <strong>{module.name}</strong>
                          <small>{module.description}</small>
                          <small>
                            {t("Kompatibel")}:{" "}
                            {module.compatibleClasses
                              .map((value) =>
                                t(
                                  value === "scout"
                                    ? "Aufklärer"
                                    : value === "courier"
                                      ? "Kurier"
                                      : "Fregatte",
                                ),
                              )
                              .join(", ")}
                          </small>
                        </span>
                        <b>{module.cost} cr</b>
                      </button>
                    );
                  })}
                </div>
                {selectedModule ? (
                  <div className="ship-module-confirm">
                    <h3>{selectedModule.name}</h3>
                    <p>{selectedModule.description}</p>
                    <p>
                      {t("Slot")}:{" "}
                      {t(
                        selectedModule.slot === "drive"
                          ? "Antrieb"
                          : selectedModule.slot === "reactor"
                            ? "Reaktor"
                            : selectedModule.slot === "utility"
                              ? "Utility"
                              : "Fracht",
                      )}{" "}
                      · {t("Richtwert")}: {selectedModule.cost} cr
                    </p>
                    <p>
                      {t(
                        "Die Kosten sind ein Vorschauwert und werden vor Anbindung der Wirtschaft noch nicht abgebucht.",
                      )}
                    </p>
                    <p>
                      {t("Kompatibilität")}:{" "}
                      {selectedModule.compatibleClasses.includes(selectedShip.class)
                        ? t("Kompatibel")
                        : t("Nicht kompatibel")}
                    </p>
                    <div className="ship-module-stats">
                      <h4>{t("Wertevergleich")}</h4>
                      {comparisonStats.map((stat) => (
                        <div key={stat}>
                          <span>{t(stat)}</span>
                          <strong>
                            {replacedModule?.stats[stat] ?? 0} → {selectedModule.stats[stat] ?? 0}
                          </strong>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      disabled={
                        !csrfToken ||
                        saving ||
                        !selectedModule.compatibleClasses.includes(selectedShip.class)
                      }
                      onClick={() =>
                        void perform("/api/ships/module", "PUT", {
                          shipId: selectedShip.id,
                          moduleId: selectedModule.id,
                        })
                      }
                    >
                      {saving ? t("Wird gespeichert …") : t("Einbau bestätigen")}
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setSelectedModuleId(null)}
                    >
                      {t("Abbrechen")}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
            {detailTab === "cargo" ? (
              <div className="ship-cargo-panel">
                <h3>{t("Frachtraum")}</h3>
                <div>
                  <strong>
                    {selectedShip.cargoUsed} / {selectedShip.cargoCapacity}
                  </strong>
                  <span>{t("Einheiten belegt")}</span>
                </div>
                <progress
                  value={selectedShip.cargoUsed}
                  max={Math.max(1, selectedShip.cargoCapacity)}
                />
                <p>
                  {t("Ladungsbewegungen und Lagertransfers werden im Inventarbereich verwaltet.")}
                </p>
              </div>
            ) : null}
          </aside>
        ) : (
          <aside className="ship-detail-panel ships-empty">
            <p>{t("Wähle ein Schiff aus, um seine Details zu öffnen.")}</p>
          </aside>
        )}
      </div>

      <section className="ships-schematic-intro">
        <div>
          <div className="eyebrow">{t("2D-SCHIFFSDARSTELLUNG")}</div>
          <h2>{t("Schiffsklassen")}</h2>
          <p>{t("Schematische Referenzen der verfügbaren Rumpfklassen.")}</p>
        </div>
      </section>
      <div className="ships-schematic-grid">
        {shipTypes.map((design) => (
          <article className="ships-schematic-card" key={design.variant}>
            <div className="eyebrow">{t("SCHEMATISCHE REFERENZ")}</div>
            <h2>{t(design.name)}</h2>
            <p>{t(design.description)}</p>
            <ShipSchematic
              variant={design.variant}
              label={t("Schematische Draufsicht: ") + t(design.name)}
              designLabel={t(design.name)}
            />
          </article>
        ))}
      </div>
      <section className="ships-upgrade-preview">
        <div className="eyebrow">{t("2.5D-SCHIFFSAUSBAU")}</div>
        <h2>{t("Perspektivisches Moduldeck")}</h2>
        <p>
          {t(
            "Die 2.5D-Grafik ergänzt die interaktive Modulplatzübersicht als räumliche Layoutreferenz.",
          )}
        </p>
        <ShipUpgradeDeckPreview
          label={t("Perspektivische 2.5D-Ansicht eines schematischen Schiffsdecks")}
          slotLabels={{
            drive: t("Antrieb"),
            reactor: t("Reaktor"),
            cargo: t("Fracht"),
            utility: t("Utility"),
          }}
        />
      </section>
      {!csrfToken ? (
        <small>{t("Bitte erneut anmelden, um Änderungen sicher zu speichern.")}</small>
      ) : null}
    </section>
  );
}
2026-12-30T17:44:08.6239773

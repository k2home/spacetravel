import { fillIn, useGameRules } from "../api/gameRules.js";
import { useEffect, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { CraftingPanel } from "./CraftingPanel.js";
import { LostShips } from "./LostShips.js";
import { ShipHistory } from "./ShipHistory.js";
import { SalvagePanel } from "./SalvagePanel.js";
import { MiningPanel } from "./MiningPanel.js";
import { OrderPanel } from "./OrderPanel.js";
import { ShipCarePanel } from "./ShipCarePanel.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import type { FleetRules } from "./travelModel.js";
import { useAuth } from "../auth/AuthProvider.js";
import { ShipSchematic, type ShipDamageZone } from "../components/ShipSchematic.js";
import type { ApiResponses } from "../../shared/contracts.js";
import type { Paint } from "../../shared/paint.js";
import { ModuleTable } from "./ModuleTable.js";
import { ShipLoadouts } from "./ShipLoadouts.js";
import { ShipPaint } from "./ShipPaint.js";
import { shipClassName, shipTypes, type ShipClass } from "./shipClasses.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type ModuleSlot = "drive" | "reactor" | "utility" | "cargo" | "weapon" | "computer";
type ShipSlot = ModuleSlot | "utility2" | "weapon2";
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
  modules: Record<ModuleSlot, string | null> & Partial<Record<ShipSlot, string | null>>;
  paint?: Paint;
  crewId?: string;
  wear?: number;
};
type Fleet = {
  id: string;
  name: string;
  shipIds: string[];
  leaderShipId: string | null;
  createdAt: string;
  rules?: FleetRules;
};
type ShipModule = {
  id: string;
  name: string;
  slot: ModuleSlot;
  description: string;
  compatibleClasses: ShipClass[];
  stats: Record<string, number>;
  cost: number;
  quality: "standard" | "fine" | "superior" | "special" | "faction";
};
type Overview = { ships: ManagedShip[]; fleets: Fleet[]; modules: ShipModule[] };

type Shipyard = {
  balanceMinorUnits: string;
  currency: { name: string; fractionDigits: number };
  shipPrices: Record<ShipClass, number>;
  slots: Record<ShipClass, ShipSlot[]>;
  resaleValues: Record<string, number>;
  repairCosts: Record<string, number>;
  dockedShipIds: string[];
  storedModules: Record<string, string[]>;
  friendlyFactions: string[];
  factionModules: Array<{
    moduleId: string;
    factionName: string;
    allied: boolean;
    shipIds: string[];
  }>;
};
const detailTabs = ["status", "equipment", "cargo", "mining", "crafting", "order"] as const;
type DetailTab = (typeof detailTabs)[number];
const slotNames: Record<ModuleSlot, string> = {
  drive: "Antrieb",
  reactor: "Reaktor",
  utility: "Zusatzplatz",
  weapon: "Bewaffnung",
  computer: "Bordcomputer",
  cargo: "Fracht",
};
const slotKind = (slot: ShipSlot) => slot.replace("2", "") as ModuleSlot;

export function ShipsPage() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { language } = usePreferences();
  const shipyard = useApiResource<Shipyard>("/api/shipyard");
  const { data, loading, error, reload } = useApiResource<Overview>("/api/ships");
  const ships = data?.ships ?? [];
  const ownShips = ships.filter((ship) => !ship.crewId).length;
  const fleets = data?.fleets ?? [];
  const modules = data?.modules ?? [];
  const moduleName = (module: ShipModule) =>
    t(module.name) +
    (module.quality === "fine"
      ? ` (${t("fein")})`
      : module.quality === "superior"
        ? ` (${t("meisterhaft")})`
        : "");
  const [section, setSection] = useState<"ships" | "fleets">("ships");
  // Links from other pages name a ship and a tab.
  const [wanted] = useSearchParams();
  const [selectedShipId, setSelectedShipId] = useState<string | null>(wanted.get("ship"));
  const [detailTab, setDetailTab] = useState<DetailTab>(
    detailTabs.find((tab) => tab === wanted.get("tab")) ?? "status",
  );
  const [shipName, setShipName] = useState("");
  const [fleetName, setFleetName] = useState("");
  const [selectedFleetId, setSelectedFleetId] = useState<string | null>(null);
  const [selectedModuleId, setSelectedModuleId] = useState<string | null>(null);
  const [wantedSlot, setWantedSlot] = useState<ShipSlot | null>(null);
  const [saving, setSaving] = useState(false);
  const [sellingShipId, setSellingShipId] = useState<string | null>(null);
  const [newShipName, setNewShipName] = useState("");
  const [newShipClass, setNewShipClass] = useState<keyof Shipyard["shipPrices"]>("scout");
  // Kept after an unanswered request so that a manual retry cannot buy something twice.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const codex = useApiResource<ApiResponses["/api/codex"]>("/api/codex");
  const classFigures = codex.data?.ships.find((ship) => ship.class === newShipClass);
  const percent = (value: number) => (value > 0 ? "+" : "") + value + " %";
  const selectedShip = ships.find((ship) => ship.id === selectedShipId) ?? null;
  const failures: Record<ShipDamageZone, string> = {
    bow: t("Bug beschädigt: Angriff halbiert"),
    aft: t("Heck beschädigt: Reisen dauern länger"),
    port: t("Backbord beschädigt: Schilde halbiert"),
    starboard: t("Steuerbord beschädigt: kein Tiefenscan, gezielte Treffer wirken seltener"),
  };
  // Better modules only appear when this ship carries or uses them.
  const offeredModules = modules.filter(
    (module) =>
      module.quality === "standard" ||
      module.quality === "faction" ||
      (selectedShip !== null &&
        (Object.values(selectedShip.modules).includes(module.id) ||
          (shipyard.data?.storedModules[selectedShip.id] ?? []).includes(module.id))),
  );
  const selectedFleet = fleets.find((fleet) => fleet.id === selectedFleetId) ?? null;

  useEffect(() => {
    if (!selectedShipId && ships[0]) setSelectedShipId(ships[0].id);
    if (selectedShipId && ships.length > 0 && !ships.some((ship) => ship.id === selectedShipId))
      setSelectedShipId(ships[0]?.id ?? null);
  }, [selectedShipId, ships]);

  useEffect(() => {
    setShipName(selectedShip?.name ?? "");
  }, [selectedShip?.id, selectedShip?.name]);

  useLiveReload(["events"], reload, 15_000);

  async function perform(
    path: string,
    method: "POST" | "PUT" | "DELETE" | "PATCH",
    body: Record<string, unknown>,
  ): Promise<boolean> {
    if (!csrfToken || saving) return false;
    setSaving(true);
    setFeedback(null);
    setActionError(null);
    try {
      const fingerprint = JSON.stringify([path, body]);
      const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
      const purchase = path.startsWith("/api/shipyard/") || path === "/api/ships/supplies";
      if (purchase) setPending({ fingerprint, key });
      await apiRequest(path, {
        method,
        csrfToken,
        body: purchase ? { ...body, idempotencyKey: key } : body,
      });
      setPending(null);
      setFeedback(t("Änderung wurde gespeichert."));
      if (!path.startsWith("/api/shipyard/modules")) setSelectedModuleId(null);
      await Promise.all([reload(), shipyard.reload()]);
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) setPending(null);
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      setSaving(false);
    }
  }

  const rules = useGameRules();
  const fleetRules = selectedFleet?.rules ?? { speedFactor: 1, refuel: false, shareFuel: true };
  const saveRules = (change: Partial<FleetRules>) =>
    perform("/api/fleets/rules", "PUT", {
      fleetId: selectedFleet!.id,
      ...fleetRules,
      ...change,
    });

  async function createFleet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (fleetName.trim().length < 2) return;
    if (await perform("/api/fleets", "POST", { name: fleetName })) setFleetName("");
  }

  async function buyShip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const deliveryShipId = shipyard.data?.dockedShipIds[0];
    if (!deliveryShipId) return;
    const body = { deliveryShipId, shipClass: newShipClass, name: newShipName };
    if (await perform("/api/shipyard/ships", "POST", body)) setNewShipName("");
  }

  const newShipType = shipTypes.find((type) => type.variant === newShipClass)!;
  const credits = (amount: number) => amount.toLocaleString(language) + " Credits";
  const balance = shipyard.data
    ? Number(shipyard.data.balanceMinorUnits) / 10 ** shipyard.data.currency.fractionDigits
    : 0;
  const docked = selectedShip
    ? (shipyard.data?.dockedShipIds.includes(selectedShip.id) ?? false)
    : false;
  const selectedModule = modules.find((module) => module.id === selectedModuleId) ?? null;
  const slots = selectedShip ? (shipyard.data?.slots[selectedShip.class] ?? []) : [];
  const fittingSlots = slots.filter((slot) => slotKind(slot) === selectedModule?.slot);
  // The chosen slot, otherwise a free one.
  const targetSlot =
    fittingSlots.find((slot) => slot === wantedSlot) ??
    fittingSlots.find((slot) => !selectedShip?.modules[slot]) ??
    fittingSlots[0];
  const replacedModule =
    selectedShip && targetSlot
      ? (modules.find((module) => module.id === selectedShip.modules[targetSlot]) ?? null)
      : null;
  const moduleReady =
    selectedModule && selectedShip
      ? selectedModule.cost === 0 ||
        (shipyard.data?.storedModules[selectedShip.id]?.includes(selectedModule.id) ?? false)
      : false;
  const sellerOf = (moduleId: string) =>
    shipyard.data?.factionModules.find((entry) => entry.moduleId === moduleId);
  const seller = selectedModule ? sellerOf(selectedModule.id) : undefined;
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
                        {t(shipClassName(ship.class))} · {ship.hull}/{ship.maxHull} {t("Hülle")}
                        {ship.crewId ? ` · ${t("Crew")}` : ""}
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
              <LostShips
                owner="player"
                version={ships.map((ship) => ship.id).join()}
                onChanged={() => Promise.all([reload(), shipyard.reload()])}
              />
              <SalvagePanel
                version={ships.map((ship) => `${ship.id}:${ship.cargoUsed}`).join()}
                onChanged={reload}
              />
              {shipyard.data ? (
                <form className="ship-create-form" onSubmit={(event) => void buyShip(event)}>
                  <h3>{t("Neues Schiff kaufen")}</h3>
                  <p>
                    {t("Guthaben")}: {credits(balance)}
                  </p>
                  <label>
                    {t("Schiffsklasse")}
                    <select
                      value={newShipClass}
                      onChange={(event) =>
                        setNewShipClass(event.target.value as keyof Shipyard["shipPrices"])
                      }
                    >
                      {shipTypes.map((type) => (
                        <option key={type.variant} value={type.variant}>
                          {t(type.name)} ({credits(shipyard.data!.shipPrices[type.variant])})
                        </option>
                      ))}
                    </select>
                  </label>
                  <ShipSchematic
                    variant={newShipClass}
                    label={t("Schematische Draufsicht: ") + t(newShipType.name)}
                    designLabel={t(newShipType.name)}
                  />
                  <p>{t(newShipType.description)}</p>
                  {classFigures ? (
                    <dl className="ship-class-figures">
                      {(
                        [
                          [t("Fracht"), classFigures.cargo],
                          [t("Tank"), classFigures.fuel],
                          [t("Hülle"), classFigures.hull],
                          [t("Schilde"), classFigures.shield],
                          [t("Tempo"), percent(classFigures.speedPercent)],
                          [t("Sparsamkeit"), percent(classFigures.economyPercent)],
                          [t("Abbau"), percent(classFigures.miningPercent)],
                          [t("Modulplätze"), classFigures.slots.length],
                        ] as const
                      ).map(([label, value]) => (
                        <div key={label}>
                          <dt>{label}</dt>
                          <dd>{value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                  <label>
                    {t("Schiffsname")}
                    <input
                      value={newShipName}
                      onChange={(event) => setNewShipName(event.target.value)}
                      minLength={2}
                      maxLength={32}
                      required
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={
                      !csrfToken ||
                      saving ||
                      shipyard.data.dockedShipIds.length === 0 ||
                      balance < shipyard.data.shipPrices[newShipClass]
                    }
                  >
                    {t("Schiff kaufen")}
                  </button>
                  {shipyard.data.dockedShipIds.length === 0 ? (
                    <p>
                      {t("Zum Kaufen muss eines deiner Schiffe an einer Handelsstation liegen.")}
                    </p>
                  ) : null}
                </form>
              ) : null}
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
                        <small>
                          {[
                            ship.id === selectedFleet.leaderShipId ? t("Führungsschiff") : "",
                            assigned
                              ? ship.activity
                                ? `${t(ship.activity.label)} ${ship.activity.progress} %`
                                : t("Bereit")
                              : "",
                            assigned
                              ? `${t("Treibstoff")} ${Math.round(ship.fuel)} / ${ship.maxFuel}`
                              : "",
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                        </small>
                      </label>
                    );
                  })}
                  <div className="fleet-rules">
                    <h3>{t("Reiseregeln")}</h3>
                    <label>
                      {t("Geschwindigkeit")}
                      <select
                        value={fleetRules.speedFactor}
                        disabled={!csrfToken || saving}
                        onChange={(event) =>
                          void saveRules({ speedFactor: Number(event.target.value) })
                        }
                      >
                        {(rules?.speedFactors ?? [fleetRules.speedFactor]).map((factor) => (
                          <option key={factor} value={factor}>
                            {Math.round(factor * 100)} %
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={fleetRules.refuel}
                        disabled={!csrfToken || saving}
                        onChange={(event) => void saveRules({ refuel: event.target.checked })}
                      />
                      {t("An Zwischenzielen auftanken")}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={fleetRules.shareFuel}
                        disabled={!csrfToken || saving}
                        onChange={(event) => void saveRules({ shareFuel: event.target.checked })}
                      />
                      {t("Treibstoff untereinander teilen")}
                    </label>
                    <label>
                      <input
                        type="checkbox"
                        checked={fleetRules.useSupplies ?? false}
                        disabled={!csrfToken || saving}
                        onChange={(event) => void saveRules({ useSupplies: event.target.checked })}
                      />
                      {t("Vorräte bei Bedarf selbst einsetzen")}
                    </label>
                    <label>
                      {t("Vorräte je Schiff an Stationen nachkaufen")}
                      <select
                        value={fleetRules.restock ?? 0}
                        disabled={!csrfToken || saving}
                        onChange={(event) =>
                          void saveRules({ restock: Number(event.target.value) })
                        }
                      >
                        <option value={0}>{t("Nicht nachkaufen")}</option>
                        {[1, 2, 5, rules?.maxSupplies ?? 10].map((amount) => (
                          <option key={amount} value={amount}>
                            {t("bis zu")} {amount}
                          </option>
                        ))}
                      </select>
                      <small>
                        {fillIn(
                          t(
                            "Reparatursatz {kit} Credits, Treibstoffzelle {cell} Credits. Gilt nicht für Crew-Schiffe.",
                          ),
                          {
                            kit: rules?.supplyCredits["repair-kit"],
                            cell: rules?.supplyCredits["fuel-cell"],
                          },
                        )}
                      </small>
                    </label>
                    <p>
                      {t(
                        "Die Flotte fliegt mit dem Tempo des langsamsten Schiffs. Reisen startest du auf der Sternkarte.",
                      )}
                    </p>
                  </div>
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
                <p>{t(shipClassName(selectedShip.class))}</p>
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
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "mining"}
                className={detailTab === "mining" ? "active" : ""}
                onClick={() => setDetailTab("mining")}
              >
                {t("Abbau")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "crafting"}
                className={detailTab === "crafting" ? "active" : ""}
                onClick={() => setDetailTab("crafting")}
              >
                {t("Herstellung")}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={detailTab === "order"}
                className={detailTab === "order" ? "active" : ""}
                onClick={() => setDetailTab("order")}
              >
                {t("Auftrag")}
              </button>
            </div>
            {detailTab === "order" ? (
              <OrderPanel key={selectedShip.id} shipId={selectedShip.id} />
            ) : null}
            {detailTab === "status" ? (
              <>
                <ShipSchematic
                  variant={selectedShip.class}
                  label={t("Schiffsschadensübersicht")}
                  designLabel={selectedShip.name}
                  damage={selectedShip.damageZones}
                  modules={Object.values(selectedShip.modules)}
                  paint={selectedShip.paint}
                />
                {selectedShip.crewId ? null : (
                  <ShipPaint
                    key={`paint:${selectedShip.id}`}
                    ship={selectedShip}
                    disabled={!csrfToken || saving}
                    friends={shipyard.data?.friendlyFactions ?? []}
                    onSave={(paint) =>
                      void perform("/api/ships/paint", "PUT", {
                        shipId: selectedShip.id,
                        ...paint,
                      })
                    }
                  />
                )}
                <div className="ship-resource-grid">
                  {(
                    [
                      [t("Hülle"), selectedShip.hull, selectedShip.maxHull],
                      [t("Schilde"), selectedShip.shield, selectedShip.maxShield],
                      [t("Treibstoff"), Math.round(selectedShip.fuel), selectedShip.maxFuel],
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
                    <ul>
                      {selectedShip.damageZones.map((zone) => (
                        <li key={zone}>{failures[zone]}</li>
                      ))}
                      {selectedShip.hull < selectedShip.maxHull * 0.35 ? (
                        <li>
                          {t("Lebenserhaltung gestört: keine schnellen Reisen bis zur Reparatur")}
                        </li>
                      ) : null}
                    </ul>
                    <button
                      type="button"
                      disabled={!csrfToken || saving || !docked}
                      onClick={() =>
                        void perform("/api/shipyard/ships/repair", "POST", {
                          shipId: selectedShip.id,
                        })
                      }
                    >
                      {t("Reparieren")} ({credits(shipyard.data?.repairCosts[selectedShip.id] ?? 0)}
                      )
                    </button>
                    {docked ? null : <p>{t("Reparaturen sind an Handelsstationen möglich.")}</p>}
                  </div>
                ) : null}
                <ShipCarePanel
                  key={selectedShip.id}
                  ship={selectedShip}
                  groupIds={
                    fleets.find((fleet) => fleet.shipIds.includes(selectedShip.id))?.shipIds ?? [
                      selectedShip.id,
                    ]
                  }
                  disabled={!csrfToken || saving}
                  onUse={(supply) =>
                    perform("/api/ships/supplies", "POST", { shipId: selectedShip.id, supply })
                  }
                />
                {selectedShip.status === "operational" &&
                (shipyard.data?.repairCosts[selectedShip.id] ?? 0) > 0 ? (
                  <button
                    type="button"
                    className="secondary-button"
                    disabled={!csrfToken || saving || !docked}
                    onClick={() =>
                      void perform("/api/shipyard/ships/repair", "POST", {
                        shipId: selectedShip.id,
                      })
                    }
                  >
                    {t("Schiff warten")} ({credits(shipyard.data!.repairCosts[selectedShip.id]!)})
                  </button>
                ) : null}
                <details>
                  <summary>{t("Umbauten")}</summary>
                  <ShipHistory
                    key={`${selectedShip.id}:${Object.values(selectedShip.modules).join()}`}
                    shipId={selectedShip.id}
                    names={new Map(modules.map((module) => [module.id, module.name]))}
                  />
                </details>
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
                {selectedShip.crewId ? (
                  <p>
                    <Link to="/crew/ships">{t("Dieses Schiff gehört deiner Crew.")}</Link>
                  </p>
                ) : null}
                {shipyard.data && !selectedShip.crewId && ownShips > 1 ? (
                  <div className="ship-sale">
                    {sellingShipId === selectedShip.id ? (
                      <>
                        <p>
                          {t(
                            "Das Schiff wird mit seinen eingebauten Modulen verkauft. Das lässt sich nicht rückgängig machen.",
                          )}
                        </p>
                        <button
                          type="button"
                          disabled={!csrfToken || saving}
                          onClick={() =>
                            void perform("/api/shipyard/ships/sale", "POST", {
                              shipId: selectedShip.id,
                            }).then(() => setSellingShipId(null))
                          }
                        >
                          {t("Verkauf bestätigen")} (
                          {credits(shipyard.data.resaleValues[selectedShip.id] ?? 0)})
                        </button>
                        <button type="button" onClick={() => setSellingShipId(null)}>
                          {t("Abbrechen")}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={!csrfToken || saving || !docked}
                        onClick={() => setSellingShipId(selectedShip.id)}
                      >
                        {t("Schiff verkaufen")}
                      </button>
                    )}
                    {docked ? null : (
                      <p>{t("Zum Verkaufen muss dieses Schiff an einer Handelsstation liegen.")}</p>
                    )}
                  </div>
                ) : null}
              </>
            ) : null}
            {detailTab === "equipment" ? (
              <div className="ship-equipment">
                <div className="ship-module-layout">
                  <ShipSchematic
                    variant={selectedShip.class}
                    label={t("Modulplätze des Schiffs")}
                    designLabel={selectedShip.name}
                    modules={Object.values(selectedShip.modules)}
                    paint={selectedShip.paint}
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
                          <span>{t(slotNames[slotKind(slot)])}</span>
                          <strong>
                            {installed ? moduleName(installed) : t("Freier Modulplatz")}
                          </strong>
                          <small>{installed ? t("Belegt") : t("Frei")}</small>
                          {installed && !selectedShip.crewId ? (
                            <button
                              type="button"
                              disabled={!csrfToken || saving}
                              onClick={() =>
                                void perform("/api/ships/modules", "DELETE", {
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
                <ShipLoadouts
                  key={selectedShip.id}
                  ship={selectedShip}
                  stored={shipyard.data?.storedModules[selectedShip.id] ?? []}
                  names={new Map(modules.map((module) => [module.id, moduleName(module)]))}
                  free={new Set(modules.filter(({ cost }) => !cost).map(({ id }) => id))}
                  disabled={!csrfToken || saving}
                  onChange={(path, method, body) =>
                    perform(path, method, body as Record<string, unknown>)
                  }
                />
                <h3>{t("Verfügbare Module")}</h3>
                <div className="ship-module-catalog">
                  {offeredModules.map((module) => {
                    const compatible = module.compatibleClasses.includes(selectedShip.class);
                    return (
                      <button
                        type="button"
                        key={module.id}
                        className={
                          "ship-module-option" + (selectedModuleId === module.id ? " selected" : "")
                        }
                        onClick={() => {
                          setSelectedModuleId(module.id);
                          setWantedSlot(null);
                        }}
                      >
                        <span className={compatible ? "compatibility-ok" : "compatibility-no"}>
                          {compatible ? "✓" : "×"}
                        </span>
                        <span>
                          <strong>{moduleName(module)}</strong>
                          <small>{t(module.description)}</small>
                          <small>
                            {t("Kompatibel")}:{" "}
                            {module.compatibleClasses
                              .map((value) => t(shipClassName(value)))
                              .join(", ")}
                          </small>
                        </span>
                        <b>
                          {module.quality === "faction"
                            ? t(sellerOf(module.id)?.factionName ?? "")
                            : module.quality !== "standard"
                              ? t("Nur aus Werkstätten")
                              : module.cost
                                ? credits(module.cost)
                                : t("Kostenlos")}
                        </b>
                      </button>
                    );
                  })}
                </div>
                {selectedModule ? (
                  <div className="ship-module-confirm">
                    <h3>{moduleName(selectedModule)}</h3>
                    <p>{t(selectedModule.description)}</p>
                    <p>
                      {t("Slot")}: {t(slotNames[slotKind(selectedModule.slot)])}{" "}
                      {selectedModule.quality === "standard" || seller
                        ? `· ${t("Preis")}: ${credits(selectedModule.cost)}`
                        : `· ${t("Nur aus Werkstätten")}`}
                    </p>
                    <p>
                      {t(
                        "Gekaufte und ausgebaute Module liegen im Frachtraum des Schiffs. Grundausstattung ist kostenlos und wird nicht eingelagert.",
                      )}
                    </p>
                    <p>
                      {t("Kompatibilität")}:{" "}
                      {selectedModule.compatibleClasses.includes(selectedShip.class)
                        ? t("Kompatibel")
                        : t("Nicht kompatibel")}
                    </p>
                    {fittingSlots.length > 1 ? (
                      <label>
                        {t("Einbauplatz")}{" "}
                        <select
                          value={targetSlot}
                          onChange={(event) => setWantedSlot(event.target.value as ShipSlot)}
                        >
                          {fittingSlots.map((slot, index) => {
                            const current = modules.find(
                              (module) => module.id === selectedShip.modules[slot],
                            );
                            return (
                              <option key={slot} value={slot}>
                                {index + 1}: {current ? moduleName(current) : t("Frei")}
                              </option>
                            );
                          })}
                        </select>
                      </label>
                    ) : null}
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
                    <ModuleTable
                      modules={modules.filter(
                        (module) =>
                          module.slot === selectedModule.slot &&
                          module.compatibleClasses.includes(selectedShip.class),
                      )}
                      installed={Object.values(selectedShip.modules)}
                      nameOf={moduleName}
                      priceOf={(module) =>
                        module.quality === "standard" || module.quality === "faction"
                          ? credits(module.cost)
                          : t("Nur aus Werkstätten")
                      }
                    />
                    <button
                      type="button"
                      disabled={
                        !csrfToken ||
                        saving ||
                        !moduleReady ||
                        replacedModule?.id === selectedModule.id ||
                        !selectedModule.compatibleClasses.includes(selectedShip.class)
                      }
                      onClick={() =>
                        void perform("/api/ships/modules", "PUT", {
                          shipId: selectedShip.id,
                          moduleId: selectedModule.id,
                          ...(targetSlot ? { slot: targetSlot } : {}),
                        })
                      }
                    >
                      {saving ? t("Wird gespeichert …") : t("Einbau bestätigen")}
                    </button>
                    {seller ? (
                      <p>
                        {seller.allied
                          ? fillIn(t("Verkauf nur an Stationen der Fraktion {faction}."), {
                              faction: t(seller.factionName),
                            })
                          : fillIn(
                              t(
                                "Diese Fraktion verkauft das Modul nur an Verbündete und nur an ihren Stationen: {faction}.",
                              ),
                              { faction: t(seller.factionName) },
                            )}
                      </p>
                    ) : null}
                    {selectedModule.cost > 0 &&
                    (selectedModule.quality === "standard" || seller) ? (
                      <button
                        type="button"
                        disabled={
                          !csrfToken ||
                          saving ||
                          !docked ||
                          balance < selectedModule.cost ||
                          (seller !== undefined &&
                            !(seller.allied && seller.shipIds.includes(selectedShip.id)))
                        }
                        onClick={() =>
                          void perform("/api/shipyard/modules", "POST", {
                            shipId: selectedShip.id,
                            moduleId: selectedModule.id,
                          })
                        }
                      >
                        {t("Kaufen")} ({credits(selectedModule.cost)})
                      </button>
                    ) : null}
                    {selectedModule.cost > 0 && !docked ? (
                      <p>{t("Zum Kaufen muss dieses Schiff an einer Handelsstation liegen.")}</p>
                    ) : null}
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
            {detailTab === "crafting" ? (
              <CraftingPanel
                key={selectedShip.id}
                shipId={selectedShip.id}
                onChanged={async () => {
                  await Promise.all([reload(), shipyard.reload()]);
                }}
              />
            ) : null}
            {detailTab === "mining" ? (
              <MiningPanel key={selectedShip.id} shipId={selectedShip.id} onChanged={reload} />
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
      {!csrfToken ? (
        <small>{t("Bitte erneut anmelden, um Änderungen sicher zu speichern.")}</small>
      ) : null}
    </section>
  );
}

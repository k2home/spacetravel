import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { LostShips } from "./LostShips.js";
import { OrderPanel } from "./OrderPanel.js";
import { formatMoney } from "./marketModel.js";

type ShipClass = "scout" | "courier" | "frigate";
type CrewShip = {
  id: string;
  name: string;
  class: ShipClass;
  hull: number;
  maxHull: number;
  pilot: { id: string; name: string } | null;
  onRoute: boolean;
  onOperation: boolean;
  fleetName: string | null;
  systemName: string;
  destinationName: string | null;
  arrivesAt: string | null;
  underAttack: boolean;
  cargo: number;
  repairCost: number;
  resaleValue: number;
};
type CrewFleet = {
  crewName: string;
  mayUse: boolean;
  mayTrade: boolean;
  mayRoute: boolean;
  treasuryMinorUnits: string;
  currency: { name: string; fractionDigits: number };
  shipPrices: Record<ShipClass, number>;
  maxShips: number;
  deliveryShips: Array<{ id: string; name: string }>;
  ships: CrewShip[];
};

const refreshMs = 30_000;

export function CrewShipsPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { account, csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<CrewFleet>("/api/crew/ships");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [sellingId, setSellingId] = useState<string | null>(null);
  const [routeId, setRouteId] = useState<string | null>(null);
  const [shipClass, setShipClass] = useState<ShipClass>("scout");
  const [name, setName] = useState("");
  const [delivery, setDelivery] = useState("");
  const busy = useRef(false);
  // A failed payment is repeated with the same key, so it cannot be booked twice.
  const attempt = useRef<{ signature: string; key: string } | null>(null);
  useLiveReload(["crew"], reload, refreshMs);

  const classes: Record<ShipClass, string> = {
    scout: t("Aufklärer"),
    courier: t("Kurier"),
    frigate: t("Fregatte"),
  };
  const credits = (value: number) => `${value.toLocaleString(language)} ${data?.currency.name}`;

  async function run(action: string, body: Record<string, unknown>, success: string) {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    const signature = JSON.stringify([action, body]);
    if (attempt.current?.signature !== signature) {
      attempt.current = { signature, key: crypto.randomUUID() };
    }
    try {
      await apiRequest("/api/crew/ships/" + action, {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: attempt.current.key },
      });
      attempt.current = null;
      setFeedback(success);
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      await reload();
      busy.current = false;
    }
  }

  const deliveryId =
    data?.deliveryShips.find((ship) => ship.id === delivery)?.id ?? data?.deliveryShips[0]?.id;
  async function buy(event: FormEvent) {
    event.preventDefault();
    const bought = await run(
      "buy",
      { shipClass, name, deliveryShipId: deliveryId },
      t("Schiff gekauft."),
    );
    if (bought) setName("");
  }

  function whereabouts(ship: CrewShip): string {
    if (ship.underAttack) return t("Von Piraten angehalten");
    if (!ship.arrivesAt) return ship.systemName;
    const time = new Date(ship.arrivesAt).toLocaleString(language, {
      dateStyle: "short",
      timeStyle: "short",
    });
    return `${t("Unterwegs nach")} ${ship.destinationName}, ${t("Ankunft")} ${time}`;
  }

  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("CREW")}</div>
        <h1>{t("Schiffe der Crew")}</h1>
        <p>
          <Link to="/crew">{t("Zurück zur Crew")}</Link>
          {" · "}
          <Link to="/crew/operations">{t("Flotten und Einsätze")}</Link>
        </p>
      </header>
      <div className="crew-feedback">
        {error || actionError ? (
          <p className="form-error" role="alert">
            {actionError || error?.message}
          </p>
        ) : null}
        {feedback ? <p role="status">{feedback}</p> : null}
      </div>
      {!data && !error ? <p role="status">{t("Schiffsdaten werden geladen …")}</p> : null}
      {data ? (
        <div className="social-layout">
          <div>
            <article className="market-station">
              <h2>
                {t("Bestand")} ({data.ships.length} / {data.maxShips})
              </h2>
              <p>
                {t(
                  "Übernimm ein freies Schiff, dann steuerst du es wie dein eigenes. Fracht bleibt bei der Rückgabe an Bord.",
                )}
              </p>
              {data.ships.length ? (
                <ul>
                  {data.ships.map((ship) => {
                    const mine = ship.pilot?.id === account?.id;
                    const idle = ship.pilot === null && !ship.onRoute && !ship.onOperation;
                    return (
                      <li key={ship.id}>
                        <div>
                          <strong>{ship.name}</strong>
                          <span>
                            {classes[ship.class]} · {ship.hull}/{ship.maxHull} {t("Hülle")}
                          </span>
                          <span>{whereabouts(ship)}</span>
                          <small>
                            {ship.pilot
                              ? `${t("Gesteuert von")} ${ship.pilot.name}`
                              : ship.onRoute
                                ? t("Auf einer Route")
                                : ship.onOperation
                                  ? t("Im Einsatz")
                                  : t("Frei")}
                            {ship.fleetName ? ` · ${t("Flotte")} ${ship.fleetName}` : ""}
                            {ship.cargo ? ` · ${ship.cargo} ${t("Einheiten Fracht")}` : ""}
                          </small>
                        </div>
                        <div className="base-claims">
                          {idle && data.mayUse ? (
                            <button
                              type="button"
                              onClick={() =>
                                void run("take", { shipId: ship.id }, t("Du steuerst das Schiff."))
                              }
                            >
                              {t("Übernehmen")}
                            </button>
                          ) : null}
                          {mine || (ship.pilot !== null && data.mayTrade) ? (
                            <button
                              type="button"
                              onClick={() =>
                                void run(
                                  "release",
                                  { shipId: ship.id },
                                  t("Das Schiff gehört wieder zum freien Bestand."),
                                )
                              }
                            >
                              {mine ? t("Zurückgeben") : t("Zurückholen")}
                            </button>
                          ) : null}
                          {ship.repairCost > 0 && data.mayUse && (idle || mine) ? (
                            <button
                              type="button"
                              disabled={ship.arrivesAt !== null}
                              onClick={() =>
                                void run("repair", { shipId: ship.id }, t("Schiff repariert."))
                              }
                            >
                              {t("Reparieren")} ({credits(ship.repairCost)})
                            </button>
                          ) : null}
                          {idle && data.mayTrade && sellingId !== ship.id ? (
                            <button
                              type="button"
                              disabled={ship.arrivesAt !== null || ship.cargo > 0}
                              onClick={() => setSellingId(ship.id)}
                            >
                              {t("Schiff verkaufen")}
                            </button>
                          ) : null}
                          {idle && sellingId === ship.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() =>
                                  void run("sell", { shipId: ship.id }, t("Schiff verkauft.")).then(
                                    () => setSellingId(null),
                                  )
                                }
                              >
                                {t("Verkauf bestätigen")} ({credits(ship.resaleValue)})
                              </button>
                              <button type="button" onClick={() => setSellingId(null)}>
                                {t("Abbrechen")}
                              </button>
                            </>
                          ) : null}
                          {(idle || ship.onRoute) && data.mayRoute ? (
                            <button
                              type="button"
                              aria-expanded={routeId === ship.id}
                              onClick={() => setRouteId(routeId === ship.id ? null : ship.id)}
                            >
                              {t("Route")}
                            </button>
                          ) : null}
                        </div>
                        {routeId === ship.id && (idle || ship.onRoute) ? (
                          <OrderPanel shipId={ship.id} crew onChanged={reload} />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>{t("Die Crew besitzt noch keine Schiffe.")}</p>
              )}
              <LostShips
                owner="crew"
                version={data.ships.map((ship) => ship.id).join()}
                onChanged={reload}
              />
            </article>
          </div>
          <div>
            <article className="market-station">
              <h2>{t("Neues Schiff kaufen")}</h2>
              <p>
                {t("Crew-Kasse")}:{" "}
                {formatMoney(data.treasuryMinorUnits, data.currency.fractionDigits, language)}{" "}
                {data.currency.name}
              </p>
              {!data.mayTrade ? (
                <p>{t("Zum Kaufen und Verkaufen fehlt dir das Crew-Recht.")}</p>
              ) : deliveryId ? (
                <form className="plan-form" onSubmit={(event) => void buy(event)}>
                  <label>
                    {t("Schiffsklasse")}
                    <select
                      value={shipClass}
                      onChange={(event) => setShipClass(event.target.value as ShipClass)}
                    >
                      {(Object.keys(classes) as ShipClass[]).map((entry) => (
                        <option key={entry} value={entry}>
                          {classes[entry]} ({credits(data.shipPrices[entry])})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    {t("Schiffsname")}
                    <input
                      value={name}
                      minLength={2}
                      maxLength={32}
                      required
                      onChange={(event) => setName(event.target.value)}
                    />
                  </label>
                  <label>
                    {t("Lieferung zum Standort von")}
                    <select
                      value={deliveryId}
                      onChange={(event) => setDelivery(event.target.value)}
                    >
                      {data.deliveryShips.map((ship) => (
                        <option key={ship.id} value={ship.id}>
                          {ship.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button type="submit" disabled={name.trim().length < 2}>
                    {t("Aus der Crew-Kasse kaufen")}
                  </button>
                </form>
              ) : (
                <p>{t("Zum Kaufen muss eines deiner Schiffe an einer Handelsstation liegen.")}</p>
              )}
            </article>
          </div>
        </div>
      ) : null}
    </section>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";
import { orderProblem } from "./orderModel.js";

type Action = "none" | "sell" | "buy" | "mine";
type Sector = { x: number; y: number; z: number };
type Step = {
  sector: Sector;
  systemId: string;
  name: string;
  action: Action;
  itemId: string | null;
  quantity: number | null;
  limitMinorUnits: string | null;
};
type Named = { id: string; name: string };
type Orders = {
  currency: { name: string; fractionDigits: number };
  maxSteps: number;
  ships: Array<{
    shipId: string;
    capable: boolean;
    order: {
      steps: Step[];
      repeating: boolean;
      autoCombat: boolean;
      status: "running" | "paused" | "finished";
      step: number;
      problem: string | null;
    } | null;
  }>;
  items: Named[];
  resources: Named[];
  places: Array<{ systemId: string; name: string; sector: Sector; inhabited: boolean }>;
};

/** Standing order of one ship, or route of a crew ship: a list of places and what to do there. */
export function OrderPanel({
  shipId,
  crew = false,
  onChanged,
}: {
  shipId: string;
  crew?: boolean;
  onChanged?: () => Promise<void>;
}) {
  const path = crew ? "/api/crew/ships/orders" : "/api/ships/orders";
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Orders>(path);
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [repeating, setRepeating] = useState(true);
  const [autoCombat, setAutoCombat] = useState(false);
  const [placeId, setPlaceId] = useState("");
  const [action, setAction] = useState<Action>("none");
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("");
  const [limit, setLimit] = useState("");
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  useLiveReload([crew ? "crew" : "events"], reload, 20_000);

  const entry = data?.ships.find((ship) => ship.shipId === shipId);
  const order = entry?.order ?? null;
  const place = data?.places.find((other) => other.systemId === placeId) ?? data?.places[0];
  const digits = data?.currency.fractionDigits ?? 2;
  const goods = (action === "mine" ? data?.resources : data?.items) ?? [];
  // Stations only exist in inhabited systems.
  const possible: Action[] = place?.inhabited ? ["none", "sell", "buy", "mine"] : ["none", "mine"];
  const chosen = possible.includes(action) ? action : "none";
  useEffect(() => {
    setItemId("");
  }, [chosen]);

  if (!data || !entry) {
    return error ? (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    ) : (
      <p role="status">{t("Auftrag wird geladen …")}</p>
    );
  }

  const actions: Record<Action, string> = {
    none: t("Nur anfliegen"),
    sell: t("Verkaufen"),
    buy: t("Einkaufen"),
    mine: t("Abbauen, bis der Frachtraum voll ist"),
  };
  const itemName = (id: string) =>
    t([...data.items, ...data.resources].find((item) => item.id === id)?.name ?? id);
  const describe = (step: Step) =>
    [
      actions[step.action],
      step.quantity === null ? "" : `${step.quantity} ×`,
      step.itemId ? itemName(step.itemId) : step.action === "sell" ? t("alle Handelswaren") : "",
      step.limitMinorUnits
        ? `(${step.action === "sell" ? t("mindestens") : t("höchstens")} ${formatMoney(step.limitMinorUnits, digits, language)} ${data.currency.name})`
        : "",
    ]
      .filter(Boolean)
      .join(" ");

  async function send(method: "PUT" | "POST", body: Record<string, unknown>) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setActionError("");
    try {
      await apiRequest(path, { method, csrfToken, body: { shipId, ...body } });
      setSteps(null);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      setSaving(false);
      await reload();
      await onChanged?.();
    }
  }

  const amount = quantity === "" ? null : Math.trunc(Number(quantity));
  const price = limit === "" ? null : Math.round(Number(limit) * 10 ** digits);
  const trades = chosen === "sell" || chosen === "buy";
  const complete =
    place !== undefined &&
    (amount === null || (amount >= 1 && amount <= 10_000)) &&
    (price === null || price >= 1) &&
    (chosen !== "buy" || (itemId !== "" && amount !== null));
  const addStep = () => {
    if (!place || !complete) return;
    const { sector, systemId, name } = place;
    setSteps([
      ...(steps ?? []),
      {
        sector,
        systemId,
        name,
        action: chosen,
        itemId: chosen === "none" || itemId === "" ? null : itemId,
        quantity: trades ? amount : null,
        limitMinorUnits: trades && price !== null ? String(price) : null,
      },
    ]);
    setQuantity("");
    setLimit("");
  };
  const states = {
    running: t("Läuft"),
    paused: t("Angehalten"),
    finished: t("Abgeschlossen"),
  };

  return (
    <section className="order-panel" aria-label={t("Selbstständiger Auftrag")}>
      <h3>{t("Selbstständiger Auftrag")}</h3>
      <p>
        {crew
          ? t(
              "Das Schiff arbeitet ohne steuerndes Mitglied. Käufe und Kosten zahlt die Crew-Kasse, bei Angriffen kämpft es selbst.",
            )
          : t(
              "Das Schiff fliegt die Ziele der Reihe nach an, tankt unterwegs und arbeitet auch weiter, wenn du nicht im Spiel bist.",
            )}
      </p>
      {actionError || error ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {!entry.capable ? <p>{t("Dafür braucht das Schiff einen Navigationscomputer.")}</p> : null}
      {order && steps === null ? (
        <>
          <p>
            <strong>{states[order.status]}</strong>
            {order.repeating ? ` · ${t("wird wiederholt")}` : ""}
            {order.autoCombat ? ` · ${t("kämpft selbst")}` : ""}
          </p>
          {order.problem ? <p role="status">{orderProblem(order.problem, t)}</p> : null}
          <ol>
            {order.steps.map((step, index) => (
              <li
                key={index}
                aria-current={
                  order.status !== "finished" && index === order.step ? "step" : undefined
                }
              >
                <strong>{step.name}</strong>: {describe(step)}
              </li>
            ))}
          </ol>
          <div className="order-actions">
            <button
              type="button"
              disabled={saving || !csrfToken || (order.status !== "running" && !entry.capable)}
              onClick={() =>
                void send("POST", { action: order.status === "running" ? "pause" : "resume" })
              }
            >
              {order.status === "running"
                ? t("Auftrag anhalten")
                : order.status === "paused"
                  ? t("Auftrag fortsetzen")
                  : t("Erneut starten")}
            </button>
            <button
              type="button"
              disabled={saving || !csrfToken}
              onClick={() => {
                setSteps(order.steps);
                setRepeating(order.repeating);
                setAutoCombat(order.autoCombat);
              }}
            >
              {t("Auftrag bearbeiten")}
            </button>
            <button
              type="button"
              disabled={saving || !csrfToken}
              onClick={() => void send("POST", { action: "cancel" })}
            >
              {t("Auftrag beenden")}
            </button>
          </div>
        </>
      ) : (
        <>
          {steps?.length ? (
            <ol>
              {steps.map((step, index) => (
                <li key={index}>
                  <strong>{step.name}</strong>: {describe(step)}{" "}
                  <button
                    type="button"
                    aria-label={`${t("Schritt entfernen")}: ${step.name}`}
                    onClick={() => setSteps(steps.filter((_, other) => other !== index))}
                  >
                    {t("Entfernen")}
                  </button>
                </li>
              ))}
            </ol>
          ) : null}
          {(steps?.length ?? 0) < data.maxSteps ? (
            <fieldset>
              <legend>{t("Schritt hinzufügen")}</legend>
              <label>
                {t("Ziel")}
                <select
                  value={place?.systemId ?? ""}
                  onChange={(event) => setPlaceId(event.target.value)}
                >
                  {data.places.map((other) => (
                    <option key={other.systemId} value={other.systemId}>
                      {other.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Aufgabe")}
                <select
                  value={chosen}
                  onChange={(event) => setAction(event.target.value as Action)}
                >
                  {possible.map((other) => (
                    <option key={other} value={other}>
                      {actions[other]}
                    </option>
                  ))}
                </select>
              </label>
              {chosen !== "none" ? (
                <label>
                  {t("Ware")}
                  <select value={itemId} onChange={(event) => setItemId(event.target.value)}>
                    <option value="">
                      {chosen === "sell"
                        ? t("alle Handelswaren")
                        : chosen === "mine"
                          ? t("ergiebigstes Vorkommen")
                          : t("Bitte wählen")}
                    </option>
                    {goods.map((item) => (
                      <option key={item.id} value={item.id}>
                        {t(item.name)}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              {trades ? (
                <>
                  <label>
                    {chosen === "buy" ? t("Menge") : t("Menge (leer: alles)")}
                    <input
                      type="number"
                      min={1}
                      max={10_000}
                      value={quantity}
                      onChange={(event) => setQuantity(event.target.value)}
                    />
                  </label>
                  <label>
                    {chosen === "buy"
                      ? t("Höchstpreis je Stück (freiwillig)")
                      : t("Mindestpreis je Stück (freiwillig)")}
                    <input
                      type="number"
                      min={0.01}
                      step={0.01}
                      value={limit}
                      onChange={(event) => setLimit(event.target.value)}
                    />
                  </label>
                </>
              ) : null}
              <button type="button" disabled={!complete} onClick={addStep}>
                {t("Schritt hinzufügen")}
              </button>
            </fieldset>
          ) : null}
          <label className="order-choice">
            <input
              type="checkbox"
              checked={repeating}
              onChange={(event) => setRepeating(event.target.checked)}
            />
            {t("Nach dem letzten Schritt von vorn beginnen")}
          </label>
          {crew ? null : (
            <label className="order-choice">
              <input
                type="checkbox"
                checked={autoCombat}
                onChange={(event) => setAutoCombat(event.target.checked)}
              />
              {t("Bei Angriffen selbst kämpfen, statt auf dich zu warten")}
            </label>
          )}
          <div className="order-actions">
            <button
              type="button"
              disabled={saving || !csrfToken || !entry.capable || !steps?.length}
              onClick={() =>
                void send("PUT", {
                  repeating,
                  autoCombat,
                  steps: (steps ?? []).map((step) => ({
                    ...step.sector,
                    systemId: step.systemId,
                    action: step.action,
                    itemId: step.itemId,
                    quantity: step.quantity,
                    limitMinorUnits: step.limitMinorUnits,
                  })),
                })
              }
            >
              {t("Auftrag starten")}
            </button>
            {order ? (
              <button type="button" onClick={() => setSteps(null)}>
                {t("Abbrechen")}
              </button>
            ) : null}
          </div>
          <p>
            {t("Weitere Ziele erscheinen hier, sobald eines deiner Schiffe dort war.")}{" "}
            <Link to="/galaxy">{t("Zur Sternkarte")}</Link>
          </p>
        </>
      )}
    </section>
  );
}

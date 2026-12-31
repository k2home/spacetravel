import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";

type Kind = "expedition" | "strike";
type Problem = "empty" | "busy" | "scattered" | "damaged" | "distance";
type Goods = Array<{ itemId: string; name: string; quantity: number }>;
type Ship = {
  id: string;
  name: string;
  fleetId: string | null;
  systemName: string;
  free: boolean;
  onOperation: boolean;
};
type Fleet = { id: string; name: string; positionIds: string[] };
type Operation = {
  id: string;
  kind: Kind;
  status: "planned" | "running" | "finished";
  fleetId: string | null;
  fleetName: string;
  destinationName: string;
  danger: "secure" | "guarded" | "dangerous";
  finishesAt: string | null;
  costMinorUnits: string | null;
  participants: string[];
  ownAnswer: boolean | null;
  quote: {
    costMinorUnits: string;
    seconds: number;
    chance: number;
    strength: number;
    requiredStrength: number;
    problem: Problem | null;
  } | null;
  outcome: {
    success: boolean;
    items: Goods;
    sold: Goods;
    creditsMinorUnits: string;
    damagedShips: string[];
  } | null;
};
type Operations = {
  crewName: string;
  mayCompose: boolean;
  mayStart: boolean;
  treasuryMinorUnits: string;
  currency: { name: string; fractionDigits: number };
  maxFleets: number;
  maxFleetShips: number;
  positions: Array<{ id: string; kind: "rank" | "role"; name: string }>;
  ships: Ship[];
  fleets: Fleet[];
  operations: Operation[];
  places: Array<{
    systemId: string;
    name: string;
    sector: { x: number; y: number; z: number };
  }>;
};
type Run = (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;

const refreshMs = 30_000;

export function CrewOperationsPage() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Operations>("/api/crew/operations");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const busy = useRef(false);
  useLiveReload(["crew"], reload, refreshMs);

  const run: Run = async (action, body, success) => {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/crew/operations/" + action, { method: "POST", csrfToken, body });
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
  };
  const isBusy = (fleetId: string) =>
    data?.operations.some((entry) => entry.fleetId === fleetId && entry.status !== "finished");
  const open = data?.operations.filter((entry) => entry.status !== "finished") ?? [];
  const past = data?.operations.filter((entry) => entry.status === "finished") ?? [];

  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("CREW")}</div>
        <h1>{t("Flotten und Einsätze")}</h1>
        <p>
          <Link to="/crew">{t("Zurück zur Crew")}</Link>
          {" · "}
          <Link to="/crew/ships">{t("Schiffe der Crew")}</Link>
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
      {!data && !error ? <p role="status">{t("Einsätze werden geladen …")}</p> : null}
      {data ? (
        <div className="social-layout">
          <div>
            <article className="market-station">
              <h2>{t("Laufende und geplante Einsätze")}</h2>
              {open.length ? (
                <ul>
                  {open.map((operation) => (
                    <OperationEntry
                      key={operation.id}
                      operation={operation}
                      data={data}
                      run={run}
                    />
                  ))}
                </ul>
              ) : (
                <p>{t("Zurzeit ist kein Einsatz geplant.")}</p>
              )}
              {past.length ? (
                <details>
                  <summary>{t("Beendete Einsätze")}</summary>
                  <ul>
                    {past.map((operation) => (
                      <OperationEntry
                        key={operation.id}
                        operation={operation}
                        data={data}
                        run={run}
                      />
                    ))}
                  </ul>
                </details>
              ) : null}
            </article>
          </div>
          <div>
            <article className="market-station">
              <h2>
                {t("Flotten")} ({data.fleets.length} / {data.maxFleets})
              </h2>
              {data.fleets.length ? (
                <ul>
                  {data.fleets.map((fleet) => {
                    const ships = data.ships.filter((ship) => ship.fleetId === fleet.id);
                    const away = ships.some((ship) => ship.onOperation);
                    return (
                      <li key={fleet.id}>
                        <div>
                          <strong>{fleet.name}</strong>
                          {ships.length ? (
                            ships.map((ship) => (
                              <span key={ship.id}>
                                {ship.name} · {ship.systemName}
                                {ship.onOperation
                                  ? ` · ${t("Im Einsatz")}`
                                  : ship.free
                                    ? ""
                                    : ` · ${t("Nicht frei")}`}
                              </span>
                            ))
                          ) : (
                            <span>{t("Noch keine Schiffe")}</span>
                          )}
                          <small>
                            {t("Besatzung")}:{" "}
                            {data.positions
                              .filter((position) => fleet.positionIds.includes(position.id))
                              .map((position) => position.name)
                              .join(", ") || t("Alle verfügbaren Mitglieder")}
                          </small>
                        </div>
                        {data.mayCompose && !away ? (
                          <div className="base-claims">
                            <button
                              type="button"
                              aria-expanded={editing === fleet.id}
                              onClick={() => setEditing(editing === fleet.id ? null : fleet.id)}
                            >
                              {t("Bearbeiten")}
                            </button>
                            {isBusy(fleet.id) ? null : (
                              <button
                                type="button"
                                onClick={() =>
                                  void run("remove-fleet", { id: fleet.id }, t("Flotte aufgelöst."))
                                }
                              >
                                {t("Auflösen")}
                              </button>
                            )}
                          </div>
                        ) : null}
                        {editing === fleet.id && data.mayCompose && !away ? (
                          <FleetForm
                            data={data}
                            fleet={fleet}
                            run={run}
                            onSaved={() => setEditing(null)}
                          />
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p>{t("Die Crew hat noch keine Flotte.")}</p>
              )}
              {data.mayCompose && data.fleets.length < data.maxFleets ? (
                <details>
                  <summary>{t("Neue Flotte")}</summary>
                  <FleetForm key={data.fleets.length} data={data} run={run} />
                </details>
              ) : null}
            </article>
            {data.mayStart ? (
              <PlanForm
                data={data}
                fleets={data.fleets.filter((fleet) => !isBusy(fleet.id))}
                run={run}
              />
            ) : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function OperationEntry({
  operation,
  data,
  run,
}: {
  operation: Operation;
  data: Operations;
  run: Run;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { id, quote, outcome } = operation;
  const money = (value: string) =>
    `${formatMoney(value, data.currency.fractionDigits, language)} ${data.currency.name}`;
  const share = (value: number) =>
    value.toLocaleString(language, { style: "percent", maximumFractionDigits: 0 });
  const number = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 });
  const goods = (items: Goods) => items.map((item) => `${item.quantity} × ${item.name}`).join(", ");
  const kinds = { expedition: t("Expedition"), strike: t("Angriff auf Piraten") };
  const dangers = {
    secure: t("Gesichert"),
    guarded: t("Teilweise gesichert"),
    dangerous: t("Gefährlich"),
  };
  const problems: Record<Problem, string> = {
    empty: t("Die Flotte hat keine Schiffe."),
    busy: t("Mindestens ein Schiff ist unterwegs oder wird gerade gesteuert."),
    scattered: t("Alle Schiffe müssen im selben System liegen."),
    damaged: t("Mindestens ein Schiff muss zuerst repariert werden."),
    distance: t("Das Ziel ist zu weit entfernt."),
  };
  return (
    <li>
      <div>
        <strong>
          {operation.fleetName}: {kinds[operation.kind]}
        </strong>
        <span>
          {t("Ziel")}: {operation.destinationName} ({dangers[operation.danger]})
        </span>
        {operation.status === "running" ? (
          <span>
            {t("Rückkehr")}:{" "}
            {new Date(operation.finishesAt!).toLocaleString(language, {
              dateStyle: "short",
              timeStyle: "short",
            })}
          </span>
        ) : null}
        {quote?.problem ? <span>{problems[quote.problem]}</span> : null}
        {quote && quote.problem !== "empty" && quote.seconds > 0 ? (
          <>
            <span>
              {t("Kosten")}: {money(quote.costMinorUnits)} · {t("Dauer")}:{" "}
              {number(quote.seconds / 3_600)} h
            </span>
            <span>
              {t("Stärke")}: {number(quote.strength)} / {number(quote.requiredStrength)} ·{" "}
              {t("Erfolgsaussicht")}: {share(quote.chance)}
            </span>
          </>
        ) : null}
        {operation.costMinorUnits ? (
          <span>
            {t("Kosten")}: {money(operation.costMinorUnits)}
          </span>
        ) : null}
        {outcome ? (
          <>
            <span>
              {outcome.success ? t("Erfolgreich") : t("Fehlgeschlagen")}
              {outcome.items.length ? ` · ${t("Ins Lager")}: ${goods(outcome.items)}` : ""}
            </span>
            {outcome.sold.length ? (
              <span>
                {t("Wegen vollem Lager verkauft")}: {goods(outcome.sold)}
              </span>
            ) : null}
            {outcome.creditsMinorUnits !== "0" ? (
              <span>
                {t("In die Crew-Kasse")}: {money(outcome.creditsMinorUnits)}
              </span>
            ) : null}
            {outcome.damagedShips.length ? (
              <span>
                {t("Beschädigt")}: {outcome.damagedShips.join(", ")}
              </span>
            ) : null}
          </>
        ) : null}
        <small>
          {t("Teilnehmer")}: {operation.participants.join(", ") || t("Noch niemand")}
        </small>
      </div>
      {operation.status === "planned" ? (
        <div className="base-claims">
          <button
            type="button"
            aria-pressed={operation.ownAnswer === true}
            onClick={() => void run("answer", { id, attending: true }, t("Du nimmst teil."))}
          >
            {t("Teilnehmen")}
          </button>
          <button
            type="button"
            aria-pressed={operation.ownAnswer === false}
            onClick={() => void run("answer", { id, attending: false }, t("Du bleibst zu Hause."))}
          >
            {t("Nicht teilnehmen")}
          </button>
          {data.mayStart && quote ? (
            <button
              type="button"
              disabled={quote.problem !== null}
              onClick={() =>
                void run(
                  "start",
                  { id, maxCostMinorUnits: quote.costMinorUnits },
                  t("Der Einsatz hat begonnen."),
                )
              }
            >
              {t("Starten")}
              {quote.problem ? "" : ` (${money(quote.costMinorUnits)})`}
            </button>
          ) : null}
          {data.mayStart ? (
            <button
              type="button"
              onClick={() => void run("cancel", { id }, t("Einsatz abgesagt."))}
            >
              {t("Absagen")}
            </button>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function FleetForm({
  data,
  fleet,
  run,
  onSaved,
}: {
  data: Operations;
  fleet?: Fleet;
  run: Run;
  onSaved?: () => void;
}) {
  const t = useTranslation();
  // The id stays the same until the server has confirmed the fleet, so a retry creates one only.
  const id = useRef(fleet?.id ?? crypto.randomUUID());
  const [name, setName] = useState(fleet?.name ?? "");
  const [shipIds, setShipIds] = useState(
    data.ships.filter((ship) => fleet && ship.fleetId === fleet.id).map((ship) => ship.id),
  );
  const [positionIds, setPositionIds] = useState(fleet?.positionIds ?? []);
  const toggle = (list: string[], entry: string) =>
    list.includes(entry) ? list.filter((other) => other !== entry) : [...list, entry];

  async function save(event: FormEvent) {
    event.preventDefault();
    const saved = await run(
      "fleet",
      { id: id.current, name, shipIds, positionIds },
      t("Flotte gespeichert."),
    );
    if (saved) onSaved?.();
  }
  return (
    <form className="plan-form" onSubmit={(event) => void save(event)}>
      <label>
        {t("Name der Flotte")}
        <input
          value={name}
          minLength={2}
          maxLength={40}
          required
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      <fieldset>
        <legend>{t("Schiffe")}</legend>
        {data.ships
          .filter((ship) => !ship.onOperation)
          .map((ship) => (
            <label key={ship.id} className="crew-check">
              <input
                type="checkbox"
                checked={shipIds.includes(ship.id)}
                disabled={!shipIds.includes(ship.id) && shipIds.length >= data.maxFleetShips}
                onChange={() => setShipIds(toggle(shipIds, ship.id))}
              />
              {ship.name} ({ship.systemName})
            </label>
          ))}
        {data.ships.some((ship) => !ship.onOperation) ? null : (
          <p>{t("Zurzeit ist kein Schiff der Crew verfügbar.")}</p>
        )}
      </fieldset>
      <fieldset>
        <legend>{t("Ränge und Rollen der Besatzung")}</legend>
        {data.positions.map((position) => (
          <label key={position.id} className="crew-check">
            <input
              type="checkbox"
              checked={positionIds.includes(position.id)}
              onChange={() => setPositionIds(toggle(positionIds, position.id))}
            />
            {position.name}
          </label>
        ))}
        <p>{t("Ohne Auswahl fliegen alle mit, die am letzten Tag aktiv waren.")}</p>
      </fieldset>
      <button type="submit" disabled={name.trim().length < 2}>
        {t("Flotte speichern")}
      </button>
    </form>
  );
}

function PlanForm({ data, fleets, run }: { data: Operations; fleets: Fleet[]; run: Run }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const id = useRef(crypto.randomUUID());
  const [chosenFleet, setChosenFleet] = useState("");
  const [kind, setKind] = useState<Kind>("expedition");
  const [chosenPlace, setChosenPlace] = useState("");
  const fleet = fleets.find((entry) => entry.id === chosenFleet) ?? fleets[0];
  const place = data.places.find((entry) => entry.systemId === chosenPlace) ?? data.places[0];

  async function plan(event: FormEvent) {
    event.preventDefault();
    if (!fleet || !place) return;
    const planned = await run(
      "plan",
      { id: id.current, fleetId: fleet.id, kind, systemId: place.systemId, ...place.sector },
      t("Einsatz geplant. Alle Mitglieder wurden benachrichtigt."),
    );
    if (planned) id.current = crypto.randomUUID();
  }
  return (
    <article className="market-station">
      <h2>{t("Einsatz planen")}</h2>
      <p>
        {t("Crew-Kasse")}:{" "}
        {formatMoney(data.treasuryMinorUnits, data.currency.fractionDigits, language)}{" "}
        {data.currency.name}
      </p>
      {fleet && place ? (
        <form className="plan-form" onSubmit={(event) => void plan(event)}>
          <label>
            {t("Flotte")}
            <select value={fleet.id} onChange={(event) => setChosenFleet(event.target.value)}>
              {fleets.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Art des Einsatzes")}
            <select value={kind} onChange={(event) => setKind(event.target.value as Kind)}>
              <option value="expedition">{t("Expedition")}</option>
              <option value="strike">{t("Angriff auf Piraten")}</option>
            </select>
          </label>
          <label>
            {t("Ziel")}
            <select value={place.systemId} onChange={(event) => setChosenPlace(event.target.value)}>
              {data.places.map((entry) => (
                <option key={entry.systemId} value={entry.systemId}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          <button type="submit">{t("Einsatz planen")}</button>
          <p>
            {t(
              "Planen kostet nichts. Beim Start zahlt die Crew-Kasse alle Kosten, und alle Funde gehören der Crew.",
            )}
          </p>
        </form>
      ) : (
        <p>{t("Dafür braucht die Crew eine Flotte ohne laufenden Einsatz.")}</p>
      )}
    </article>
  );
}

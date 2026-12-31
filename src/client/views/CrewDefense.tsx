import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { useFleetProblems, type FleetProblem } from "./fleetProblems.js";
import { formatMoney } from "./marketModel.js";

type Respond = "never" | "needed" | "always";
type Defense = {
  mayDefend: boolean;
  mayRule: boolean;
  currency: { name: string; fractionDigits: number };
  maxGuards: number;
  rules: { respond: Respond; maxCostMinorUnits: string; guards: number };
  fleets: Array<{ id: string; name: string; defends: boolean }>;
  raids: Array<{
    id: string;
    baseName: string;
    systemName: string;
    strength: number;
    strikesAt: string;
    defense: { total: number };
    options: Array<{
      fleetId: string;
      name: string;
      costMinorUnits: string;
      strength: number;
      problem: FleetProblem | null;
    }>;
  }>;
  history: Array<{ id: string; baseName: string; won: boolean; at: string }>;
};

/** Announced raids on bases of the crew, and the rules that react to them. */
export function CrewDefense({ fleets, onChanged }: { fleets: string; onChanged: () => void }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Defense>("/api/crew/defense");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const problems = useFleetProblems();
  useLiveReload(["crew", "events"], reload, 30_000);

  async function run(action: string, body: Record<string, unknown>, success: string) {
    if (!csrfToken || busy) return;
    setBusy(true);
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/crew/defense/" + action, { method: "POST", csrfToken, body });
      setFeedback(success);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    }
    await reload();
    onChanged();
    setBusy(false);
  }
  if (!data) return error ? <p className="form-error">{error.message}</p> : null;
  const money = (value: string) =>
    `${formatMoney(value, data.currency.fractionDigits, language)} ${data.currency.name}`;
  const when = (value: string) =>
    new Date(value).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  return (
    <article className="market-station">
      <h2>{t("Verteidigung")}</h2>
      {actionError ? (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {feedback ? <p role="status">{feedback}</p> : null}
      {data.raids.length ? (
        <ul>
          {data.raids.map((raid) => (
            <li key={raid.id}>
              <div>
                <strong>
                  {t("Angriff auf")} {raid.baseName}
                </strong>
                <span>
                  {raid.systemName} · {when(raid.strikesAt)}
                </span>
                <span>
                  {t("Piraten")}: {raid.strength} · {t("Verteidigung")}:{" "}
                  {Math.round(raid.defense.total)}
                </span>
              </div>
              {data.mayDefend ? (
                <div className="base-claims">
                  {raid.options.map((option) => (
                    <button
                      key={option.fleetId}
                      type="button"
                      disabled={busy || option.problem !== null}
                      title={option.problem ? problems[option.problem] : undefined}
                      onClick={() =>
                        void run(
                          "send",
                          {
                            raidId: raid.id,
                            fleetId: option.fleetId,
                            maxCostMinorUnits: option.costMinorUnits,
                          },
                          t("Die Flotte ist unterwegs."),
                        )
                      }
                    >
                      {option.name} {t("schicken")}
                      {option.problem
                        ? ""
                        : ` (+${Math.round(option.strength)}, ${money(option.costMinorUnits)})`}
                    </button>
                  ))}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("Zurzeit ist kein Angriff auf eine Basis der Crew gemeldet.")}</p>
      )}
      <p>
        {t("Wachen und Geschütztürme gibt es bei den Basen.")}{" "}
        <Link to="/stations">{t("Stationen und Basen")}</Link>
      </p>
      {data.history.length ? (
        <details>
          <summary>{t("Vergangene Angriffe")}</summary>
          <ul>
            {data.history.map((raid) => (
              <li key={raid.id}>
                <span>
                  {raid.baseName}, {when(raid.at)}
                </span>
                <span>{raid.won ? t("Abgewehrt") : t("Geplündert")}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {data.mayRule ? (
        <details>
          <summary>{t("Verteidigungsregeln")}</summary>
          <RulesForm
            key={JSON.stringify(data.rules) + fleets + data.fleets.map((fleet) => fleet.id).join()}
            data={data}
            disabled={busy}
            onSave={(body) => void run("rules", body, t("Regeln gespeichert."))}
          />
        </details>
      ) : null}
    </article>
  );
}

function RulesForm({
  data,
  disabled,
  onSave,
}: {
  data: Defense;
  disabled: boolean;
  onSave: (body: Record<string, unknown>) => void;
}) {
  const t = useTranslation();
  const scale = 10 ** data.currency.fractionDigits;
  const [respond, setRespond] = useState(data.rules.respond);
  const [guards, setGuards] = useState(data.rules.guards);
  const [maxCost, setMaxCost] = useState(Number(data.rules.maxCostMinorUnits) / scale);
  const [fleetIds, setFleetIds] = useState(
    data.fleets.filter((fleet) => fleet.defends).map((fleet) => fleet.id),
  );
  function save(event: FormEvent) {
    event.preventDefault();
    const maxCostMinorUnits = String(Math.max(0, Math.round(maxCost * scale)));
    onSave({ respond, guards, maxCostMinorUnits, fleetIds });
  }
  return (
    <form className="plan-form" onSubmit={save}>
      <label>
        {t("Flotten bei Angriffen schicken")}
        <select value={respond} onChange={(event) => setRespond(event.target.value as Respond)}>
          <option value="never">{t("Nie automatisch")}</option>
          <option value="needed">{t("Wenn die Verteidigung nicht reicht")}</option>
          <option value="always">{t("Immer alle verfügbaren")}</option>
        </select>
      </label>
      <fieldset>
        <legend>{t("Verteidigungsflotten")}</legend>
        {data.fleets.map((fleet) => (
          <label key={fleet.id} className="crew-check">
            <input
              type="checkbox"
              checked={fleetIds.includes(fleet.id)}
              onChange={() =>
                setFleetIds(
                  fleetIds.includes(fleet.id)
                    ? fleetIds.filter((id) => id !== fleet.id)
                    : [...fleetIds, fleet.id],
                )
              }
            />
            {fleet.name}
          </label>
        ))}
        {data.fleets.length ? null : <p>{t("Die Crew hat noch keine Flotte.")}</p>}
      </fieldset>
      <label>
        {t("Wachen automatisch anheuern, wenn die Verteidigung nicht reicht")}
        <select value={guards} onChange={(event) => setGuards(Number(event.target.value))}>
          {Array.from({ length: data.maxGuards + 1 }, (_, count) => (
            <option key={count} value={count}>
              {count}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Höchstkosten je Maßnahme")} ({data.currency.name})
        <input
          type="number"
          min={0}
          value={maxCost}
          onChange={(event) => setMaxCost(event.target.valueAsNumber || 0)}
        />
      </label>
      <button type="submit" disabled={disabled}>
        {t("Regeln speichern")}
      </button>
      <p>{t("Die Regeln gelten für alle Basen der Crew. Die Kosten zahlt die Crew-Kasse.")}</p>
    </form>
  );
}

import { Fragment, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import {
  useIncidentTitles,
  type CrisisKind,
  type Incident,
  type Incidents,
} from "./incidentsModel.js";
import { formatMoney } from "./marketModel.js";

type Contribution = { shipId: string; quantity?: number; side?: string };

function IncidentCard({
  incident,
  currency,
  disabled,
  onContribute,
}: {
  incident: Incident;
  currency: Incidents["currency"];
  disabled: boolean;
  onContribute: (contribution: Contribution) => void;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const titleOf = useIncidentTitles();
  const [shipId, setShipId] = useState("");
  const [side, setSide] = useState("");
  const [quantity, setQuantity] = useState("");
  const { kind, location, sides, progress, goal } = incident;
  const ship = incident.ships.find((entry) => entry.id === shipId) ?? incident.ships[0];
  const party = sides.find((entry) => entry.id === side) ?? sides[0];
  const amount = quantity === "" ? (ship?.carried ?? 0) : Number(quantity);
  const crises: Record<CrisisKind, string> = {
    strike: t("Bergleute streiken. Erzlieferungen beenden die Krise vorzeitig."),
    energy: t("Es fehlt Energie. Treibstofflieferungen beenden die Krise vorzeitig."),
    water: t("Es fehlt Wasser. Lieferungen beenden die Krise vorzeitig."),
    blockade: t("Eine Blockade hält Händler fern. Baumaterial beendet die Krise vorzeitig."),
    epidemic: t("Eine Epidemie breitet sich aus. Medizintechnik beendet die Krise vorzeitig."),
  };
  const texts = {
    war: t(
      "Zwei Fraktionen kämpfen um dieses Gebiet. Lieferungen verschieben die Front, der Ausgang ist offen.",
    ),
    raid: t(
      "Piraten überfallen Schiffe in diesem Sektor. Jeder gewonnene Kampf hier schwächt sie.",
    ),
    anomaly: t("Ein unbekanntes Phänomen. Schiffe vor Ort können es untersuchen."),
    aid: incident.crisis ? crises[incident.crisis] : "",
  };
  const date = (value: string) =>
    new Date(value).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  const { x, y, z } = location.sector;
  const waiting = incident.nextContributionAt !== null;
  return (
    <article className="market-station faction incident">
      <h3>
        {titleOf(kind)}: {location.name}
      </h3>
      <p>{texts[kind]}</p>
      {kind === "war" ? (
        <label>
          <span>
            {t("Angreifer")}: <strong>{t(sides[0]?.name ?? "")}</strong> · {t("Verteidiger")}:{" "}
            <strong>{t(sides[1]?.name ?? "")}</strong>
          </span>
          <meter min={-goal} max={goal} value={progress} />
          <small>
            {t("Frontverlauf")}: {Math.round(progress)} ({-goal} {t("bis")} {goal})
          </small>
        </label>
      ) : (
        <label>
          <span>
            {t("Gemeinsames Ziel")}: {Math.floor(progress)} / {goal}
            {incident.itemName ? ` ${t(incident.itemName)}` : ""}
          </span>
          <progress max={goal} value={progress} />
        </label>
      )}
      <dl>
        <dt>{t("Fraktion")}</dt>
        <dd>{t(incident.factionName)}</dd>
        <dt>{t("Entfernung")}</dt>
        <dd>
          {incident.distance.toLocaleString(language)} {t("LE")}
        </dd>
        <dt>{t("Ende")}</dt>
        <dd>{incident.endsAt ? date(incident.endsAt) : t("offen")}</dd>
        <dt>{t("Gemeinsamer Bonus")}</dt>
        <dd>
          {formatMoney(incident.bonusMinorUnits, currency.fractionDigits, language)} {currency.name}
        </dd>
        {incident.ownContributions.map((entry) => (
          <Fragment key={entry.side}>
            <dt>{t("Dein Beitrag")}</dt>
            <dd>
              {entry.amount}
              {entry.side
                ? ` (${t(sides.find((party) => party.id === entry.side)?.name ?? "")})`
                : ""}
            </dd>
          </Fragment>
        ))}
      </dl>
      {kind !== "raid" && ship ? (
        <form
          className="incident-form"
          onSubmit={(event) => {
            event.preventDefault();
            onContribute({
              shipId: ship.id,
              ...(kind === "anomaly" ? {} : { quantity: amount }),
              ...(kind === "war" && party ? { side: party.id } : {}),
            });
            setQuantity("");
          }}
        >
          <label>
            {t("Schiff")}
            <select value={ship.id} onChange={(event) => setShipId(event.target.value)}>
              {incident.ships.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          {kind === "war" ? (
            <label>
              {t("Unterstützte Fraktion")}
              <select value={party?.id} onChange={(event) => setSide(event.target.value)}>
                {sides.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {t(entry.name)}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {kind === "anomaly" ? (
            <button type="submit" disabled={disabled || waiting}>
              {t("Untersuchen")}
            </button>
          ) : (
            <>
              <label>
                {t("Menge")}: {t(incident.itemName ?? "")} ({t("an Bord")}: {ship.carried})
                <input
                  type="number"
                  min={1}
                  max={Math.max(1, ship.carried)}
                  value={quantity === "" ? ship.carried : quantity}
                  onChange={(event) => setQuantity(event.target.value)}
                />
              </label>
              <button
                type="submit"
                disabled={
                  disabled || !Number.isInteger(amount) || amount < 1 || amount > ship.carried
                }
              >
                {t("Liefern")}
              </button>
            </>
          )}
          {incident.payMinorUnits ? (
            <small>
              {t("Sofortige Bezahlung je Einheit")}:{" "}
              {formatMoney(incident.payMinorUnits, currency.fractionDigits, language)}{" "}
              {currency.name}
            </small>
          ) : null}
          {incident.nextContributionAt ? (
            <small>
              {t("Erneut möglich ab")} {date(incident.nextContributionAt)}
            </small>
          ) : null}
        </form>
      ) : null}
      <Link
        className="text-link"
        to={`/galaxy?${new URLSearchParams({
          x: String(x),
          y: String(y),
          z: String(z),
          systemId: location.systemId,
        }).toString()}`}
      >
        {t("Auf Sternenkarte anzeigen")}
      </Link>
    </article>
  );
}

/** Events that all players influence together. Taking part needs no registration. */
export function IncidentsPanel() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Incidents>("/api/incidents");
  useLiveReload(["events"], reload, 60_000);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  async function contribute(incidentId: string, contribution: Contribution) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/incidents/contribute", {
        method: "POST",
        csrfToken,
        body: { incidentId, ...contribution, idempotencyKey: crypto.randomUUID() },
      });
      setFeedback(t("Dein Beitrag wurde gezählt."));
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setSaving(false);
    }
  }

  return (
    <section className="market-page incidents" aria-labelledby="incidents-title">
      <header>
        <div className="eyebrow">{t("GEMEINSAME EREIGNISSE")}</div>
        <h1 id="incidents-title">{t("Was in der Galaxie geschieht")}</h1>
        <p>
          {t(
            "Kriege, Überfälle, Krisen und Funde entwickeln sich von selbst. Alle Spieler können sie ohne Anmeldung beeinflussen und teilen sich den Bonus nach ihrem Beitrag.",
          )}
        </p>
      </header>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {feedback ? (
        <p className="form-success" role="status">
          {feedback}
        </p>
      ) : null}
      {!data && !error ? <p role="status">{t("Ereignisse werden geladen …")}</p> : null}
      {data?.incidents.length === 0 ? (
        <p>{t("Zurzeit ist es ruhig in den bekannten Sektoren.")}</p>
      ) : null}
      {data?.incidents.map((incident) => (
        <IncidentCard
          key={incident.id}
          incident={incident}
          currency={data.currency}
          disabled={saving || !csrfToken}
          onContribute={(contribution) => void contribute(incident.id, contribution)}
        />
      ))}
    </section>
  );
}

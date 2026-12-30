import { useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";

type MissionType = "collect" | "transport" | "explore" | "hunt" | "escort";
type Task = {
  type: MissionType;
  origin: { name: string };
  target: { name: string };
  itemName: string | null;
  quantity: number;
  rewardMinorUnits: string;
};
type Offer = Task & { key: string; distance: number; trustedOnly: boolean; event: boolean };
type Mission = Task & {
  id: string;
  status: "active" | "completed" | "cancelled";
  ready: boolean;
};
type Station = {
  id: string;
  name: string;
  factionName: string;
  ships: Array<{ id: string; name: string }>;
  offers: Offer[];
};
type Missions = {
  currency: { name: string; fractionDigits: number };
  maxActive: number;
  offersChangeAt: string;
  stations: Station[];
  network: Array<Offer & { factionName: string }>;
  missions: Mission[];
};
type Run = (action: string, body: Record<string, string>, success: string) => void;

function TaskDetails({ task, currency }: { task: Task; currency: Missions["currency"] }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const titles: Record<MissionType, string> = {
    collect: t("Rohstoffe liefern"),
    transport: t("Fracht transportieren"),
    explore: t("System erkunden"),
    hunt: t("Piraten jagen"),
    escort: t("Frachter begleiten"),
  };
  return (
    <>
      <strong>{titles[task.type]}</strong>
      <span>
        {t("Ziel")}: {task.target.name}
      </span>
      {task.itemName ? (
        <span>
          {t("Ladung")}: {task.quantity} × {t(task.itemName)}
        </span>
      ) : null}
      <span>
        {t("Belohnung")}: {formatMoney(task.rewardMinorUnits, currency.fractionDigits, language)}{" "}
        {currency.name}
      </span>
    </>
  );
}

function OfferNotes({ offer }: { offer: Offer }) {
  const t = useTranslation();
  return (
    <>
      {offer.event ? <small>{t("Wegen eines Ereignisses in diesem Sektor")}</small> : null}
      {offer.type === "hunt" || offer.type === "escort" ? (
        <small>{t("Gefährlich: Auf dem Weg greifen sicher Piraten an.")}</small>
      ) : null}
    </>
  );
}

/** Work from stations without own ships. Only transports need a visit. */
function NetworkOffers({ data, disabled, run }: { data: Missions; disabled: boolean; run: Run }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const full = data.missions.filter((entry) => entry.status === "active").length >= data.maxActive;
  return (
    <article className="market-station">
      <h2>{t("Galaktisches Auftragsnetzwerk")}</h2>
      <p>
        {t(
          "Aufträge anderer Stationen in den Sektoren deiner Schiffe. Du kannst sie aus der Ferne annehmen.",
        )}
      </p>
      {data.network.length ? (
        <details>
          <summary>
            {t("Angebote")} ({data.network.length})
          </summary>
          <ul>
            {data.network.map((offer) => (
              <li key={offer.key}>
                <div>
                  <TaskDetails task={offer} currency={data.currency} />
                  <small>
                    {t("Auftraggeber")}: {offer.origin.name} ({t(offer.factionName)})
                  </small>
                  {offer.distance > 0 ? (
                    <small>
                      {offer.distance.toLocaleString(language)} {t("Lichteinheiten")}
                    </small>
                  ) : null}
                  <OfferNotes offer={offer} />
                </div>
                <button
                  type="button"
                  disabled={disabled || full}
                  onClick={() =>
                    run(
                      "accept",
                      { offerKey: offer.key, shipId: "remote" },
                      t("Mission angenommen."),
                    )
                  }
                >
                  {t("Annehmen")}
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p>{t("Zurzeit gibt es keine weiteren Aufträge.")}</p>
      )}
    </article>
  );
}

function StationOffers({
  station,
  data,
  disabled,
  run,
}: {
  station: Station;
  data: Missions;
  disabled: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const [selected, setSelected] = useState("");
  const ship = station.ships.find((entry) => entry.id === selected) ?? station.ships[0]!;
  const full = data.missions.filter((entry) => entry.status === "active").length >= data.maxActive;
  return (
    <article className="market-station">
      <h2>{station.name}</h2>
      <p>
        {t("Fraktion")}: <Link to="/factions">{t(station.factionName)}</Link>
      </p>
      <h3>{t("Angebote")}</h3>
      {station.ships.length > 1 ? (
        <label>
          {t("Schiff")}
          <select value={ship.id} onChange={(event) => setSelected(event.target.value)}>
            {station.ships.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {station.offers.length ? (
        <ul>
          {station.offers.map((offer) => (
            <li key={offer.key}>
              <div>
                <TaskDetails task={offer} currency={data.currency} />
                {offer.trustedOnly ? <small>{t("Nur bei gutem Ruf")}</small> : null}
                <OfferNotes offer={offer} />
                {offer.distance > 0 ? (
                  <small>
                    {offer.distance.toLocaleString(language)} {t("Lichteinheiten")}
                  </small>
                ) : null}
              </div>
              <button
                type="button"
                disabled={disabled || full}
                onClick={() =>
                  run("accept", { offerKey: offer.key, shipId: ship.id }, t("Mission angenommen."))
                }
              >
                {t("Annehmen")}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("Alle Angebote dieser Station sind vergeben.")}</p>
      )}
      <small>
        {t("Neue Angebote ab")}{" "}
        {new Date(data.offersChangeAt).toLocaleTimeString(language, {
          hour: "2-digit",
          minute: "2-digit",
        })}
      </small>
    </article>
  );
}

export function MissionsPage() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Missions>("/api/missions");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  async function execute(action: string, body: Record<string, string>, success: string) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setFeedback("");
    setActionError("");
    try {
      // Offers and missions carry their own identity, so a repeated request has no second effect.
      await apiRequest("/api/missions/" + action, { method: "POST", csrfToken, body });
      setFeedback(success);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setSaving(false);
    }
  }
  const run: Run = (action, body, success) => void execute(action, body, success);
  const disabled = saving || !csrfToken;

  return (
    <section className="market-page">
      <header>
        <div className="eyebrow">{t("MISSIONEN")}</div>
        <h1>{t("Missionen")}</h1>
        <p>
          {t(
            "Stationen vergeben Aufträge vor Ort und über das Auftragsnetzwerk. Die Angebote wechseln regelmäßig.",
          )}
        </p>
        <p>
          <Link to="/factions">{t("Fraktionen und Ruf")}</Link>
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
      {data ? (
        <>
          <article className="market-station">
            <h2>{t("Deine Missionen")}</h2>
            {data.missions.length ? (
              <ul>
                {data.missions.map((mission) => (
                  <li key={mission.id}>
                    <div>
                      <TaskDetails task={mission} currency={data.currency} />
                      <small>
                        {mission.status === "completed"
                          ? t("Abgeschlossen")
                          : mission.status === "cancelled"
                            ? t("Abgebrochen")
                            : mission.ready
                              ? t("Bereit zum Abschließen.")
                              : mission.type === "explore"
                                ? t("Reise nach der Annahme mit einem Schiff zum Ziel.")
                                : mission.type === "hunt" || mission.type === "escort"
                                  ? t(
                                      "Reise zum Ziel und besiege unterwegs die Piraten. Nach einer Niederlage kannst du es erneut versuchen.",
                                    )
                                  : t("Bring die Ware im Frachtraum eines Schiffs zum Ziel.")}
                      </small>
                    </div>
                    {mission.status === "active" ? (
                      <>
                        <button
                          type="button"
                          disabled={disabled || !mission.ready}
                          onClick={() =>
                            run(
                              "complete",
                              { missionId: mission.id },
                              t("Mission abgeschlossen. Die Belohnung ist gutgeschrieben."),
                            )
                          }
                        >
                          {t("Abschließen")}
                        </button>
                        <button
                          type="button"
                          disabled={disabled}
                          onClick={() =>
                            run("cancel", { missionId: mission.id }, t("Mission abgebrochen."))
                          }
                        >
                          {t("Mission abbrechen")}
                        </button>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p>{t("Du hast noch keine Mission angenommen.")}</p>
            )}
            <small>
              {t(
                "Abbrechen entfernt die Missionsfracht und kostet Ruf. Das Angebot kommt nicht zurück.",
              )}
            </small>
          </article>
          {data.stations.length === 0 ? (
            <p>
              {t("Keines deiner Schiffe liegt gerade an einer Handelsstation.")}{" "}
              <Link to="/galaxy">{t("Reise planen")}</Link>
            </p>
          ) : null}
          {data.stations.map((station) => (
            <StationOffers
              key={station.id}
              station={station}
              data={data}
              disabled={disabled}
              run={run}
            />
          ))}
          <NetworkOffers data={data} disabled={disabled} run={run} />
        </>
      ) : error ? null : (
        <p role="status">{t("Missionen werden geladen …")}</p>
      )}
    </section>
  );
}

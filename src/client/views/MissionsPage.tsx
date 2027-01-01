import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { missionChains } from "../../shared/chains.js";
import type { ApiResponses } from "../../shared/contracts.js";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { FightForecast } from "./FightForecast.js";
import { formatMoney } from "./marketModel.js";
import { TransportContracts } from "./TransportContracts.js";
import { formatDuration } from "./travelModel.js";

type Missions = ApiResponses["/api/missions"];
type Offer = Missions["network"][number] | Missions["stations"][number]["offers"][number];
type Mission = Missions["missions"][number];
type Station = Missions["stations"][number];
type MissionType = Mission["type"];
type Task = Offer | Mission;
type Run = (
  action: string,
  body: Record<string, string>,
  success: string,
  /** Opens the map with this journey once the server has agreed. */
  journey?: string,
) => void;

/** Address of the map with the target and the ship already chosen. */
function journeyTo(target: Task["target"], shipId: string | undefined): string {
  return (
    "/galaxy?" +
    new URLSearchParams({
      x: String(target.sector.x),
      y: String(target.sector.y),
      z: String(target.sector.z),
      systemId: target.systemId,
      ...(shipId ? { ship: shipId } : {}),
    }).toString()
  );
}

/** The chosen ship if it can leave, otherwise the fastest one. */
const traveller = (task: Task, shipId?: string) =>
  task.travel.find((entry) => entry.shipId === shipId) ?? task.travel[0];

function useStoryWords() {
  const { language } = usePreferences();
  return ({ story }: Task) => {
    const chain = story ? missionChains[story.factionId] : undefined;
    const step = story ? chain?.steps[story.step] : undefined;
    if (!story || !chain || !step) return null;
    const word = language === "en" ? 1 : 0;
    return {
      chain: chain.title[word],
      title: step.title[word],
      text: step.text[word],
      outcome: step.outcome[word],
      part: `${story.step + 1} / ${chain.steps.length}`,
    };
  };
}

/** Travel time, reward per hour and the outlook of a fight for one ship. */
function Outlook({
  task,
  shipId,
  currency,
}: {
  task: Task;
  shipId?: string;
  currency: Missions["currency"];
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const ship = traveller(task, shipId);
  if (!ship || task.type === "collect") return null;
  const hourly = Math.round((Number(task.rewardMinorUnits) * 3_600) / Math.max(60, ship.seconds));
  return (
    <>
      {ship.seconds > 0 ? (
        <small>
          {t("Reisezeit")}: {formatDuration(ship.seconds)} ({ship.shipName}),{" "}
          {formatMoney(String(hourly), currency.fractionDigits, language)} {currency.name}{" "}
          {t("je Stunde")}
        </small>
      ) : null}
      {task.fight ? (
        <FightForecast shipId={ship.shipId} shipName={ship.shipName} fight={task.fight} />
      ) : null}
    </>
  );
}

function StoryText({ task, finished = false }: { task: Task; finished?: boolean }) {
  const t = useTranslation();
  const story = useStoryWords()(task);
  if (!story) return null;
  return (
    <>
      <small>
        {t("Geschichte")}: {story.chain}, {t("Teil")} {story.part}
      </small>
      <strong>{story.title}</strong>
      <p className="mission-story">{finished ? story.outcome : story.text}</p>
    </>
  );
}

/** How far the player has come in the story of every faction. */
function Stories({ stories }: { stories: Missions["stories"] }) {
  const t = useTranslation();
  const { language } = usePreferences();
  return (
    <article className="market-station">
      <h2>{t("Geschichten der Fraktionen")}</h2>
      <p>
        {t(
          "Jede Fraktion erzählt ihre Geschichte in vier Missionen. Den nächsten Teil bekommst du an einer Station der Fraktion. Der letzte bringt sicher einen Bauplan und viel Ruf.",
        )}
      </p>
      <ul>
        {stories.map((story) => (
          <li key={story.factionId}>
            <div>
              <strong>{missionChains[story.factionId]?.title[language === "en" ? 1 : 0]}</strong>
              <span>
                <Link to="/factions">{t(story.factionName)}</Link>{" "}
                <span
                  className="story-steps"
                  role="img"
                  aria-label={`${story.done} / ${story.total}`}
                >
                  {"●".repeat(story.done)}
                  {"○".repeat(story.total - story.done)}
                </span>
              </span>
              <small>
                {story.reputationFrom === null
                  ? t("Abgeschlossen")
                  : story.active
                    ? t("Der nächste Teil läuft.")
                    : story.reputation >= story.reputationFrom
                      ? t("Der nächste Teil wartet an den Stationen dieser Fraktion.")
                      : `${t("Nötiger Ruf für den nächsten Teil")}: ${story.reputationFrom} (${t("du hast")} ${story.reputation})`}
              </small>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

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

function AcceptButtons({
  offer,
  shipId,
  disabled,
  run,
}: {
  offer: Offer;
  shipId: string;
  disabled: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const accept = (journey?: string) =>
    run("accept", { offerKey: offer.key, shipId }, t("Mission angenommen."), journey);
  return (
    <div className="mission-actions">
      <button type="button" disabled={disabled} onClick={() => accept()}>
        {t("Annehmen")}
      </button>
      {offer.type !== "collect" && offer.travel.length ? (
        <button
          type="button"
          className="secondary-button"
          disabled={disabled}
          onClick={() => accept(journeyTo(offer.target, traveller(offer, shipId)?.shipId))}
        >
          {t("Annehmen und Reise planen")}
        </button>
      ) : null}
    </div>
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
                  <Outlook task={offer} currency={data.currency} />
                </div>
                <AcceptButtons
                  offer={offer}
                  shipId="remote"
                  disabled={disabled || full}
                  run={run}
                />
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
                <StoryText task={offer} />
                <TaskDetails task={offer} currency={data.currency} />
                {offer.trustedOnly ? <small>{t("Nur bei gutem Ruf")}</small> : null}
                <OfferNotes offer={offer} />
                {offer.distance > 0 ? (
                  <small>
                    {offer.distance.toLocaleString(language)} {t("Lichteinheiten")}
                  </small>
                ) : null}
                <Outlook task={offer} shipId={ship.id} currency={data.currency} />
              </div>
              <AcceptButtons offer={offer} shipId={ship.id} disabled={disabled || full} run={run} />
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
  const navigate = useNavigate();
  const { data, error, reload } = useApiResource<Missions>("/api/missions");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  async function execute(...[action, body, success, journey]: Parameters<Run>) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setFeedback("");
    setActionError("");
    try {
      // Offers and missions carry their own identity, so a repeated request has no second effect.
      await apiRequest("/api/missions/" + action, { method: "POST", csrfToken, body });
      if (journey) return void navigate(journey);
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
  const run: Run = (...input) => void execute(...input);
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
                      <StoryText task={mission} finished={mission.status === "completed"} />
                      <TaskDetails task={mission} currency={data.currency} />
                      {mission.status === "active" && !mission.ready ? (
                        <Outlook task={mission} currency={data.currency} />
                      ) : null}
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
                        {!mission.ready && mission.travel.length ? (
                          <Link
                            className="text-link"
                            to={journeyTo(mission.target, mission.travel[0]?.shipId)}
                          >
                            {t("Reise planen")}
                          </Link>
                        ) : null}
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
          <Stories stories={data.stories} />
          <NetworkOffers data={data} disabled={disabled} run={run} />
        </>
      ) : error ? null : (
        <p role="status">{t("Missionen werden geladen …")}</p>
      )}
      <TransportContracts />
    </section>
  );
}

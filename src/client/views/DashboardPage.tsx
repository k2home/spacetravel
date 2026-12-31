import { useState } from "react";
import { Link } from "react-router-dom";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useServerClock } from "../api/useServerClock.js";
import { NotificationFeed } from "../components/NotificationFeed.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { GuidePanel, useGuideTexts } from "./GuidePanel.js";
import {
  goalOf,
  mapLink,
  nextStep,
  shipLink,
  type Overview,
  type OverviewShip,
} from "./overviewModel.js";
import { useResearchLabels, type PersonalTechnologyId } from "./researchModel.js";
import { formatDuration } from "./travelModel.js";

type Activity = Overview["activities"][number];
const guideKey = "spacetravel.tutorial.dismissed.v1";

function readHidden(): boolean {
  try {
    return window.localStorage.getItem(guideKey) === "true";
  } catch {
    return false;
  }
}

const share = (from: string, to: string, now: number) => {
  const start = Date.parse(from);
  const end = Date.parse(to);
  return end <= start ? 1 : Math.min(1, Math.max(0, (now - start) / (end - start)));
};
const secondsLeft = (at: string, now: number) => Math.max(0, (Date.parse(at) - now) / 1_000);

function NextStepCard({ overview }: { overview: Overview }) {
  const t = useTranslation();
  const guide = useGuideTexts();
  const step = nextStep(overview);
  const texts: Record<Exclude<typeof step.kind, "guide">, { title: string; hint: string }> = {
    attack: {
      title: t("Ein Schiff wird angegriffen"),
      hint: t("Es wartet auf deine Entscheidung. Die Reise ruht so lange."),
    },
    decision: {
      title: t("Unterwegs ist eine Entscheidung nötig"),
      hint: t("Das Schiff wartet auf deine Entscheidung. Die Reise ruht so lange."),
    },
    halted: {
      title: t("Ein Schiff ist unterwegs stehen geblieben"),
      hint: t("Gib ihm auf der Sternenkarte einen neuen Befehl."),
    },
    repair: {
      title: t("Repariere dein Schiff"),
      hint: t("Mit beschädigter Hülle geht der nächste Kampf leicht verloren."),
    },
    refuel: {
      title: t("Tanke dein Schiff auf"),
      hint: t("Der Treibstoff wird knapp. Stationen füllen ihn für wenig Geld auf."),
    },
    missions: {
      title: t("Nimm eine Mission an"),
      hint: t("Missionen bringen Credits und Ruf bei den Fraktionen."),
    },
    idle: {
      title: t("Gib deinem freien Schiff eine Aufgabe"),
      hint: t("Abbau läuft auch weiter, wenn du das Spiel schließt."),
    },
    research: {
      title: t("Starte eine Forschung"),
      hint: t("Forschung läuft nebenbei und verbessert dich dauerhaft."),
    },
    waiting: {
      title: t("Alles ist in Arbeit"),
      hint: t("Im Logbuch kannst du in der Zwischenzeit Erkundungsdaten ansehen und verkaufen."),
    },
  };
  const text = step.kind === "guide" ? guide[step.step] : texts[step.kind];
  const ship = "ship" in step ? step.ship : null;
  const urgent = step.kind === "attack" || step.kind === "decision" || step.kind === "halted";
  return (
    <section className={urgent ? "next-step urgent" : "next-step"} aria-labelledby="next-step">
      <div>
        <div className="eyebrow">{t("NÄCHSTER SCHRITT")}</div>
        <h2 id="next-step">
          {text.title}
          {ship ? `: ${ship.name}` : ""}
        </h2>
        <p>{text.hint}</p>
      </div>
      <Link className="primary-link" to={step.to}>
        {t("Los geht’s")} <span aria-hidden="true">→</span>
      </Link>
    </section>
  );
}

function Meter({ label, value, max }: { label: string; value: number; max: number }) {
  const low = value < max * 0.25;
  return (
    <label className={low ? "ship-meter low" : "ship-meter"}>
      <span>
        {label} {Math.round(value)} / {max}
      </span>
      <progress max={max} value={value} />
    </label>
  );
}

function ActivityText({ activity, now }: { activity: Activity; now: number }) {
  const t = useTranslation();
  const research = useResearchLabels();
  const what =
    activity.kind === "mining"
      ? `${t("Abbau")}: ${t(activity.subject)}, ${activity.quantity} ${t("gefördert")}`
      : activity.kind === "crafting"
        ? `${t("Herstellung")}: ${activity.quantity} × ${t(activity.subject)}`
        : `${t("Forschung")}: ${research[activity.subject as PersonalTechnologyId]?.name ?? activity.subject}, ${t("Stufe")} ${activity.quantity}`;
  return (
    <div className="activity">
      <span>{what}</span>
      {activity.endsAt ? (
        <>
          <span className="time-left">
            {t("noch")} {formatDuration(secondsLeft(activity.endsAt, now))}
          </span>
          <progress max={1} value={share(activity.startedAt, activity.endsAt, now)} />
        </>
      ) : null}
    </div>
  );
}

function ShipCard({
  ship,
  activities,
  now,
}: {
  ship: OverviewShip;
  activities: Activity[];
  now: number;
}) {
  const t = useTranslation();
  const { trip } = ship;
  const goal = trip ? goalOf(trip) : null;
  const arrivesAt = trip ? (trip.finalArrivesAt ?? trip.arrivesAt) : null;
  const waits = trip && (trip.status === "paused" || trip.halted || trip.decision);
  return (
    <article className="overview-ship">
      <header>
        <h3>
          <Link to={shipLink(ship.shipId)}>{ship.name}</Link>
        </h3>
        <Link className="text-link" to={mapLink(goal ?? ship.location)}>
          {goal ? `${t("Unterwegs nach")} ${goal.name}` : ship.location.name}
        </Link>
      </header>
      {trip ? (
        waits ? (
          <p className="ship-waits">{t("Wartet auf deine Entscheidung")}</p>
        ) : (
          <div className="activity">
            <span>{t("Ankunft")}</span>
            <span className="time-left">
              {t("noch")} {formatDuration(secondsLeft(arrivesAt!, now))}
            </span>
            <progress max={1} value={share(trip.startedAt, arrivesAt!, now)} />
          </div>
        )
      ) : null}
      {activities.map((activity) => (
        <ActivityText key={activity.kind} activity={activity} now={now} />
      ))}
      {!trip && activities.length === 0 ? <p className="ship-idle">{t("Frei")}</p> : null}
      <div className="ship-meters">
        <Meter label={t("Hülle")} value={ship.hull} max={ship.maxHull} />
        <Meter label={t("Treibstoff")} value={ship.fuel} max={ship.maxFuel} />
      </div>
    </article>
  );
}

export function DashboardPage() {
  const t = useTranslation();
  const { data, error, reload } = useApiResource<Overview>("/api/overview");
  useLiveReload(["events", "social"], reload, 30_000);
  const now = useServerClock(data?.serverTime);
  const [hidden, setHidden] = useState(readHidden);

  function hideGuide(value: boolean) {
    try {
      window.localStorage.setItem(guideKey, String(value));
    } catch {
      /* The choice then only holds for this visit. */
    }
    setHidden(value);
  }

  if (!data) {
    return (
      <div className="page-stack">
        <h1>{t("Kommandozentrale")}</h1>
        {error ? (
          <p className="form-error" role="alert">
            {error.message}
          </p>
        ) : (
          <p role="status">{t("Übersicht wird geladen …")}</p>
        )}
      </div>
    );
  }

  const research = data.activities.filter((entry) => entry.shipId === null);
  const finished = data.guide.every((entry) => entry.claimed);
  const facts = [
    { to: "/missions", label: t("Aktive Missionen"), value: data.activeMissions },
    { to: "/social", label: t("Ungelesene Nachrichten"), value: data.unreadMessages },
  ];
  return (
    <div className="page-stack overview-page">
      <header className="overview-heading">
        <h1>{t("Kommandozentrale")}</h1>
        <ul className="overview-facts">
          {facts.map((fact) => (
            <li key={fact.to}>
              <Link to={fact.to}>
                <strong>{fact.value}</strong> <span>{fact.label}</span>
              </Link>
            </li>
          ))}
        </ul>
      </header>

      <NextStepCard overview={data} />

      {finished ? null : hidden ? (
        <button type="button" className="text-link guide-show" onClick={() => hideGuide(false)}>
          {t("Einführung wieder anzeigen")}
        </button>
      ) : (
        <section className="section-block" aria-labelledby="guide-heading">
          <div className="section-heading">
            <h2 id="guide-heading">{t("Erste Schritte")}</h2>
            <button type="button" className="text-link" onClick={() => hideGuide(true)}>
              {t("Ausblenden")}
            </button>
          </div>
          <GuidePanel overview={data} onChanged={reload} />
        </section>
      )}

      <div className="overview-columns">
        <section className="section-block" aria-labelledby="ships-heading">
          <div className="section-heading">
            <h2 id="ships-heading">{t("Deine Schiffe")}</h2>
            <Link className="text-link" to="/ships">
              {t("Alle Schiffe verwalten")}
            </Link>
          </div>
          <div className="overview-ships">
            {data.ships.map((ship) => (
              <ShipCard
                key={ship.shipId}
                ship={ship}
                now={now}
                activities={data.activities.filter((entry) => entry.shipId === ship.shipId)}
              />
            ))}
          </div>
          <article className="overview-ship">
            <header>
              <h3>
                <Link to="/research">{t("Forschung")}</Link>
              </h3>
            </header>
            {research.length === 0 ? (
              <p className="ship-idle">{t("Zurzeit läuft keine Forschung.")}</p>
            ) : (
              research.map((activity) => (
                <ActivityText key={activity.subject} activity={activity} now={now} />
              ))
            )}
          </article>
        </section>
        <NotificationFeed limit={5} compact title={t("Während du weg warst")} />
      </div>
    </div>
  );
}

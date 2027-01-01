import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest, isRetryableApiError } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { audioEngine } from "../audio/engine.js";
import { useAuth } from "../auth/AuthProvider.js";
import { orderProblem } from "../views/orderModel.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { useAchievementWords, type Deed } from "../views/achievementWords.js";
import type { ModuleKind } from "../views/basesModel.js";
import { useResearchLabels, type PersonalTechnologyId } from "../views/researchModel.js";
import { useDevelopmentLabels } from "../views/developmentModel.js";
import { useIncidentTitles, type IncidentKind } from "../views/incidentsModel.js";
import { formatMoney } from "../views/marketModel.js";

type SocialNotification = {
  id: number;
  occurredAt: string;
  read: boolean;
  type:
    | "friend.requested"
    | "friend.accepted"
    | "message.received"
    | "trade.proposed"
    | "trade.accepted"
    | "trade.declined";
  playerId: string;
  playerName: string;
};
type ProgressNotification = { id: number; occurredAt: string; read: boolean } & (
  | { type: "research.finished"; technology: PersonalTechnologyId; level: number }
  | { type: "blueprint.found"; itemName: string }
  | { type: "feedback.answered" }
  | { type: "achievement.reached"; achievement: Deed; tier: number }
);
type CrewNotification = {
  id: number;
  occurredAt: string;
  read: boolean;
  type: "crew.invited" | "crew.joined" | "crew.excluded" | "crew.leader" | "crew.dissolved";
  crewName: string;
};
type PlanningNotification = {
  id: number;
  occurredAt: string;
  read: boolean;
  type:
    | "crew.task.offered"
    | "crew.task.due"
    | "crew.event"
    | "crew.poll"
    | "crew.deputy"
    | "crew.ship"
    | "crew.research"
    | "crew.project"
    | "crew.project.task"
    | "crew.staff.resting"
    | "crew.finance"
    | "crew.route"
    | "crew.operation.planned"
    | "crew.operation.started"
    | "crew.operation.finished"
    | "crew.expense";
  crewName: string;
  subject: string;
};
type MarketNotification = {
  id: number;
  occurredAt: string;
  read: boolean;
  type:
    | "market.sold"
    | "market.delivered"
    | "contract.accepted"
    | "contract.delivered"
    | "contract.returned"
    | "contract.lost";
  stationName: string;
  itemName: string;
  quantity: number;
};
type Notification =
  | MarketNotification
  | SocialNotification
  | ProgressNotification
  | CrewNotification
  | PlanningNotification
  | WorldNotification;
type WorldNotification = {
  id: number;
  systemId: string;
  systemName: string;
  sector: { x: number; y: number; z: number };
  occurredAt: string;
  read: boolean;
} & (
  | {
      type: "system.discovered";
      regionName: string;
      discovererName: string | null;
      firstDiscoverer: boolean;
    }
  | { type: "trip.completed"; shipName: string }
  | { type: "encounter.started"; shipName: string }
  | { type: "ship.lost"; shipName: string }
  | { type: "cargo.secured" }
  | { type: "order.finished"; shipName: string; reason: string }
  | { type: "order.paused"; shipName: string; reason: string }
  | { type: "trip.halted"; shipName: string }
  | { type: "place.taken"; shipName: string }
  | { type: "trip.decision"; shipName: string }
  | { type: "fleet.halted"; shipName: string; fleetName: string }
  | { type: "fleet.deviation"; shipName: string; fleetName: string }
  | {
      type: "mining.finished";
      shipName: string;
      resourceName: string;
      minedUnits: number;
      reason: "cargo_full" | "depleted" | "module_missing";
    }
  | { type: "incident.finished"; kind: IncidentKind; won: boolean; bonusMinorUnits: string }
  | { type: "claim.completed"; orbit: number; moon?: number }
  | { type: "base.alarm"; baseName: string }
  | { type: "base.raid.announced"; baseName: string }
  | { type: "base.raid.won"; baseName: string }
  | { type: "base.raid.lost"; baseName: string }
  | { type: "claim.failed"; orbit: number; moon?: number }
  | { type: "construction.finished"; baseName: string; module: ModuleKind }
  | { type: "production.finished"; baseName: string; itemName: string; quantity: number }
  | {
      type: "crafting.finished";
      shipName: string;
      itemName: string;
      quantity: number;
      refined: number;
    }
);

/** Arrivals and finished mining happen on the server without any action on this page. */
const refreshMs = 30_000;

type NotificationFeedData = {
  notifications: Notification[];
  unreadCount: number;
  latestEventId: number;
};

function NotificationText({ notification }: { notification: Notification }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const incidentTitle = useIncidentTitles();
  const development = useDevelopmentLabels();
  const research = useResearchLabels();
  const achievements = useAchievementWords();
  if (notification.type === "research.finished") {
    return (
      <>
        <strong>{t("Forschung abgeschlossen")}</strong>
        <p>
          {research[notification.technology].name} · {t("Stufe")} {notification.level}
        </p>
      </>
    );
  }
  if (notification.type === "achievement.reached") {
    return (
      <>
        <strong>
          {t("Erfolg erreicht")}: {achievements[notification.achievement].name}
        </strong>
        <p>
          {[t("Bronze"), t("Silber"), t("Gold")][notification.tier - 1]} ·{" "}
          <Link className="text-link" to="/players?view=achievements">
            {t("Meine Erfolge")}
          </Link>
        </p>
      </>
    );
  }
  if (notification.type === "feedback.answered") {
    return (
      <>
        <strong>{t("Antwort auf deine Rückmeldung")}</strong>
        <p>{t("Du findest sie unter dem Knopf „Rückmeldung“ oben rechts.")}</p>
      </>
    );
  }
  if (notification.type === "blueprint.found") {
    return (
      <>
        <strong>{t("Bauplan als Belohnung erhalten")}</strong>
        <p>{t(notification.itemName)}</p>
      </>
    );
  }
  if ("stationName" in notification) {
    const titles = {
      "market.sold": t("Angebot verkauft"),
      "market.delivered": t("Lieferung zu deinem Kaufgesuch"),
      "contract.accepted": t("Dein Transport ist unterwegs"),
      "contract.delivered": t("Dein Transport ist angekommen"),
      "contract.returned": t("Dein Transport wurde zurückgegeben"),
      "contract.lost": t("Ein Transport ist verloren"),
    };
    return (
      <>
        <strong>{titles[notification.type]}</strong>
        <p>
          {notification.quantity} × {t(notification.itemName)} · {notification.stationName}
        </p>
      </>
    );
  }
  if ("subject" in notification) {
    const titles = {
      "crew.task.offered": t("Aufgabe wartet auf deine Zustimmung"),
      "crew.task.due": t("Erinnerung an eine Aufgabe"),
      "crew.event": t("Crew-Termin beginnt bald"),
      "crew.poll": t("Neue Abstimmung"),
      "crew.deputy": t("Vorübergehende Stellvertretung übernommen"),
      "crew.ship": t("Crew-Schiff zurückgeholt"),
      "crew.research": t("Forschung der Crew abgeschlossen"),
      "crew.project": t("Projekt der Crew abgeschlossen"),
      "crew.project.task": t("Aufgabe in einem Crew-Projekt für dich"),
      "crew.staff.resting": t("Crew-Personal ruht, weil Geld fehlt"),
      "crew.finance": t("Crew-Kasse reicht keinen Tag mehr"),
      "crew.expense": t("Hohe Ausgabe der Crew"),
      "crew.operation.planned": t("Einsatz geplant, du kannst teilnehmen"),
      "crew.operation.started": t("Einsatz mit deiner Beteiligung gestartet"),
      "crew.operation.finished": t("Einsatz beendet, die Flotte ist zurück"),
      "crew.route": t("Route eines Crew-Schiffs beendet oder angehalten"),
    };
    return (
      <>
        <strong>{titles[notification.type]}</strong>
        <p>
          {notification.subject ? `${development.subject(notification.subject)} · ` : ""}
          {notification.crewName}
        </p>
      </>
    );
  }
  if ("crewName" in notification) {
    const titles = {
      "crew.invited": t("Einladung in eine Crew"),
      "crew.joined": t("In die Crew aufgenommen"),
      "crew.excluded": t("Aus der Crew ausgeschlossen"),
      "crew.leader": t("Du leitest jetzt die Crew"),
      "crew.dissolved": t("Crew aufgelöst"),
    };
    return (
      <strong>
        {titles[notification.type]}: {notification.crewName}
      </strong>
    );
  }
  if (!("sector" in notification)) {
    const titles = {
      "friend.requested": t("Freundschaftsanfrage"),
      "friend.accepted": t("Freundschaft bestätigt"),
      "message.received": t("Neue private Nachricht"),
      "trade.proposed": t("Neuer Tauschvorschlag"),
      "trade.accepted": t("Tausch abgeschlossen"),
      "trade.declined": t("Tauschvorschlag abgelehnt"),
    };
    return (
      <strong>
        {titles[notification.type]}: {notification.playerName}
      </strong>
    );
  }
  const { x, y, z } = notification.sector;
  const place = `${t("Sektor ")}${x} / ${y} / ${z}`;
  if (notification.type === "trip.completed") {
    return (
      <>
        <strong>
          {t("Schiff angekommen")}: {notification.shipName}
        </strong>
        <p>
          {t("System")}: {notification.systemName} · {place}
        </p>
      </>
    );
  }
  if (notification.type === "trip.halted") {
    return (
      <>
        <strong>
          {t("Reise unterbrochen")}: {notification.shipName}
        </strong>
        <p>
          {t("Der Treibstoff reicht nicht bis zum nächsten Ziel.")} {t("Standort")}:{" "}
          {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "place.taken") {
    return (
      <>
        <strong>
          {t("Landestelle belegt")}: {notification.shipName}
        </strong>
        <p>
          {t("Dort steht jetzt eine fremde Basis. Das Schiff wartet im Orbit auf dich.")}{" "}
          {t("Standort")}: {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "trip.decision") {
    return (
      <>
        <strong>
          {t("Entscheidung nötig")}: {notification.shipName}
        </strong>
        <p>
          {t("Das Schiff wartet auf deine Entscheidung. Die Reise ruht so lange.")} {t("Ziel")}:{" "}
          {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "fleet.halted") {
    return (
      <>
        <strong>
          {t("Flotte hält an")}: {notification.fleetName}
        </strong>
        <p>
          {t("Ausgefallenes Schiff")}: {notification.shipName}
        </p>
      </>
    );
  }
  if (notification.type === "fleet.deviation") {
    return (
      <>
        <strong>
          {t("Schiff verlässt die Flotte")}: {notification.shipName}
        </strong>
        <p>
          {t("Flotte")}: {notification.fleetName}
        </p>
      </>
    );
  }
  if (notification.type === "order.finished" || notification.type === "order.paused") {
    return (
      <>
        <strong>
          {notification.type === "order.finished"
            ? t("Auftrag abgeschlossen")
            : t("Auftrag angehalten")}
          : {notification.shipName}
        </strong>
        <p>
          {notification.type === "order.paused" ? `${orderProblem(notification.reason, t)} ` : ""}
          {t("Standort")}: {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "ship.lost") {
    return (
      <>
        <strong>
          {t("Schiff zerstört")}: {notification.shipName}
        </strong>
        <p>
          {t("Es lässt sich für begrenzte Zeit wiederherstellen.")} {t("Letzter Standort")}:{" "}
          {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "cargo.secured") {
    return (
      <>
        <strong>{t("Verlorene Fracht wurde gesichert")}</strong>
        <p>
          {t("Du kannst sie für begrenzte Zeit zurückkaufen.")} {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "encounter.started") {
    return (
      <>
        <strong>
          {t("Angriff")}: {notification.shipName}
        </strong>
        <p>
          {t("Das Schiff wartet auf deine Entscheidung. Die Reise ruht so lange.")} {t("Ziel")}:{" "}
          {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "incident.finished") {
    return (
      <>
        <strong>
          {incidentTitle(notification.kind)}: {notification.systemName}
        </strong>
        <p>
          {notification.won
            ? `${t("Dein Beitrag hatte Erfolg. Dein Anteil am Bonus in Credits:")} ${formatMoney(notification.bonusMinorUnits, 2, language)}`
            : t("Das Ereignis ist vorbei, das unterstützte Ziel wurde nicht erreicht.")}
        </p>
      </>
    );
  }
  if (notification.type === "claim.completed" || notification.type === "claim.failed") {
    const done = notification.type === "claim.completed";
    return (
      <>
        <strong>
          {done ? t("Planet beansprucht") : t("Beanspruchung gescheitert")}:{" "}
          {notification.systemName}, {t("Orbit ")}
          {notification.orbit}
          {notification.moon ? `, ${t("Mond")} ${notification.moon}` : ""}
        </strong>
        <p>
          {done
            ? t("Der Planet gehört jetzt dir und bietet Platz für Basen.")
            : t("Dein Schiff ist nicht im System geblieben. Die Gebühr wurde erstattet.")}
        </p>
      </>
    );
  }
  if (notification.type === "production.finished") {
    return (
      <>
        <strong>
          {t("Herstellung beendet")}: {notification.quantity} × {t(notification.itemName)}
        </strong>
        <p>
          {notification.baseName} · {notification.systemName}
        </p>
      </>
    );
  }
  if (
    notification.type === "base.alarm" ||
    notification.type === "base.raid.announced" ||
    notification.type === "base.raid.won" ||
    notification.type === "base.raid.lost"
  ) {
    const titles = {
      "base.alarm": t("Alarm: Deine Crew braucht Schiffe an einer Basis"),
      "base.raid.announced": t("Piraten nähern sich deiner Basis"),
      "base.raid.won": t("Angriff auf eine Basis abgewehrt"),
      "base.raid.lost": t("Basis geplündert"),
    };
    return (
      <>
        <strong>{titles[notification.type]}</strong>
        <p>
          {notification.baseName} · {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "construction.finished") {
    const modules = {
      core: t("Basis"),
      storage: t("Lagermodul"),
      extractor: t("Förderanlage"),
      factory: t("Fabrik"),
      lab: t("Labor"),
      defense: t("Geschützturm"),
      trade: t("Handelsmodul"),
    };
    return (
      <>
        <strong>
          {t("Bau beendet")}: {notification.baseName}
        </strong>
        <p>
          {modules[notification.module]} · {notification.systemName}
        </p>
      </>
    );
  }
  if (notification.type === "crafting.finished") {
    return (
      <>
        <strong>
          {t("Herstellung beendet")}: {notification.shipName}
        </strong>
        <p>
          {notification.quantity} × {t(notification.itemName)} · {notification.systemName}
          {notification.refined
            ? ` · ${t("davon in besserer Qualität")}: ${notification.refined}`
            : ""}
        </p>
      </>
    );
  }
  if (notification.type === "mining.finished") {
    const reasons = {
      cargo_full: t("Der Frachtraum ist voll."),
      depleted: t("Das Vorkommen ist erschöpft und regeneriert sich mit der Zeit."),
      module_missing: t("Das nötige Abbaumodul ist nicht mehr eingebaut."),
    };
    return (
      <>
        <strong>
          {t("Abbau beendet")}: {notification.shipName}
        </strong>
        <p>
          {notification.minedUnits} × {t(notification.resourceName)} · {notification.systemName}.{" "}
          {reasons[notification.reason]}
        </p>
      </>
    );
  }
  return (
    <>
      <strong>
        {t("System entdeckt")}: {notification.systemName}
      </strong>
      <p>
        {place}
        {" · "}
        {t("Region")}: {notification.regionName}
        {" · "}
        {t("Entdecker")}: {notification.discovererName ?? t("Unbekannt")}
      </p>
    </>
  );
}

export function NotificationFeed({
  limit = 30,
  compact = false,
  title,
}: {
  limit?: number;
  compact?: boolean;
  title?: string;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const [all, setAll] = useState(false);
  const { data, loading, error, reload } = useApiResource<NotificationFeedData>(
    `/api/notifications?limit=${limit}${all ? "&scope=all" : ""}`,
  );
  const latest = data && data.unreadCount > 0 ? data.latestEventId : 0;
  // Showing the full list is what marks events as read. They stay highlighted until it reloads.
  useEffect(() => {
    if (compact || !csrfToken || latest < 1) return;
    apiRequest("/api/notifications/read", {
      method: "POST",
      body: { throughEventId: latest },
      csrfToken,
    }).then(
      () => window.dispatchEvent(new Event("spacetravel:notifications-updated")),
      // The next visit tries again.
      () => undefined,
    );
  }, [compact, csrfToken, latest]);
  const feed = data?.notifications ?? [];
  const dateLocale = language === "de" ? "de-DE" : "en-US";

  return (
    <section
      className={compact ? "notification-panel notification-panel-compact" : "notification-panel"}
      aria-label={compact ? (title ?? t("Benachrichtigungen")) : undefined}
      aria-labelledby={compact ? undefined : "notification-feed-title"}
    >
      <header className="notification-panel-heading">
        <div>
          {!compact && <div className="eyebrow">{t("GALAKTISCHE EREIGNISSE")}</div>}
          {compact ? (
            <h2>{title ?? t("Benachrichtigungen")}</h2>
          ) : (
            <h1 id="notification-feed-title">{t("Benachrichtigungen")}</h1>
          )}
          <p>
            {data?.unreadCount
              ? t("Ungelesene Ereignisse: ") + data.unreadCount
              : t("Du bist auf dem neuesten Stand.")}
          </p>
        </div>
        <div className="notification-actions">
          {compact ? null : (
            <button
              type="button"
              className="secondary-button"
              aria-pressed={all}
              onClick={() => setAll(!all)}
            >
              {t("Auch weniger wichtige Ereignisse")}
            </button>
          )}
          <button
            type="button"
            className="secondary-button"
            onClick={() => void reload()}
            disabled={loading}
          >
            {t("Aktualisieren")}
          </button>
        </div>
      </header>
      {!compact ? (
        <p className="notification-scope">
          {t(
            "Wichtige Ereignisse werden gesammelt, während du weg bist. Fertige Waren, Entdeckungen anderer und Routine deiner Crew melden sich nicht, lassen sich hier aber einblenden.",
          )}
        </p>
      ) : null}

      {loading && feed.length === 0 ? (
        <p className="notification-state" role="status">
          {t("Benachrichtigungen werden geladen …")}
        </p>
      ) : null}
      {error ? (
        <div className="notification-state notification-error" role="alert">
          <p>{error.message}</p>
          {isRetryableApiError(error) ? (
            <button type="button" className="secondary-button" onClick={() => void reload()}>
              {t("Erneut versuchen")}
            </button>
          ) : null}
        </div>
      ) : null}
      {!loading && !error && feed.length === 0 ? (
        <p className="notification-state">{t("Noch keine Ereignisse vorhanden.")}</p>
      ) : null}

      <div className="notification-list">
        {feed.map((notification) => (
          <article
            className={
              notification.read ? "notification-item" : "notification-item notification-unread"
            }
            key={notification.id}
          >
            <span className="notification-unread-dot" aria-hidden="true" />
            <div className="notification-item-content">
              <div className="notification-item-meta">
                <time dateTime={notification.occurredAt}>
                  {new Intl.DateTimeFormat(dateLocale, {
                    dateStyle: "medium",
                    timeStyle: "short",
                  }).format(new Date(notification.occurredAt))}
                </time>
                {notification.type === "system.discovered" && notification.firstDiscoverer ? (
                  <span className="event-first">{t("Erstentdeckung")}</span>
                ) : null}
                {!notification.read ? <span className="notification-new">{t("Neu")}</span> : null}
              </div>
              <NotificationText notification={notification} />
              {"sector" in notification ? (
                <Link
                  className="text-link"
                  to={`/galaxy?${new URLSearchParams({
                    x: String(notification.sector.x),
                    y: String(notification.sector.y),
                    z: String(notification.sector.z),
                    systemId: notification.systemId,
                  }).toString()}`}
                >
                  {t("Auf Sternenkarte anzeigen")}
                </Link>
              ) : "crewName" in notification ? (
                <Link className="text-link" to="/crew">
                  {t("Zur Crew")}
                </Link>
              ) : !("playerId" in notification) ? null : (
                <Link
                  className="text-link"
                  to={
                    "/social" +
                    (notification.type === "message.received"
                      ? "?with=" + notification.playerId
                      : "")
                  }
                >
                  {t("Chat und Freunde")}
                </Link>
              )}
            </div>
          </article>
        ))}
      </div>
      {compact ? (
        <Link className="text-link notification-all-link" to="/events">
          {t("Alle Ereignisse anzeigen")} ↗
        </Link>
      ) : null}
    </section>
  );
}

export function NotificationLink() {
  const t = useTranslation();
  const { data, reload } = useApiResource<NotificationFeedData>("/api/notifications?limit=1");
  useEffect(() => {
    const refresh = () => void reload();
    window.addEventListener("spacetravel:notifications-updated", refresh);
    return () => {
      window.removeEventListener("spacetravel:notifications-updated", refresh);
    };
  }, [reload]);
  useLiveReload(["events"], reload, refreshMs);
  const heard = useRef<number | null>(null);
  const latest = data?.latestEventId;
  const unread = (data?.unreadCount ?? 0) > 0;
  useEffect(() => {
    if (latest === undefined) return;
    if (unread && heard.current !== null && latest > heard.current) {
      audioEngine.play("notification");
    }
    heard.current = latest;
  }, [latest, unread]);
  return (
    <Link
      className="account-link notification-nav-link"
      to="/events"
      aria-label={t("Benachrichtigungen")}
    >
      {t("Benachrichtigungen")}
      {data && data.unreadCount > 0 ? (
        <span className="notification-count">
          {data.unreadCount > 99 ? "99+" : data.unreadCount}
        </span>
      ) : null}
    </Link>
  );
}

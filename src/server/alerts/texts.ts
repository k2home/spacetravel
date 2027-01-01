import type { AlertKind, AlertLanguage } from "../../shared/alerts.js";
import type { NotificationView } from "../world/service.js";

type Entry = readonly [kind: AlertKind, german: string, english: string];

/** Short words for every event, for messages that reach the player outside of the game. */
const entries: Record<NotificationView["type"], Entry> = {
  "encounter.started": ["danger", "Ein Schiff wird angegriffen", "A ship is under attack"],
  "trip.decision": [
    "danger",
    "Ein Schiff braucht deine Entscheidung",
    "A ship needs your decision",
  ],
  "ship.lost": ["danger", "Schiff zerstört", "Ship destroyed"],
  "base.alarm": [
    "danger",
    "Eine Basis deiner Crew braucht Hilfe",
    "A base of your crew needs help",
  ],
  "base.raid.announced": [
    "danger",
    "Piraten nähern sich deiner Basis",
    "Pirates are approaching your base",
  ],
  "base.raid.won": ["danger", "Angriff auf eine Basis abgewehrt", "Attack on a base repelled"],
  "base.raid.lost": ["danger", "Basis geplündert", "Base looted"],
  "cargo.secured": ["danger", "Verlorene Fracht wurde gesichert", "Lost cargo was secured"],
  "trip.completed": ["travel", "Schiff angekommen", "Ship has arrived"],
  "trip.halted": ["travel", "Reise unterbrochen", "Journey interrupted"],
  "place.taken": ["travel", "Landestelle belegt", "Landing site taken"],
  "fleet.halted": ["travel", "Flotte hält an", "Fleet has stopped"],
  "fleet.deviation": ["travel", "Schiff verlässt die Flotte", "Ship leaves the fleet"],
  "order.finished": ["travel", "Auftrag abgeschlossen", "Order completed"],
  "order.paused": ["travel", "Auftrag angehalten", "Order paused"],
  "mining.finished": ["work", "Abbau beendet", "Mining finished"],
  "crafting.finished": ["work", "Herstellung beendet", "Production finished"],
  "production.finished": ["work", "Herstellung beendet", "Production finished"],
  "construction.finished": ["work", "Bau beendet", "Construction finished"],
  "claim.completed": ["work", "Planet beansprucht", "Planet claimed"],
  "claim.failed": ["work", "Beanspruchung gescheitert", "Claim failed"],
  "research.finished": ["work", "Forschung abgeschlossen", "Research completed"],
  "market.sold": ["trade", "Angebot verkauft", "Offer sold"],
  "market.delivered": ["trade", "Lieferung zu deinem Kaufgesuch", "Delivery for your buy order"],
  "contract.accepted": ["trade", "Dein Transport ist unterwegs", "Your transport is on its way"],
  "contract.delivered": ["trade", "Dein Transport ist angekommen", "Your transport has arrived"],
  "contract.returned": [
    "trade",
    "Dein Transport wurde zurückgegeben",
    "Your transport was returned",
  ],
  "contract.lost": ["trade", "Ein Transport ist verloren", "A transport is lost"],
  "trade.proposed": ["trade", "Neuer Tauschvorschlag", "New trade proposal"],
  "trade.accepted": ["trade", "Tausch abgeschlossen", "Trade completed"],
  "trade.declined": ["trade", "Tauschvorschlag abgelehnt", "Trade proposal declined"],
  "friend.requested": ["people", "Freundschaftsanfrage", "Friend request"],
  "friend.accepted": ["people", "Freundschaft bestätigt", "Friendship confirmed"],
  "message.received": ["people", "Neue private Nachricht", "New private message"],
  "feedback.answered": ["people", "Antwort auf deine Rückmeldung", "Answer to your feedback"],
  "crew.invited": ["crew", "Einladung in eine Crew", "Invitation to a crew"],
  "crew.joined": ["crew", "In die Crew aufgenommen", "Accepted into the crew"],
  "crew.excluded": ["crew", "Aus der Crew ausgeschlossen", "Excluded from the crew"],
  "crew.leader": ["crew", "Du leitest jetzt die Crew", "You now lead the crew"],
  "crew.dissolved": ["crew", "Crew aufgelöst", "Crew dissolved"],
  "crew.task.offered": [
    "crew",
    "Aufgabe wartet auf deine Zustimmung",
    "A task is waiting for your consent",
  ],
  "crew.task.due": ["crew", "Erinnerung an eine Aufgabe", "Reminder of a task"],
  "crew.event": ["crew", "Crew-Termin beginnt bald", "A crew event starts soon"],
  "crew.poll": ["crew", "Neue Abstimmung", "New poll"],
  "crew.deputy": ["crew", "Vorübergehende Stellvertretung übernommen", "You are a deputy for now"],
  "crew.ship": ["crew", "Crew-Schiff zurückgeholt", "Crew ship taken back"],
  "crew.research": ["crew", "Forschung der Crew abgeschlossen", "Research of the crew completed"],
  "crew.project": ["crew", "Projekt der Crew abgeschlossen", "Project of the crew completed"],
  "crew.project.task": [
    "crew",
    "Aufgabe in einem Crew-Projekt für dich",
    "A task in a crew project for you",
  ],
  "crew.staff.resting": [
    "crew",
    "Crew-Personal ruht, weil Geld fehlt",
    "Crew staff rests because money is missing",
  ],
  "crew.finance": [
    "crew",
    "Crew-Kasse reicht keinen Tag mehr",
    "The crew's money lasts less than a day",
  ],
  "crew.expense": ["crew", "Hohe Ausgabe der Crew", "High expense of the crew"],
  "crew.operation.planned": [
    "crew",
    "Einsatz geplant, du kannst teilnehmen",
    "Operation planned, you can take part",
  ],
  "crew.operation.started": ["crew", "Einsatz gestartet", "Operation started"],
  "crew.operation.finished": ["crew", "Einsatz beendet", "Operation finished"],
  "crew.route": [
    "crew",
    "Route eines Crew-Schiffs beendet oder angehalten",
    "Route of a crew ship ended or paused",
  ],
  "incident.finished": ["progress", "Ein Ereignis ist vorbei", "An event is over"],
  "blueprint.found": [
    "progress",
    "Bauplan als Belohnung erhalten",
    "Received a blueprint as a reward",
  ],
  "achievement.reached": ["progress", "Erfolg erreicht", "Achievement reached"],
  "system.discovered": ["progress", "System entdeckt", "System discovered"],
};

export const alertKind = (notification: NotificationView): AlertKind =>
  entries[notification.type][0];

/** One line, such as "Schiff angekommen: Komet, Vega Talvoran". Never what somebody has written. */
export function alertText(notification: NotificationView, language: AlertLanguage): string {
  const [, german, english] = entries[notification.type];
  const names = (
    ["shipName", "baseName", "playerName", "crewName", "stationName", "systemName"] as const
  )
    .map((key) => (notification as Partial<Record<typeof key, string>>)[key])
    .filter((name) => name);
  const title = language === "de" ? german : english;
  return names.length > 0 ? `${title}: ${names.join(", ")}` : title;
}

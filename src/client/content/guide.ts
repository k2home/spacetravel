export type GuideTopic = {
  id: string;
  title: string;
  summary: string;
  details: string[];
  route: string;
};
export const guideTopics: GuideTopic[] = [
  {
    id: "ships",
    title: "Schiffe, Module und Ausrüstung",
    summary: "Dein Schiff ist die Grundlage für Erkundung, Transport und Einsätze.",
    details: [
      "Die Schiffsübersicht soll Zustand, Schäden, Ressourcen und laufende Aktivitäten zusammenführen.",
      "Module belegen kompatible Slots. Vor dem Einbau oder Austausch werden Kompatibilität und Wertevergleich angezeigt.",
      "Schiffsstatus und Ausrüstung werden vom Server bestätigt; die Oberfläche ist keine Autorität für Schiffswerte.",
    ],
    route: "/ships",
  },
  {
    id: "navigation",
    title: "Reisen und Sternenkarte",
    summary: "Erkunde Sektoren, wähle Sternensysteme und plane deine nächsten Ziele.",
    details: [
      "Sektoren und Sternensysteme werden prozedural und reproduzierbar aus Generatorversion und Seed erzeugt.",
      "Die Sternenkarte zeigt die Systempositionen; die Detailansicht enthält Stern, Planeten und generierte Orte.",
      "Schicke ein Schiff in ein System und scanne es dort. Ein Tiefenscanner findet auch Anomalien und Rohstoffvorkommen; Funde und Daten bringen Belohnungen.",
    ],
    route: "/galaxy",
  },
  {
    id: "resources",
    title: "Ressourcenabbau und Crafting",
    summary: "Rohstoffe bilden die Grundlage für Herstellung, Reparatur und Ausbau.",
    details: [
      "Abbau, Verarbeitung und Herstellung sind getrennte Spielabläufe mit eigenen Kosten und Ergebnissen.",
      "Ressourcenbestände und Herstellungsergebnisse werden ausschließlich serverseitig berechnet.",
      "Die entsprechenden Spielaktionen sind noch nicht in der Clientoberfläche freigeschaltet.",
    ],
    route: "/inventory",
  },
  {
    id: "trade",
    title: "Handel und Wirtschaft",
    summary: "Vergleiche regionale Angebote und bestätige Handelsmengen und Preise bewusst.",
    details: [
      "Handelsangebote sollen nach Kategorie, Preis, Menge und Gegenstandsart filterbar sein.",
      "Ein Handel wird in einer separaten Maske mit Menge und Preis bestätigt.",
      "Marktpreise, verfügbare Mengen und Transaktionen bleiben serverautoritativ.",
    ],
    route: "/market",
  },
  {
    id: "missions",
    title: "Missionen und Fraktionen",
    summary: "Aufträge und Fraktionen strukturieren Ziele und Beziehungen in der Galaxie.",
    details: [
      "Missionen besitzen Anforderungen, Ziele, Status und Belohnungen.",
      "Fraktionsbeziehungen können Zugänge, Angebote und Ereignisse beeinflussen.",
      "Aufträge nimmst du an einer Station an, an der eines deiner Schiffe liegt. Die Belohnung erhältst du am Ziel.",
    ],
    route: "/missions",
  },
  {
    id: "crew",
    title: "Crews und soziale Funktionen",
    summary: "Crewmitglieder und Kommunikation unterstützen gemeinsame Vorhaben.",
    details: [
      "Crewverwaltung soll Rollen, Fähigkeiten, Status und Aktivitäten übersichtlich darstellen.",
      "Nachrichten und Chat werden als getrennte Kommunikationsbereiche geführt.",
      "Private Kommunikation und Berechtigungen müssen serverseitig abgesichert werden.",
    ],
    route: "/crew",
  },
  {
    id: "bases",
    title: "Basenbau und Besitz",
    summary: "Eigene Standorte erweitern Lagerung, Produktion und langfristige Präsenz.",
    details: [
      "Stationen und Basen erhalten eigene Verwaltungsansichten und Kapazitätsanzeigen.",
      "Besitz, Bauzustand und verfügbare Einrichtungen werden vom Server bestätigt.",
      "Standort- und Bauaktionen werden erst mit den zugehörigen Spielsystemen aktiviert.",
    ],
    route: "/stations",
  },
  {
    id: "automation",
    title: "Automatisierung und selbstständige Schiffe",
    summary: "Automatisierte Abläufe sollen wiederkehrende Aufgaben übernehmen.",
    details: [
      "Automatisierungen benötigen klar definierte Bedingungen, Grenzen und Abbruchmöglichkeiten.",
      "Selbstständige Schiffe führen nur serverseitig bestätigte Aufträge aus.",
      "Status und Ergebnisse müssen auch nach einer Wiederverbindung nachvollziehbar sein.",
    ],
    route: "/ships",
  },
  {
    id: "security",
    title: "Konto und Sicherheit",
    summary: "Schütze deinen Zugang und überprüfe aktive Sitzungen.",
    details: [
      "Anmeldung unterstützt einen zusätzlichen Authenticator-Code, wenn Zwei-Faktor-Authentifizierung aktiviert ist.",
      "Die Kontoseite listet aktive Sitzungen und erlaubt ihren Widerruf.",
      "Der CSRF-Token bleibt nur im Arbeitsspeicher. Nach einem Neuladen ist für schreibende Kontoaktionen eine erneute Anmeldung erforderlich.",
    ],
    route: "/account",
  },
];

export function filterGuideTopics(
  query: string,
  translate: (value: string) => string,
  locale: string,
): GuideTopic[] {
  const normalized = query.trim().toLocaleLowerCase(locale);
  if (!normalized) return guideTopics;
  return guideTopics.filter((topic) =>
    [topic.title, topic.summary, ...topic.details]
      .map((value) => translate(value))
      .join(" ")
      .toLocaleLowerCase(locale)
      .includes(normalized),
  );
}

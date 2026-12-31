export type GuideTopicId =
  | "ships"
  | "navigation"
  | "resources"
  | "trade"
  | "missions"
  | "crew"
  | "bases"
  | "automation"
  | "security";
export type GuideTopic = {
  id: GuideTopicId;
  title: string;
  summary: string;
  details: string[];
  route: string;
};
/** Explains how the game works. The codex adds the numbers that the server applies right now. */
export const guideTopics: GuideTopic[] = [
  {
    id: "ships",
    title: "Schiffe, Module und Ausrüstung",
    summary: "Mit Schiffen reist, handelst und kämpfst du. Module machen sie besser.",
    details: [
      "Module und weitere Schiffe kaufst du an einer Handelsstation. Dort lässt du ein Schiff auch reparieren.",
      "Jeder Platz im Schiff trägt ein Modul: Antrieb, Reaktor, Zusatzplatz, Fracht, Waffe und Computer. Bergbaulaser und Schildverstärker teilen sich den Zusatzplatz. Größere Schiffe haben einen zweiten Zusatzplatz, die Fregatte auch einen zweiten Waffenplatz.",
      "Jede Reise kostet je nach Schiffsklasse Betriebskosten und verursacht Verschleiß. Ein stark verschlissenes Schiff fliegt langsamer; eine Reparatur setzt ihn zurück.",
      "Module gibt es auch in feiner und meisterhafter Qualität. Sie entstehen bei der Herstellung und lassen sich handeln.",
    ],
    route: "/ships",
  },
  {
    id: "navigation",
    title: "Reisen und Sternenkarte",
    summary: "Wähle auf der Sternenkarte ein Ziel, ein Schiff und die Geschwindigkeit.",
    details: [
      "Reisen dauern echte Zeit und laufen weiter, wenn du das Spiel schließt. Höhere Geschwindigkeit kostet mehr Treibstoff.",
      "Die Vorschau nennt vorher Dauer, Treibstoff, Betriebskosten und das Risiko eines Angriffs.",
      "In bewohnten Systemen tankst du günstig auf. Strandest du ohne Treibstoff, hilft ein Notruf gegen Gebühr.",
      "Scanne Systeme vor Ort und verkaufe die Daten im Logbuch. Ein Tiefenscanner findet zusätzlich Anomalien und Rohstoffvorkommen.",
      "Unterwegs triffst du auf Begegnungen mit Entscheidungen. Manche haben auf einer späteren Reise ein Nachspiel.",
      "Unbewohnte Systeme tragen nur ein Kürzel. Wer dort die erste Basis oder Station baut, gibt dem System seinen Namen.",
    ],
    route: "/galaxy",
  },
  {
    id: "resources",
    title: "Abbau, Herstellung und Forschung",
    summary: "Rohstoffe baust du mit Schiffen ab und machst daraus Bauteile und Module.",
    details: [
      "Ein Bergbaulaser fördert Eisenerz, Titanerz, Wassereis und Kristalle. Ein Gassammler fördert Deuterium und Helium-3. Beide sind kostenlos.",
      "Der Abbau läuft, bis du ihn beendest, der Frachtraum voll oder das Vorkommen erschöpft ist. So lange kann das Schiff nicht abfliegen.",
      "Vorkommen teilen sich alle Spieler. Sie füllen sich mit der Zeit wieder auf.",
      "Hergestellt wird an Stationen oder in einer Bordwerkstatt. An der Station bleibt das Schiff bis zum Ende liegen.",
      "Forschung kostet Credits und Material, läuft nebenbei und wirkt dauerhaft.",
    ],
    route: "/research",
  },
  {
    id: "trade",
    title: "Handel und Wirtschaft",
    summary: "Kaufe Waren dort, wo sie günstig sind, und verkaufe sie dort, wo sie fehlen.",
    details: [
      "Handeln kannst du an Stationen, an denen eines deiner Schiffe liegt.",
      "Preise hängen vom Vorrat der Region ab. Große Verkäufe drücken den Preis, Krisen und Mangel treiben ihn hoch.",
      "Du kannst anderen Spielern Waren anbieten oder Kaufgesuche aufgeben. Das Geld für ein Gesuch wird hinterlegt, damit jede Lieferung sofort bezahlt ist.",
      "Ein guter Ruf bei der Fraktion des Gebiets bringt bessere Preise und senkt die Gebühr der Station.",
    ],
    route: "/market",
  },
  {
    id: "missions",
    title: "Missionen, Fraktionen und Kampf",
    summary: "Stationen vergeben Aufträge gegen Credits und Ruf. Manche davon sind gefährlich.",
    details: [
      "Sammelaufträge, Transporte und Erkundungen sind friedlich. Bei Jagd und Geleitschutz kommt es sicher zum Kampf.",
      "Wird ein Schiff angegriffen, wartet es ohne Frist auf deine Entscheidung: kämpfen, fliehen oder die Fracht abgeben.",
      "Je weiter ein Ziel vom Zentrum eines Fraktionsgebiets entfernt ist, desto gefährlicher wird es. Unbewohnte Systeme sind immer gefährlich.",
      "Vor einer gefährlichen Mission siehst du den Gegner, die Siegchance deines Schiffs und einen Tipp zur Ausrüstung.",
      "Jede Gegnerart hat eine Schwäche: Impulslaser gegen Jägerschwärme, Railgun gegen Panzerkorvetten, Ionenkanone gegen Störschiffe und Drohnen.",
      "Salven und verstärkte Schilde kosten Energie. Ein Kompaktreaktor liefert mehr davon und beschleunigt auch den Abbau.",
      "Jede Fraktion erzählt an ihren Stationen eine Geschichte in vier Missionen.",
      "Ein Impulslaser und ein Schildverstärker machen im Kampf den größten Unterschied. Eine Rettungsbake senkt das Risiko, das Schiff zu verlieren.",
      "Wer einer Fraktion hilft, verliert Ruf bei ihrem Rivalen.",
    ],
    route: "/missions",
  },
  {
    id: "crew",
    title: "Crews und soziale Funktionen",
    summary: "In einer Crew teilt ihr Kasse, Lager, Schiffe, Basen und Forschung.",
    details: [
      "Eine Crew zu gründen ist kostenlos. Du gehörst höchstens einer Crew an.",
      "Ränge und Rollen legen fest, wer Geld abheben, Waren entnehmen, bauen oder Schiffe fliegen darf.",
      "Ihr plant gemeinsam Aufgaben, Termine und Einsätze und stimmt über Vorhaben ab.",
      "Es gibt einen globalen Chat, einen Crew-Chat und private Nachrichten. Belästigungen kannst du melden und Spieler blockieren.",
    ],
    route: "/crew",
  },
  {
    id: "bases",
    title: "Planeten und Basen",
    summary: "Beanspruche einen Planeten und baue dort Basen, die für dich fördern und herstellen.",
    details: [
      "Für einen Anspruch brauchst du ein Schiff im System, eine Besitzbake aus der Werkstatt und die Gebühr des Planeten.",
      "Bleib mit dem Schiff im System, bis der Anspruch gültig ist. Danach gehört dir der Planet dauerhaft.",
      "Eine Basis beginnt mit dem Kernmodul. Förderanlage, Lager, Fabrik, Geschützturm und Handelsmodul baust du nacheinander an.",
      "Fördern kostet Betrieb. Fehlt Geld oder Platz im Lager, ruht die Anlage, bis beides wieder da ist.",
      "In unsicheren Gebieten können Piraten angreifen. Geschütztürme, Wachen und der Schutz einer Fraktion helfen.",
    ],
    route: "/stations",
  },
  {
    id: "automation",
    title: "Automatisierung und selbstständige Schiffe",
    summary:
      "Mit einem Navigationscomputer arbeitet ein Schiff eine Liste von Schritten allein ab.",
    details: [
      "Schritte sind Anfliegen, Verkaufen, Einkaufen und Abbauen. Die Liste kann sich endlos wiederholen.",
      "Mindest- und Höchstpreise verhindern schlechte Geschäfte. Passt der Preis nicht, versucht es das Schiff später noch einmal.",
      "Kommt ein Schiff nicht weiter, hält der Auftrag an und du bekommst eine Meldung mit dem Grund.",
      "Eigene Befehle gehen immer vor. Danach setzt das Schiff seinen Auftrag fort.",
    ],
    route: "/ships",
  },
  {
    id: "security",
    title: "Konto und Sicherheit",
    summary: "Schütze deinen Zugang und behalte angemeldete Geräte im Blick.",
    details: [
      "Mit der Zwei-Faktor-Anmeldung brauchst du neben dem Passwort einen Code aus einer Authenticator-App.",
      "Auf der Kontoseite siehst du alle angemeldeten Geräte und kannst sie einzeln abmelden.",
      "Du kannst dein Konto dort auch löschen. Bis zum Ablauf der Wartefrist lässt sich das zurücknehmen.",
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

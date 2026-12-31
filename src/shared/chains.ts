type Words = readonly [german: string, english: string];

export interface ChainStep {
  readonly type: "transport" | "explore" | "hunt" | "escort" | "collect";
  readonly title: Words;
  /** Read before accepting, and after the work is done. */
  readonly text: Words;
  readonly outcome: Words;
}

export interface MissionChain {
  readonly title: Words;
  readonly steps: readonly ChainStep[];
}

/** One story for each faction. Rewards and requirements are in `missions/chains.ts`. */
export const missionChains: Readonly<Record<string, MissionChain>> = {
  "trade-league": {
    title: ["Das verschwundene Kontor", "The missing trading house"],
    steps: [
      {
        type: "transport",
        title: ["Eine eilige Bestellung", "An urgent order"],
        text: [
          "Händlerin Mirja Tolvanen sucht jemanden, der Kisten ohne Fragen ausliefert. Der Empfänger ist das Kontor Halbmond.",
          "Merchant Mirja Tolvanen needs someone who delivers crates without questions. They go to the Halfmoon trading house.",
        ],
        outcome: [
          "Das Kontor Halbmond ist leer. An der Tür klebt ein Zettel: „Wegen Reichtum geschlossen.“ Mirja findet das gar nicht lustig.",
          "The Halfmoon trading house is empty. A note on the door says: “Closed due to wealth.” Mirja does not find this funny.",
        ],
      },
      {
        type: "explore",
        title: ["Die Spur der Rechnungen", "Following the invoices"],
        text: [
          "Das Kontor hat Miete für ein Lager bezahlt, das auf keiner Karte steht. Sieh nach, was dort ist.",
          "The trading house paid rent for a depot that is on no map. Take a look at what is there.",
        ],
        outcome: [
          "Das Lager gibt es wirklich. Darin liegen Frachtpapiere von elf Schiffen, die alle als verschollen gelten.",
          "The depot does exist. It holds the papers of eleven freighters, all of them reported missing.",
        ],
      },
      {
        type: "escort",
        title: ["Der zwölfte Frachter", "The twelfth freighter"],
        text: [
          "Mirja schickt einen Frachter als Köder los. Begleite ihn, damit er nicht der zwölfte auf der Liste wird.",
          "Mirja sends a freighter as bait. Escort it, so it does not become number twelve on the list.",
        ],
        outcome: [
          "Der Frachter kommt an. Der Funk der Angreifer verrät, für wen sie arbeiten: für das Kontor Halbmond.",
          "The freighter arrives. The attackers' radio reveals who they work for: the Halfmoon trading house.",
        ],
      },
      {
        type: "hunt",
        title: ["Offene Rechnung", "Settling the account"],
        text: [
          "Der Besitzer des Kontors versteckt sich mit seiner Beute. Die Liga möchte ihm persönlich eine Rechnung zustellen.",
          "The owner of the trading house hides with the loot. The league would like to deliver a bill in person.",
        ],
        outcome: [
          "Elf Mannschaften kommen frei, und das Kontor Halbmond gehört jetzt Mirja. Der Zettel an der Tür bleibt hängen.",
          "Eleven crews go free, and the Halfmoon trading house now belongs to Mirja. The note stays on the door.",
        ],
      },
    ],
  },
  "science-union": {
    title: ["Das Signal im Rauschen", "The signal in the noise"],
    steps: [
      {
        type: "explore",
        title: ["Ein Ton zu viel", "One tone too many"],
        text: [
          "Doktor Ilyas Brandt hört im Rauschen des Alls einen Ton, der dort nicht hingehört. Flieg hin und miss nach.",
          "Doctor Ilyas Brandt hears a tone in the noise of space that does not belong there. Fly there and measure it.",
        ],
        outcome: [
          "Der Ton ist echt. Er wiederholt sich alle 47 Minuten, und jedes Mal ist er ein wenig lauter.",
          "The tone is real. It repeats every 47 minutes, and each time it is a little louder.",
        ],
      },
      {
        type: "transport",
        title: ["Zerbrechlich, bitte wirklich", "Fragile, and we mean it"],
        text: [
          "Für eine zweite Messung braucht Brandt seine Antennen an einer anderen Station. Sie vertragen keine Stöße und keine Witze.",
          "Brandt needs the antennas at another station for a second measurement. They tolerate neither bumps nor jokes.",
        ],
        outcome: [
          "Mit beiden Messungen lässt sich die Quelle bestimmen. Sie bewegt sich, und zwar auf bewohntes Gebiet zu.",
          "Both measurements together locate the source. It is moving, and it is heading for inhabited space.",
        ],
      },
      {
        type: "escort",
        title: ["Neugierige Nachbarn", "Curious neighbours"],
        text: [
          "Piraten haben mitgehört und halten das Signal für einen Schatz. Bring das Forschungsschiff sicher durch.",
          "Pirates have been listening and think the signal is treasure. See the research ship through safely.",
        ],
        outcome: [
          "Das Forschungsschiff steht vor der Quelle: eine uralte Sonde, die geduldig nach einer Antwort fragt.",
          "The research ship has reached the source: an ancient probe that patiently asks for an answer.",
        ],
      },
      {
        type: "explore",
        title: ["Die Antwort", "The answer"],
        text: [
          "Brandt hat eine Antwort vorbereitet. Sie muss dort gesendet werden, wohin die Sonde ihre Berichte schickt.",
          "Brandt has prepared an answer. It has to be sent from the place to which the probe sends its reports.",
        ],
        outcome: [
          "Nach der Antwort verstummt der Ton. In Brandts Aufzeichnung steht ein letztes Zeichen, das es vorher nicht gab.",
          "After the answer the tone falls silent. Brandt's recording ends with a sign that was not there before.",
        ],
      },
    ],
  },
  "miners-guild": {
    title: ["Schacht Neun", "Shaft Nine"],
    steps: [
      {
        type: "collect",
        title: ["Stützen für Schacht Neun", "Supports for Shaft Nine"],
        text: [
          "Vorarbeiterin Dagny Rask will einen alten Schacht wieder öffnen. Dafür fehlt ihr noch Material.",
          "Foreman Dagny Rask wants to reopen an old shaft but still lacks the material.",
        ],
        outcome: [
          "Schacht Neun ist offen. Unten brennt Licht, obwohl seit dreißig Jahren niemand dort war.",
          "Shaft Nine is open. There is light down there, although nobody has been inside for thirty years.",
        ],
      },
      {
        type: "transport",
        title: ["Die Kiste von unten", "The crate from below"],
        text: [
          "Im Schacht stand eine verplombte Kiste der Gilde. Bring sie zur Prüfung und lass die Plombe in Ruhe.",
          "A sealed guild crate stood in the shaft. Take it to the inspectors and leave the seal alone.",
        ],
        outcome: [
          "In der Kiste liegen Lohnlisten. Jemand hat dreißig Jahre lang den Lohn für einen leeren Schacht kassiert.",
          "The crate holds payrolls. For thirty years someone has collected the wages for an empty shaft.",
        ],
      },
      {
        type: "hunt",
        title: ["Die Lohnempfänger", "The people on the payroll"],
        text: [
          "Die Bande vom Schacht hat bemerkt, dass ihr Geldregen endet. Rask möchte sie treffen, bevor sie es umgekehrt tun.",
          "The gang behind the shaft has noticed that the money has stopped. Rask wants to find them first.",
        ],
        outcome: [
          "Die Bande ist zerschlagen. Ein Gefangener nennt den Namen dessen, der die Listen unterschrieben hat: ein Gildemeister.",
          "The gang is broken. A prisoner names the person who signed the lists: a master of the guild.",
        ],
      },
      {
        type: "escort",
        title: ["Eine sehr wichtige Zeugin", "A very important witness"],
        text: [
          "Rask will vor dem Gildenrat aussagen. Der Weg dorthin ist weit, und nicht jeder möchte, dass sie ankommt.",
          "Rask wants to testify before the guild council. It is a long way, and not everyone wants her to arrive.",
        ],
        outcome: [
          "Der Gildemeister tritt zurück. Schacht Neun fördert wieder, diesmal mit echten Bergleuten.",
          "The guild master resigns. Shaft Nine is working again, this time with real miners.",
        ],
      },
    ],
  },
  "frontier-alliance": {
    title: ["Die letzte Siedlung", "The last settlement"],
    steps: [
      {
        type: "transport",
        title: ["Saatgut und Schrauben", "Seeds and screws"],
        text: [
          "Hundert Siedler wollen weiter hinaus als alle anderen. Ihr Sprecher Teo Vance braucht Vorräte und jemanden, der pünktlich ist.",
          "A hundred settlers want to go further out than anyone else. Their speaker Teo Vance needs supplies and someone punctual.",
        ],
        outcome: [
          "Die Vorräte sind da. Vance schenkt dir eine Tomate und behauptet, sie sei mehr wert als Titan.",
          "The supplies have arrived. Vance gives you a tomato and claims it is worth more than titanium.",
        ],
      },
      {
        type: "explore",
        title: ["Ein Platz zum Bleiben", "A place to stay"],
        text: [
          "Drei Systeme kommen in Frage, zwei hat Vance schon verworfen. Sieh dir das letzte an.",
          "Three systems were possible, and Vance has ruled out two. Take a look at the last one.",
        ],
        outcome: [
          "Der Platz ist gut. Jemand anderes fand das auch: Am Boden liegen die Reste eines Piratenlagers, noch warm.",
          "It is a good place. Someone else thought so too: there are remains of a pirate camp, still warm.",
        ],
      },
      {
        type: "hunt",
        title: ["Die Nachbarschaft aufräumen", "Cleaning up the neighbourhood"],
        text: [
          "Die Piraten kommen zurück. Sorge dafür, dass sie es sich anders überlegen.",
          "The pirates are coming back. Make sure that they change their minds.",
        ],
        outcome: [
          "Die Piraten sind fort. In ihrem Lager lag eine Karte mit den Routen aller Siedlerschiffe.",
          "The pirates are gone. Their camp held a map with the routes of all settler ships.",
        ],
      },
      {
        type: "escort",
        title: ["Hundert Siedler und ein Hahn", "A hundred settlers and a rooster"],
        text: [
          "Das Siedlerschiff ist startklar. Nach dem Fund der Karte will Vance nicht ohne Begleitung fliegen.",
          "The settler ship is ready. After the map was found, Vance does not want to fly without an escort.",
        ],
        outcome: [
          "Die Siedlung steht. Der Hahn kräht nach einer Uhr, die niemand versteht, und die erste Straße trägt deinen Namen.",
          "The settlement stands. The rooster crows by a clock nobody understands, and the first street bears your name.",
        ],
      },
    ],
  },
};

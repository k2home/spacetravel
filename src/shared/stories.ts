import type { StoryKind } from "../server/navigation/stories.js";

type Words = readonly [german: string, english: string];
interface StoryText {
  readonly title: Words;
  readonly text: Words;
  readonly choices: Readonly<Record<string, Words>>;
  readonly results: Readonly<Record<string, Words>>;
}

const passed: Words = ["Ihr fliegt weiter.", "You fly on."];

/** What players read about the events on the way. The rules are in `navigation/stories.ts`. */
export const stories: Readonly<Record<StoryKind, StoryText>> = {
  distress: {
    title: ["Notruf eines Frachters", "Distress call from a freighter"],
    text: [
      "Ein Frachter treibt antriebslos im All und bittet um Hilfe. Ob der Ruf echt ist, weiß niemand.",
      "A freighter drifts through space without engines and asks for help. Nobody knows if the call is real.",
    ],
    choices: {
      help: ["Zu Hilfe kommen", "Help them"],
      report: ["Der Patrouille melden", "Report it to the patrol"],
      pass: ["Weiterfliegen", "Fly on"],
    },
    results: {
      saved: [
        "Der Antrieb läuft wieder. Kapitänin Oduya wird sich an euch erinnern.",
        "The engine runs again. Captain Oduya will remember you.",
      ],
      trap: [
        "Es war eine Falle. Ihr entkommt mit Schäden.",
        "It was a trap. You escape with some damage.",
      ],
      reported: ["Die Patrouille dankt für die Meldung.", "The patrol thanks you for the report."],
      nothing: passed,
    },
  },
  stowaway: {
    title: ["Blinder Passagier", "Stowaway"],
    text: [
      "Im Frachtraum sitzt ein junger Techniker, der von zu Hause fortwill.",
      "A young engineer who wants to get away from home is sitting in the hold.",
    ],
    choices: {
      employ: ["Arbeiten lassen", "Let him work"],
      drop: ["Zur nächsten Patrouille bringen", "Take him to the next patrol"],
      talk: ["Nur zuhören", "Just listen"],
    },
    results: {
      repairs: [
        "Er kann wirklich etwas und flickt die Hülle.",
        "He knows his trade and fixes the hull.",
      ],
      slept: ["Er schläft die ganze Reise durch.", "He sleeps through the whole journey."],
      reward: ["Seine Familie hat eine Belohnung ausgesetzt.", "His family has offered a reward."],
      story: ["Eine gute Geschichte verkürzt die Reise.", "A good story shortens the journey."],
    },
  },
  crate: {
    title: ["Verschlossene Kiste", "Sealed crate"],
    text: [
      "Eine Kiste ohne Kennzeichnung treibt vorbei. Darin tickt etwas.",
      "A crate without markings drifts past. Something inside is ticking.",
    ],
    choices: { open: ["Öffnen", "Open it"], leave: ["Liegen lassen", "Leave it"] },
    results: {
      parts: [
        "Es war nur eine Uhr neben guter Elektronik.",
        "It was just a clock next to good electronics.",
      ],
      empty: ["Die Kiste ist leer. Die Uhr geht vor.", "The crate is empty. The clock is fast."],
      explosion: ["Es war keine Uhr.", "It was not a clock."],
      nothing: passed,
    },
  },
  meteors: {
    title: ["Meteoritenschauer", "Meteor shower"],
    text: [
      "Vor euch zieht ein Schauer durch. Es gibt eine Lücke, aber sie schließt sich.",
      "A shower passes ahead of you. There is a gap, but it is closing.",
    ],
    choices: {
      hurry: ["Durch die Lücke jagen", "Race through the gap"],
      wait: ["Abwarten", "Wait"],
    },
    results: {
      clear: [
        "Geschafft, und sogar schneller als geplant.",
        "You made it, even faster than planned.",
      ],
      hit: ["Einige Brocken treffen die Hülle.", "Some rocks hit the hull."],
      waited: ["Der Schauer zieht vorbei.", "The shower passes."],
    },
  },
  lights: {
    title: ["Lichter im Nebel", "Lights in the fog"],
    text: [
      "In einer kleinen Gaswolke tanzen Lichter, die auf eure Signale antworten.",
      "Lights dance in a small gas cloud and answer your signals.",
    ],
    choices: { enter: ["Hineinfliegen", "Fly in"], pass: ["Vorbeifliegen", "Pass by"] },
    results: {
      crystals: [
        "Die Lichter sind schwebende Resonanzkristalle.",
        "The lights are floating resonance crystals.",
      ],
      drained: ["Die Wolke zieht Energie aus dem Tank.", "The cloud drains energy from the tank."],
      beautiful: ["Es war nur schön.", "It was simply beautiful."],
      nothing: passed,
    },
  },
  outpost: {
    title: ["Verlassener Außenposten", "Abandoned outpost"],
    text: [
      "Eine alte Station dreht sich langsam im Dunkeln. An Bord brennt noch ein Licht.",
      "An old station turns slowly in the dark. One light is still on.",
    ],
    choices: {
      search: ["Durchsuchen", "Search it"],
      tank: ["Nur die Tanks prüfen", "Only check the tanks"],
      pass: ["Weiterfliegen", "Fly on"],
    },
    results: {
      supplies: [
        "Ihr bergt Material und ein Gerät, das ein Signal empfängt.",
        "You salvage material and a device that receives a signal.",
      ],
      diary: [
        "Im Tagebuch des letzten Bewohners steht die Frequenz eines Signals.",
        "The diary of the last resident contains the frequency of a signal.",
      ],
      collapse: [
        "Ein Gang bricht ein und beschädigt die Schleuse.",
        "A corridor collapses and damages the airlock.",
      ],
      leftover: ["In den Tanks ist noch ein Rest.", "There is still some left in the tanks."],
      dry: ["Die Tanks sind trocken.", "The tanks are dry."],
      nothing: passed,
    },
  },
  flare: {
    title: ["Sonneneruption", "Solar flare"],
    text: [
      "Ein Stern in der Nähe schleudert Strahlung heraus. Sie erreicht euch in wenigen Minuten.",
      "A star nearby throws out radiation. It will reach you within minutes.",
    ],
    choices: {
      shield: ["Schilde verstärken", "Boost the shields"],
      endure: ["Kurs halten", "Stay on course"],
      hide: ["Im Schatten eines Asteroiden warten", "Wait in the shadow of an asteroid"],
    },
    results: {
      safe: ["Die Schilde halten.", "The shields hold."],
      lucky: ["Die Strahlung verfehlt euch knapp.", "The radiation narrowly misses you."],
      burned: ["Die Außenhaut verschmort.", "The outer skin gets scorched."],
      waited: ["Der Schatten schützt euch.", "The shadow protects you."],
    },
  },
  gambler: {
    title: ["Einladung zum Würfeln", "An invitation to dice"],
    text: [
      "Ein gelangweilter Händler fliegt neben euch her und schlägt über Funk ein Spiel vor.",
      "A bored trader flies next to you and suggests a game over the radio.",
    ],
    choices: { play: ["Mitspielen", "Play"], decline: ["Ablehnen", "Decline"] },
    results: {
      won: ["Der Händler flucht und zahlt.", "The trader curses and pays."],
      lost: ["Seine Würfel sind verdächtig schwer.", "His dice are suspiciously heavy."],
      nothing: passed,
    },
  },
  refugees: {
    title: ["Flüchtlingsschiff", "Refugee ship"],
    text: [
      "Ein überfülltes Schiff hat kaum noch Treibstoff und kennt den Weg nicht.",
      "An overcrowded ship is almost out of fuel and does not know the way.",
    ],
    choices: {
      share: ["Treibstoff teilen", "Share fuel"],
      guide: ["Ein Stück begleiten", "Escort them for a while"],
      decline: ["Glück wünschen", "Wish them luck"],
    },
    results: {
      thanked: [
        "Sie versprechen, euch das nie zu vergessen.",
        "They promise never to forget this.",
      ],
      guided: ["Die Familien legen für euch zusammen.", "The families pool some money for you."],
      nothing: passed,
    },
  },
  drones: {
    title: ["Schlafende Drohnen", "Sleeping drones"],
    text: [
      "Ein Schwarm alter Kampfdrohnen treibt abgeschaltet auf eurem Weg.",
      "A swarm of old combat drones drifts in your way, switched off.",
    ],
    choices: {
      hack: ["Eine Drohne kapern", "Capture a drone"],
      evade: ["Leise ausweichen", "Sneak around them"],
    },
    results: {
      captured: ["Die Steuerung ist noch zu gebrauchen.", "Its controls are still useful."],
      alarm: ["Der Schwarm wacht auf und schießt.", "The swarm wakes up and shoots."],
      evaded: ["Nichts rührt sich.", "Nothing moves."],
    },
  },
  whales: {
    title: ["Wanderung der Sternwale", "Migration of the star whales"],
    text: [
      "Riesige Wesen gleiten durchs All und nehmen von euch keine Notiz.",
      "Giant beings glide through space and take no notice of you.",
    ],
    choices: { follow: ["Ihnen folgen", "Follow them"], film: ["Filmen", "Film them"] },
    results: {
      current: ["In ihrem Sog kommt ihr schneller voran.", "Their wake carries you along."],
      lost: [
        "Sie biegen ab, und ihr sucht euren Kurs.",
        "They turn away and you search for your course.",
      ],
      filmed: ["Ein Sender kauft die Aufnahmen.", "A broadcaster buys the footage."],
    },
  },
  wave: {
    title: ["Schwerkraftwelle", "Gravity wave"],
    text: [
      "Irgendwo sind zwei Sterne verschmolzen. Die Welle rollt genau in eure Richtung.",
      "Two stars have merged somewhere. The wave rolls exactly in your direction.",
    ],
    choices: { ride: ["Auf ihr reiten", "Ride it"], brake: ["Abbremsen", "Slow down"] },
    results: {
      fast: ["Was für ein Ritt!", "What a ride!"],
      shaken: [
        "Schnell, aber einige Nieten fehlen jetzt.",
        "Fast, but some rivets are missing now.",
      ],
      waited: ["Die Welle läuft unter euch durch.", "The wave passes below you."],
    },
  },
  probe: {
    title: ["Verlorene Sonde", "Lost probe"],
    text: [
      "Eine Forschungssonde sendet seit Jahren denselben Satz: „Ist da jemand?“",
      "A research probe has been sending the same words for years: “Is anybody there?”",
    ],
    choices: {
      recover: ["An Bord nehmen", "Take it aboard"],
      read: ["Daten auslesen und verkaufen", "Read out and sell the data"],
      leave: ["„Ja“ antworten und weiterfliegen", "Answer “yes” and fly on"],
    },
    results: {
      working: ["Sie funktioniert noch.", "It still works."],
      scrap: ["Nur die Hülle ist zu gebrauchen.", "Only its shell is of any use."],
      data: ["Die Messreihen sind etwas wert.", "The measurements are worth something."],
      nothing: ["Die Sonde verstummt zufrieden.", "The probe falls silent, content."],
    },
  },
  race: {
    title: ["Herausforderung zum Rennen", "Challenge to a race"],
    text: [
      "Eine junge Pilotin blinkt euch an: Wer zuerst beim nächsten Funkfeuer ist, bekommt das Preisgeld.",
      "A young pilot flashes her lights: whoever reaches the next beacon first gets the prize money.",
    ],
    choices: { accept: ["Annehmen", "Accept"], decline: ["Ablehnen", "Decline"] },
    results: {
      won: ["Um eine Schiffslänge gewonnen!", "Won by a ship's length!"],
      lost: ["Knapp verloren, aber schnell unterwegs.", "Narrowly lost, but you made good time."],
      nothing: passed,
    },
  },
  chart: {
    title: ["Alte Sternenkarte", "Old star chart"],
    text: [
      "In einem treibenden Rettungskoffer liegt eine Karte mit einem Kreuz ganz in der Nähe.",
      "A drifting rescue case contains a chart with a cross very close by.",
    ],
    choices: {
      follow: ["Zum Kreuz fliegen", "Fly to the cross"],
      sell: ["Karte verkaufen", "Sell the chart"],
    },
    results: {
      cache: ["Ein Versteck mit Erz!", "A cache of ore!"],
      relic: ["Ein uraltes Artefakt!", "An ancient artifact!"],
      nothing: ["Jemand war schneller.", "Somebody was faster."],
      sold: ["Ein Sammler zahlt dafür.", "A collector pays for it."],
    },
  },
  gratitude: {
    title: ["Wiedersehen mit Kapitänin Oduya", "Captain Oduya again"],
    text: [
      "Der Frachter, den ihr gerettet habt, kreuzt euren Weg. Die Kapitänin möchte sich bedanken.",
      "The freighter you saved crosses your path. Its captain wants to thank you.",
    ],
    choices: {
      gift: ["Belohnung annehmen", "Accept the reward"],
      parts: ["Um Ersatzteile bitten", "Ask for spare parts"],
      refuse: ["Nur gemeinsam essen", "Just have dinner together"],
    },
    results: {
      gift: ["Sie besteht darauf, großzügig zu sein.", "She insists on being generous."],
      parts: ["Ihr Lager ist gut gefüllt.", "Her stores are well stocked."],
      friends: [
        "Ihre Mannschaft bessert nebenbei eure Hülle aus.",
        "Her crew repairs your hull on the side.",
      ],
    },
  },
  signal: {
    title: ["Das Signal des Außenpostens", "The signal of the outpost"],
    text: [
      "Die Frequenz aus dem verlassenen Außenposten meldet sich wieder, diesmal ganz nah.",
      "The frequency from the abandoned outpost is back, very close this time.",
    ],
    choices: {
      trace: ["Der Quelle folgen", "Trace the source"],
      ignore: ["Ausschalten", "Switch it off"],
    },
    results: {
      relic: [
        "Der letzte Bewohner hat hier seinen größten Fund versteckt.",
        "The last resident hid their greatest find here.",
      ],
      crystals: ["Eine Kammer voller Resonanzkristalle.", "A chamber full of resonance crystals."],
      nothing: ["Es bleibt ein Rätsel.", "It remains a mystery."],
    },
  },
  reunion: {
    title: ["Eine neue Heimat", "A new home"],
    text: [
      "Die Flüchtlinge von damals haben sich niedergelassen und erkennen euer Schiff.",
      "The refugees from back then have settled down and recognise your ship.",
    ],
    choices: {
      visit: ["Besuchen", "Visit them"],
      greet: ["Im Vorbeiflug grüßen", "Greet them in passing"],
    },
    results: {
      feast: [
        "Es gibt ein Fest, und niemand geht ohne Geschenk.",
        "There is a feast, and nobody leaves without a present.",
      ],
      repaid: ["Sie geben den Treibstoff doppelt zurück.", "They return the fuel twice over."],
    },
  },
};

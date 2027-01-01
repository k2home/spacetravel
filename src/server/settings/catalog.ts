import { deletionConfig } from "../accounts/deletion.js";
import { retentionConfig } from "../accounts/retention.js";
import { registrationConfig } from "../accounts/service.js";
import { adminConfig } from "../admin/service.js";
import { defenseConfig } from "../bases/defense.js";
import { baseConfig, baseCosts, baseMarketConfig, moduleCosts } from "../bases/rules.js";
import { forecastConfig } from "../combat/forecast.js";
import { combatConfig } from "../combat/rules.js";
import { qualityConfig, specialRecipes } from "../crafting/blueprints.js";
import { craftingConfig, recipes } from "../crafting/recipes.js";
import { operationConfig } from "../crews/operationRules.js";
import { planningConfig } from "../crews/planning.js";
import { crewConfig } from "../crews/service.js";
import { crewShipConfig } from "../crews/ships.js";
import { developmentConfig, projectCosts, technologies } from "../crews/technology.js";
import { dueWorkConfig } from "../dueWork.js";
import { crisisEffects, economyConfig, goods } from "../economy/simulation.js";
import { explorationConfig } from "../exploration/rules.js";
import { reputationConfig, stationKinds } from "../factions/factions.js";
import { incidentConfig } from "../factions/incidents.js";
import { npcShipConfig } from "../factions/npcShips.js";
import { politicsConfig } from "../factions/politics.js";
import { guideConfig } from "../guide/service.js";
import { storageConfig } from "../inventory/storage.js";
import { itemSizeConfig, moduleSizeConfig } from "../inventory/sizes.js";
import { tradeBookConfig } from "../market/book.js";
import { contractConfig } from "../market/contracts.js";
import { directTradeConfig } from "../market/direct.js";
import { stationStorageConfig } from "../market/stores.js";
import { tradeConfig } from "../market/trade.js";
import { chainConfig } from "../missions/chains.js";
import { missionConfig } from "../missions/offers.js";
import { tripEventConfig } from "../navigation/events.js";
import { storyConfig, type Story } from "../navigation/stories.js";
import { bookmarkConfig } from "../world/bookmarks.js";
import { traitConfig } from "../world/traits.js";
import { plannerConfig } from "../navigation/planner.js";
import { travelConfig } from "../navigation/space.js";
import { personalTechnologies, researchConfig } from "../research/network.js";
import { mineableResources, miningConfig } from "../resources/deposits.js";
import { salvageConfig } from "../salvage/rules.js";
import { upkeepConfig } from "../ships/costs.js";
import { failureConfig } from "../ships/failures.js";
import { lossConfig } from "../ships/lossRules.js";
import { orderConfig } from "../ships/orders.js";
import { loadoutConfig } from "../ships/loadouts.js";
import { moduleQualities, shipConfig, shipModules } from "../ships/service.js";
import { repairPrices, resaleConfig, shipPrices } from "../ships/shipyard.js";
import { supplyConfig } from "../ships/supplies.js";
import { achievementConfig } from "../social/achievements.js";
import { socialConfig } from "../social/service.js";
import { newsConfig } from "../world/news.js";
import { alertConfig } from "../alerts/service.js";
import { priceLimits } from "../../shared/pricing.js";
import type { Words } from "./terms.js";
import type { UnitName } from "./units.js";

/**
 * One line of settings. The path leads to a number within the source, `*` stands for every name.
 * Everything after the last fixed name becomes the caption of a single input.
 */
export type Field = readonly [
  path: string,
  label: Words,
  unit: UnitName,
  limits?: { readonly min?: number; readonly max?: number },
];

export interface Group {
  readonly id: string;
  readonly title: Words;
  /** Says when a change takes effect, if that is not at once. */
  readonly note?: Words;
  /** Shows each thing, for example every recipe, on a tile of its own. */
  readonly things?: true;
  readonly source: object;
  readonly fields: readonly Field[];
}

export interface Category {
  readonly id: string;
  readonly icon: string;
  readonly title: Words;
  readonly description: Words;
  readonly groups: readonly Group[];
}

const byId = <T extends { readonly id: string }>(entries: readonly T[]) =>
  Object.fromEntries(entries.map((entry) => [entry.id, entry]));

const above0 = { min: 0.01 };
/** For shares that divide something or must leave something over. */
const part = { min: 0.05, max: 0.95 };

export const categories: readonly Category[] = [
  {
    id: "travel",
    icon: "🧭",
    title: ["Reisen", "Travel"],
    description: [
      "Tempo, Treibstoff, Notruf und Ereignisse unterwegs",
      "Speed, fuel, emergency calls and events on the way",
    ],
    groups: [
      {
        id: "travel",
        title: ["Flug und Treibstoff", "Flight and fuel"],
        note: ["Gilt für neue Reisen.", "Applies to new journeys."],
        source: travelConfig,
        fields: [
          [
            "baseSpeed",
            ["Grundtempo in Lichteinheiten je Stunde", "Basic speed in light units per hour"],
            "count",
            { min: 10 },
          ],
          [
            "fuelPerLightUnit",
            ["Treibstoff je Lichteinheit", "Fuel per light unit"],
            "decimal",
            { min: 0.001, max: 5 },
          ],
          [
            "fuelPriceMinorUnits",
            ["Preis je Einheit Treibstoff", "Price per unit of fuel"],
            "minorUnits",
          ],
          [
            "speedFactors/1",
            ["Tempostufe „Ausgewogen“", "Speed level “Balanced”"],
            "percent",
            { min: 1, max: 2 },
          ],
          [
            "speedFactors/2",
            ["Tempostufe „Maximales Tempo“", "Speed level “Maximum speed”"],
            "percent",
            { min: 1, max: 2 },
          ],
          [
            "strain/*",
            [
              "Mehrverbrauch bei hohem Tempo durch belegte Plätze",
              "Extra fuel at high speed for occupied slots",
            ],
            "percent",
          ],
          [
            "loadPenalty",
            ["Langsamer bei voller Ladung um", "Slower with a full hold by"],
            "percent",
            { max: 0.9 },
          ],
          [
            "damagedEngine",
            ["Schaden, den ein getroffener Antrieb zählt", "Damage that a hit drive counts for"],
            "percent",
            { max: 0.9 },
          ],
          [
            "emergencyFuelShare",
            [
              "Kostenlose Notreserve in unbewohnten Systemen",
              "Free reserve in uninhabited systems",
            ],
            "percent",
            { min: 0.05 },
          ],
          ["emergencyCall/base", ["Notruf: Grundgebühr", "Emergency call: basic fee"], "credits"],
          [
            "emergencyCall/perFuel",
            ["Notruf: je Einheit Treibstoff", "Emergency call: per unit of fuel"],
            "credits",
          ],
          [
            "openSpaceCallFactor",
            [
              "Notruf zwischen den Systemen: Aufschlag",
              "Emergency call between systems: multiplier",
            ],
            "factor",
          ],
          [
            "space/*/speed",
            ["Tempo in besonderen Gebieten", "Speed in special areas"],
            "percent",
            { min: 0.1, max: 3 },
          ],
          [
            "space/*/share",
            ["Häufigkeit besonderer Gebiete", "Frequency of special areas"],
            "percent",
          ],
          [
            "maxStops",
            ["Ziele je Reise, höchstens", "Destinations per journey, at most"],
            "count",
            { max: 50 },
          ],
          [
            "approachFrom",
            ["Kursänderung möglich bis", "Course can be changed until"],
            "percent",
            part,
          ],
          [
            "coarseRiskStep",
            [
              "Genauigkeit der Risikoangabe ohne Navigationscomputer",
              "Precision of the risk without a navigation computer",
            ],
            "percent",
            above0,
          ],
          [
            "saferRiskShare",
            ["Sichere Route: Restrisiko höchstens", "Safer route: remaining risk at most"],
            "percent",
          ],
          [
            "saferDetour",
            ["Sichere Route: Umweg höchstens", "Safer route: detour at most"],
            "factor",
            { min: 1, max: 5 },
          ],
          [
            "suggestionReach",
            ["Reichweite, die Tankstopps ausnutzen", "Range that refuelling stops make use of"],
            "percent",
            { min: 0.5 },
          ],
          ["tripLogSize", ["Reisen im Logbuch", "Journeys in the logbook"], "count", { max: 500 }],
          [
            "nearbyLimit",
            ["Fremde Schiffe je System in der Liste", "Other ships listed per system"],
            "count",
            { max: 500 },
          ],
        ],
      },
      {
        id: "planner",
        title: ["Antriebsschaden und Tempo", "Drive damage and speed"],
        note: ["Gilt für neue Reisen.", "Applies to new journeys."],
        source: plannerConfig,
        fields: [
          [
            "damageSlowdown",
            ["Tempoverlust bei zerstörtem Antrieb", "Speed lost with a destroyed drive"],
            "percent",
          ],
          [
            "lowestSpeed",
            ["Tempo bleibt mindestens", "Speed remains at least"],
            "percent",
            { min: 0.05 },
          ],
          [
            "speedFuel",
            ["Mehrverbrauch durch höheres Tempo", "Extra fuel for higher speed"],
            "factor",
          ],
        ],
      },
      {
        id: "events",
        title: ["Ereignisse unterwegs", "Events on the way"],
        note: ["Gilt für neue Reisen.", "Applies to new journeys."],
        source: tripEventConfig,
        fields: [
          [
            "chancePerStep",
            [
              "Chance je 100 Lichteinheiten und je Stunde",
              "Chance per 100 light units and per hour",
            ],
            "percent",
          ],
          ["from", ["Frühester Zeitpunkt der Strecke", "Earliest point of the way"], "percent"],
          ["to", ["Spätester Zeitpunkt der Strecke", "Latest point of the way"], "percent"],
          ["weights/*/trader", ["Gewicht: Händler", "Weight: trader"], "count"],
          ["weights/*/patrol", ["Gewicht: Patrouille", "Weight: patrol"], "count"],
          ["weights/*/cargo", ["Gewicht: treibende Fracht", "Weight: drifting cargo"], "count"],
          ["weights/*/hazard", ["Gewicht: Trümmerfeld", "Weight: debris field"], "count"],
          ["weights/*/discovery", ["Gewicht: Entdeckung", "Weight: discovery"], "count"],
          [
            "weights/*/story",
            ["Gewicht: Begegnung mit Entscheidung", "Weight: encounter with a decision"],
            "count",
          ],
          ["traderFuel", ["Treibstoff vom Händler", "Fuel from a trader"], "count"],
          ["patrolRepair", ["Reparatur durch Patrouille", "Repair by a patrol"], "count"],
          [
            "cargo/*",
            ["Metallplatten in treibender Fracht", "Metal plates in drifting cargo"],
            "count",
          ],
          ["hazardDamage/*", ["Schaden im Trümmerfeld", "Damage in a debris field"], "count"],
          [
            "scannerDamageFactor",
            ["Schaden mit Tiefenscanner", "Damage with a deep scanner"],
            "percent",
          ],
          [
            "detourFactor",
            ["Dauer des Umwegs", "Duration of the detour"],
            "factor",
            { min: 1, max: 10 },
          ],
          [
            "investigationFuel",
            ["Treibstoff für eine Untersuchung", "Fuel for an investigation"],
            "count",
          ],
          ["wreck/0/*", ["Metallplatten im Wrack", "Metal plates in a wreck"], "count"],
          ["wreck/1/*", ["Schaltkreise im Wrack", "Circuits in a wreck"], "count"],
          ["anomaly/0/*", ["Kristalle in einer Anomalie", "Crystals in an anomaly"], "count"],
          [
            "anomalyShare",
            [
              "Anteil Anomalien an Entdeckungen mit Tiefenscanner",
              "Share of anomalies among discoveries with a deep scanner",
            ],
            "percent",
          ],
          ["scanFuel", ["Treibstoff für einen Scan", "Fuel for a scan"], "count"],
          [
            "scanReach",
            ["Reichweite des Scans in Lichteinheiten", "Reach of a scan in light units"],
            "count",
            { max: 500 },
          ],
        ],
      },
      {
        id: "stories",
        things: true,
        title: ["Begegnungen mit Entscheidung", "Encounters with a decision"],
        source: storyConfig,
        fields: [
          ["*/*/cost/fuel", ["Kosten in Treibstoff", "Costs in fuel"], "count"],
          ["*/*/cost/credits", ["Kosten", "Costs"], "credits"],
          ["*/*/results/*/weight", ["Gewicht des Ergebnisses", "Weight of the result"], "count"],
          [
            "*/*/results/*/hull",
            ["Hülle je Schiff (minus: Schaden)", "Hull per ship (minus: damage)"],
            "count",
            { min: -100, max: 100 },
          ],
          [
            "*/*/results/*/fuel",
            ["Treibstoff (minus: Verlust)", "Fuel (minus: loss)"],
            "count",
            { min: -100, max: 100 },
          ],
          ["*/*/results/*/credits", ["Einnahmen", "Income"], "credits"],
          [
            "*/*/results/*/durationFactor",
            ["Dauer der restlichen Strecke", "Duration of the rest of the way"],
            "factor",
            { min: 0.1, max: 10 },
          ],
          ["*/*/results/*/items/*/*", ["Fundmenge", "Amount found"], "count", { max: 1_000 }],
        ],
      },
    ],
  },
  {
    id: "ships",
    icon: "🚀",
    title: ["Schiffe", "Ships"],
    description: [
      "Klassen, Preise, Betriebskosten, Verschleiß und Verlust",
      "Classes, prices, running costs, wear and loss",
    ],
    groups: [
      {
        id: "classes",
        things: true,
        title: ["Werte der Schiffsklassen", "Values of the ship classes"],
        note: [
          "Gilt für neue Schiffe. Vorhandene übernehmen Schild, Energie und Frachtraum beim nächsten Umbau. Tempo, Sparsamkeit und Abbau gelten sofort.",
          "Applies to new ships. Existing ones take over shield, energy and hold at the next refit. Speed, fuel efficiency and mining apply at once.",
        ],
        source: shipConfig.classes,
        fields: [
          ["*/hull", ["Hülle", "Hull"], "count"],
          ["*/shield", ["Schild", "Shield"], "count"],
          ["*/fuel", ["Tank", "Tank"], "count"],
          ["*/energy", ["Energie", "Energy"], "count"],
          ["*/cargoCapacity", ["Frachtraum in Einheiten", "Hold in units"], "count"],
          ["*/speed", ["Tempo", "Speed"], "points", { min: -90, max: 500 }],
          ["*/economy", ["Sparsamkeit", "Fuel efficiency"], "points", { min: -90, max: 500 }],
          ["*/mining", ["Abbau", "Mining"], "points", { min: -90, max: 500 }],
        ],
      },
      {
        id: "loadouts",
        title: ["Gespeicherte Ausrüstungen", "Saved sets of modules"],
        source: loadoutConfig,
        fields: [["maxPerPlayer", ["Sets je Spieler", "Sets per player"], "count", { max: 500 }]],
      },
      {
        id: "ship-prices",
        title: ["Schiffspreise", "Ship prices"],
        source: shipPrices,
        fields: [["*", ["Kaufpreis", "Price"], "credits"]],
      },
      {
        id: "resale",
        title: ["Verkauf von Gebrauchtem", "Selling used things"],
        source: resaleConfig,
        fields: [
          [
            "share",
            ["Erlös für Schiffe und Module", "Proceeds for ships and modules"],
            "percent",
            above0,
          ],
          ["blueprintShare", ["Erlös für Baupläne", "Proceeds for blueprints"], "percent", above0],
        ],
      },
      {
        id: "repair",
        title: ["Reparaturpreise", "Repair prices"],
        source: repairPrices,
        fields: [
          ["hullPoint", ["Je Punkt Hülle", "Per point of hull"], "credits"],
          ["damagedZone", ["Je beschädigter Bereich", "Per damaged zone"], "credits"],
        ],
      },
      {
        id: "upkeep",
        title: ["Betriebskosten und Verschleiß", "Running costs and wear"],
        note: ["Abgerechnet wird nach jeder Reise.", "Billed after each journey."],
        source: upkeepConfig,
        fields: [
          ["hourlyCredits/*", ["Kosten je Reisestunde", "Costs per hour of travel"], "credits"],
          [
            "hourlyModuleShare",
            ["Zuschlag je Stunde vom Modulpreis", "Extra per hour, as a share of the module price"],
            "percent",
          ],
          [
            "wearPerLightUnit",
            ["Verschleiß in % je Lichteinheit", "Wear in % per light unit"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "unpaidWear",
            ["Zusätzlicher Verschleiß ohne Zahlung", "Extra wear without payment"],
            "points",
            { max: 100 },
          ],
          [
            "slowFrom",
            ["Langsamer ab Verschleiß von", "Slower from wear of"],
            "points",
            { max: 99 },
          ],
          [
            "slowest",
            ["Tempo bei vollem Verschleiß", "Speed at full wear"],
            "percent",
            { min: 0.05 },
          ],
          [
            "maintenanceCredits/*",
            ["Wartung je Prozent Verschleiß", "Maintenance per percent of wear"],
            "credits",
          ],
          ["reportDays", ["Zeitraum der Kostenübersicht", "Period of the cost summary"], "days"],
        ],
      },
      {
        id: "failures",
        title: ["Ausfälle bei Schäden", "Failures of damaged ships"],
        source: failureConfig,
        fields: [
          ["shields", ["Verbleibender Schild", "Remaining shield"], "percent"],
          ["sensors", ["Verbleibende Zielgenauigkeit", "Remaining accuracy"], "percent"],
          [
            "lifeSupportBelow",
            ["Lebenserhaltung gestört unter Hülle von", "Life support fails below hull of"],
            "percent",
          ],
        ],
      },
      {
        id: "loss",
        title: ["Verlust und Ersatz", "Loss and replacement"],
        source: lossConfig,
        fields: [
          [
            "chance/*",
            ["Verlustrisiko nach einer Niederlage", "Risk of loss after a defeat"],
            "percent",
          ],
          [
            "dronesFactor",
            ["Aufschlag bei Kampfdrohnen", "Multiplier for combat drones"],
            "factor",
          ],
          [
            "shieldShare",
            ["Schutz durch Schilde bis zu", "Protection by shields up to"],
            "percent",
          ],
          [
            "fullShield",
            ["Schildpunkte für vollen Schutz", "Shield points for full protection"],
            "count",
          ],
          [
            "damageShare",
            ["Mehr Risiko je beschädigtem Bereich", "More risk per damaged zone"],
            "percent",
          ],
          [
            "beaconFactor",
            ["Restrisiko mit Rettungsbake", "Remaining risk with a rescue beacon"],
            "percent",
          ],
          [
            "rebuildShare",
            ["Wiederherstellung: Anteil vom Neupreis", "Restoration: share of the new price"],
            "percent",
            above0,
          ],
          ["rebuildDays", ["Frist zur Wiederherstellung", "Time for the restoration"], "days"],
          [
            "maxShips",
            ["Eigene Schiffe, höchstens", "Own ships, at most"],
            "count",
            { max: 1_000 },
          ],
        ],
      },
      {
        id: "supplies",
        title: ["Vorräte an Bord", "Supplies aboard"],
        source: supplyConfig,
        fields: [
          ["credits/*", ["Preis an Stationen", "Price at stations"], "credits"],
          ["hullPerKit", ["Hülle je Reparatursatz", "Hull per repair kit"], "count"],
          ["workshopFactor", ["Wirkung mit Bordwerkstatt", "Effect with a workshop"], "factor"],
          ["fuelPerCell", ["Treibstoff je Zelle", "Fuel per cell"], "count"],
          [
            "repairBelow",
            ["Von selbst reparieren unter Hülle von", "Repair by itself below hull of"],
            "percent",
          ],
          [
            "refuelBelow",
            ["Von selbst nachtanken unter Tank von", "Refuel by itself below tank of"],
            "percent",
          ],
          [
            "maxStock",
            ["Vorrat je Art, höchstens", "Stock of each kind, at most"],
            "count",
            { max: 1_000 },
          ],
        ],
      },
      {
        id: "orders",
        title: ["Automatische Schiffsaufträge", "Automatic ship orders"],
        source: orderConfig,
        fields: [
          [
            "maxSteps",
            ["Schritte je Auftrag, höchstens", "Steps per order, at most"],
            "count",
            { max: 100 },
          ],
          [
            "maxQuantity",
            ["Menge je Schritt, höchstens", "Quantity per step, at most"],
            "count",
            { max: 10_000 },
          ],
          [
            "navigationLevel",
            ["Nötige Navigationsstufe", "Required navigation level"],
            "count",
            { min: 0, max: 2 },
          ],
          [
            "retryMinutes/0",
            ["Pause vor dem 2. Versuch", "Pause before the 2nd attempt"],
            "minutes",
          ],
          [
            "retryMinutes/1",
            ["Pause vor dem 3. Versuch", "Pause before the 3rd attempt"],
            "minutes",
          ],
          [
            "retryMinutes/2",
            ["Pause vor dem 4. Versuch", "Pause before the 4th attempt"],
            "minutes",
          ],
          [
            "retryMinutes/3",
            ["Pause vor dem 5. Versuch", "Pause before the 5th attempt"],
            "minutes",
          ],
          [
            "retryMinutes/4",
            ["Pause vor dem 6. Versuch", "Pause before the 6th attempt"],
            "minutes",
          ],
          ["knownPlaces", ["Auswählbare Orte", "Places to choose from"], "count", { max: 1_000 }],
        ],
      },
    ],
  },
  {
    id: "modules",
    icon: "🔧",
    title: ["Module und Qualität", "Modules and quality"],
    description: [
      "Preise und Werte der Ausrüstung, Qualitätsstufen und Baupläne",
      "Prices and values of equipment, qualities and blueprints",
    ],
    groups: [
      {
        id: "modules",
        things: true,
        title: ["Module", "Modules"],
        note: [
          "Feine und meisterhafte Module folgen aus diesen Werten.",
          "Fine and superior modules follow from these values.",
        ],
        source: byId(
          shipModules.filter(({ quality }) => quality !== "fine" && quality !== "superior"),
        ),
        fields: [
          ["*/cost", ["Preis", "Price"], "credits"],
          ["*/stats/speed", ["Tempo", "Speed"], "points", { min: -90, max: 500 }],
          [
            "*/stats/fuelEfficiency",
            ["Sparsamkeit", "Fuel efficiency"],
            "points",
            { min: -90, max: 500 },
          ],
          ["*/stats/energy", ["Energie", "Energy"], "count"],
          ["*/stats/mining", ["Abbautempo", "Mining speed"], "points", { max: 500 }],
          ["*/stats/shield", ["Schild", "Shield"], "count"],
          ["*/stats/cargo", ["Frachtraum", "Hold"], "count"],
          ["*/stats/attack", ["Angriff", "Attack"], "count"],
          ["*/stats/disable", ["Ausfallchance", "Chance to disable"], "points", { max: 100 }],
          [
            "*/stats/navigation",
            ["Navigationsstufe", "Navigation level"],
            "count",
            { min: 1, max: 2 },
          ],
        ],
      },
      {
        id: "module-qualities",
        title: ["Qualitätsstufen", "Qualities"],
        source: moduleQualities,
        fields: [
          ["*/stats", ["Werte im Vergleich zum Standard", "Values compared to standard"], "factor"],
          ["*/cost", ["Preis im Vergleich zum Standard", "Price compared to standard"], "factor"],
        ],
      },
      {
        id: "quality",
        title: ["Chancen und Baupläne", "Chances and blueprints"],
        source: qualityConfig,
        fields: [
          ["fine/*", ["Chance auf feine Qualität", "Chance of fine quality"], "percent"],
          [
            "superior/*",
            ["Chance auf meisterhafte Qualität", "Chance of superior quality"],
            "percent",
          ],
          [
            "materials/*",
            ["Bauplan: Material und Zeit", "Blueprint: materials and time"],
            "factor",
            { min: 0.1 },
          ],
          [
            "blueprintPrice/*",
            ["Preis als Vielfaches des Modulpreises", "Price as a multiple of the module price"],
            "factor",
          ],
          [
            "blueprintReputation/*",
            ["Nötiger Ruf für den Kauf", "Reputation needed to buy"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "missionChance",
            ["Bauplan aus gefährlicher Mission", "Blueprint from a dangerous mission"],
            "percent",
          ],
          ["anomalyChance", ["Bauplan aus einer Anomalie", "Blueprint from an anomaly"], "percent"],
          [
            "found/*",
            [
              "Anteil gefundener Baupläne (Rest: einzigartig)",
              "Share of found blueprints (others: unique)",
            ],
            "percent",
          ],
        ],
      },
    ],
  },
  {
    id: "combat",
    icon: "⚔️",
    title: ["Kampf", "Combat"],
    description: [
      "Überfälle, Gegner, Kampfablauf und Beute",
      "Attacks, enemies, course of a fight and loot",
    ],
    groups: [
      {
        id: "combat",
        title: ["Kampf und Piraten", "Combat and pirates"],
        source: combatConfig,
        fields: [
          [
            "secureWithin",
            ["Gesichert bis Abstand vom Zentrum", "Secured up to this distance from the centre"],
            "percent",
          ],
          [
            "guardedWithin",
            ["Teilweise gesichert bis Abstand", "Partly secured up to this distance"],
            "percent",
          ],
          [
            "attackChance/*",
            ["Angriffsrisiko je 100 Lichteinheiten", "Risk of attack per 100 light units"],
            "percent",
          ],
          [
            "emptyHoldFactor",
            ["Risiko bei leerem Frachtraum", "Risk with an empty hold"],
            "percent",
          ],
          [
            "attackFrom",
            ["Angriff frühestens auf der Strecke bei", "Attack on the way not before"],
            "percent",
          ],
          [
            "attackTo",
            ["Angriff spätestens auf der Strecke bei", "Attack on the way not after"],
            "percent",
          ],
          [
            "raidFactor",
            ["Risiko bei Piratenüberfall im Sektor", "Risk during a pirate raid"],
            "factor",
          ],
          ["warFactor", ["Risiko bei Krieg im Sektor", "Risk during a war"], "factor"],
          [
            "huntedFactor",
            ["Risiko nach einer Jagd auf Piraten", "Risk after a hunt for pirates"],
            "factor",
          ],
          [
            "huntHours",
            ["Dauer der Jagd auf Piraten", "Duration of the hunt for pirates"],
            "hours",
          ],
          [
            "deterrenceFrom",
            ["Abschreckung ab Angriffswert", "Deterrence from attack value"],
            "count",
          ],
          [
            "lowestDeterrence",
            ["Risiko durch Abschreckung mindestens", "Risk with deterrence at least"],
            "percent",
          ],
          ["pirates/*/hull", ["Piraten: Hülle", "Pirates: hull"], "count"],
          ["pirates/*/attack", ["Piraten: Angriff", "Pirates: attack"], "count"],
          ["drones/hull", ["Kampfdrohnen: Hülle", "Combat drones: hull"], "count"],
          ["drones/attack", ["Kampfdrohnen: Angriff", "Combat drones: attack"], "count"],
          ["drones/share", ["Kampfdrohnen: Häufigkeit", "Combat drones: frequency"], "percent"],
          ["enemyTypes/*/share", ["Gegnerart: Häufigkeit", "Kind of enemy: frequency"], "percent"],
          ["enemyTypes/*/hull", ["Gegnerart: Hülle", "Kind of enemy: hull"], "factor", above0],
          ["enemyTypes/*/attack", ["Gegnerart: Angriff", "Kind of enemy: attack"], "factor"],
          [
            "strengthSpread",
            ["Schwankung der Gegnerstärke", "Variation of the enemies' strength"],
            "percent",
            { max: 0.95 },
          ],
          [
            "weaknessFactor",
            ["Angriff mit passender Waffe", "Attack with a suitable weapon"],
            "factor",
          ],
          [
            "resistanceFactor",
            ["Angriff mit unpassender Waffe", "Attack with an unsuitable weapon"],
            "factor",
          ],
          [
            "jammedAim",
            ["Zielgenauigkeit gegen Störschiffe", "Aim against jamming ships"],
            "percent",
          ],
          ["energy/boost", ["Energie je Schildverstärkung", "Energy per shield boost"], "count"],
          ["energy/volley", ["Energie je Salve", "Energy per volley"], "count"],
          ["energy/volleyFactor", ["Angriff einer Salve", "Attack of a volley"], "factor"],
          [
            "energy/regenerationShare",
            ["Energie, die je Runde zurückkommt", "Energy that returns each round"],
            "percent",
          ],
          ["baseAttack/*", ["Angriff ohne Waffenmodul", "Attack without a weapon module"], "count"],
          ["spread", ["Schwankung der Treffer", "Variation of hits"], "percent", { max: 0.95 }],
          ["aimedDamage", ["Schaden bei gezieltem Schuss", "Damage of an aimed shot"], "percent"],
          [
            "disableChance",
            ["Chance, ein System auszuschalten", "Chance to disable a system"],
            "percent",
          ],
          [
            "disabledWeaponsFactor",
            ["Angriff mit ausgefallenen Waffen", "Attack with disabled weapons"],
            "percent",
          ],
          [
            "boostShare",
            ["Wirkung der Schildverstärkung", "Effect of boosting the shield"],
            "percent",
          ],
          ["retreatChance", ["Chance zu entkommen", "Chance to escape"], "percent"],
          [
            "zoneDamageChance",
            ["Chance auf einen beschädigten Bereich", "Chance of a damaged zone"],
            "percent",
          ],
          [
            "damagedBowFactor",
            ["Angriff mit beschädigtem Bug", "Attack with a damaged bow"],
            "percent",
          ],
          [
            "autoRetreatBelow",
            ["Automatischer Rückzug unter Hülle von", "Automatic retreat below hull of"],
            "percent",
          ],
          [
            "criticalHull",
            ["Schwer beschädigt unter Hülle von", "Badly damaged below hull of"],
            "percent",
          ],
          [
            "patrolFrom",
            ["Hilfe der Sicherheitskräfte ab Runde", "Help of security forces from round"],
            "count",
          ],
          ["patrolChance", ["Chance auf Hilfe je Runde", "Chance of help per round"], "percent"],
          [
            "loot/secure/0/quantity",
            ["Beute gesichert: Metallplatten", "Loot secured: metal plates"],
            "count",
          ],
          [
            "loot/guarded/0/quantity",
            ["Beute teilweise gesichert: Metallplatten", "Loot partly secured: metal plates"],
            "count",
          ],
          [
            "loot/dangerous/0/quantity",
            ["Beute gefährlich: Titanlegierung", "Loot dangerous: titanium alloy"],
            "count",
          ],
          [
            "loot/dangerous/1/quantity",
            ["Beute gefährlich: Schaltkreise", "Loot dangerous: circuits"],
            "count",
          ],
          [
            "loot/drones/0/quantity",
            ["Beute Kampfdrohnen: Schaltkreise", "Loot combat drones: circuits"],
            "count",
          ],
          [
            "recoveryCredits",
            ["Gebühr für die Bergung nach Niederlage", "Fee for recovery after a defeat"],
            "credits",
          ],
          [
            "recoveredHullShare",
            ["Hülle nach der Bergung", "Hull after recovery"],
            "percent",
            { min: 0.05 },
          ],
          [
            "historySize",
            ["Kämpfe in der Übersicht", "Fights in the overview"],
            "count",
            { max: 500 },
          ],
        ],
      },
      {
        id: "forecast",
        title: ["Siegchance vor dem Kampf", "Chance of winning before a fight"],
        source: forecastConfig,
        fields: [
          [
            "fights",
            ["Durchgerechnete Kämpfe je Schätzung", "Simulated fights per estimate"],
            "count",
            { min: 10, max: 1_000 },
          ],
          ["tipFrom", ["Tipp ab einer Verbesserung von", "Tip from an improvement of"], "percent"],
        ],
      },
    ],
  },
  {
    id: "exploration",
    icon: "🔭",
    title: ["Erkundung und Bergung", "Exploration and salvage"],
    description: [
      "Erkundungsdaten, Funde, Relikte und treibende Fracht",
      "Survey data, finds, relics and drifting cargo",
    ],
    groups: [
      {
        id: "traits",
        title: ["Besondere Sterne und Planeten", "Special stars and planets"],
        source: traitConfig,
        fields: [
          [
            "pulsar/surveyFactor",
            ["Pulsar: Wert der Daten", "Pulsar: value of the data"],
            "factor",
          ],
          ["giant/gasFactor", ["Sternenwind: Gasabbau", "Stellar wind: gas mining"], "factor"],
          ["darkCloud/share", ["Dunkelwolke: Häufigkeit", "Dark cloud: frequency"], "percent"],
          [
            "darkCloud/attackFactor",
            ["Dunkelwolke: Angriffe durch Piraten", "Dark cloud: attacks by pirates"],
            "factor",
          ],
          ["ringed/share/*", ["Ringplanet: Häufigkeit", "Ringed planet: frequency"], "percent"],
          [
            "ringed/capacityFactor",
            ["Ringplanet: Größe der Vorkommen", "Ringed planet: size of the deposits"],
            "factor",
          ],
          [
            "ringed/baseStorageFactor",
            [
              "Ringplanet: Lager der Basen (bestehende ab dem nächsten Modul)",
              "Ringed planet: storage of bases (existing ones from the next module)",
            ],
            "factor",
          ],
          ["volcanic/share", ["Vulkanwelt: Häufigkeit", "Volcanic world: frequency"], "percent"],
          ["volcanic/oreFactor", ["Vulkanwelt: Erzabbau", "Volcanic world: ore mining"], "factor"],
          [
            "volcanic/baseYieldFactor",
            ["Vulkanwelt: Förderung der Basen", "Volcanic world: yield of bases"],
            "factor",
          ],
          [
            "crystalline/share",
            ["Kristallwelt: Häufigkeit", "Crystal world: frequency"],
            "percent",
          ],
          [
            "crystalline/capacityFactor",
            ["Kristallwelt: Größe der Vorkommen", "Crystal world: size of the deposits"],
            "factor",
          ],
          [
            "crystalline/baseFactoryFactor",
            ["Kristallwelt: Dauer in Fabriken", "Crystal world: time in factories"],
            "percent",
            { min: 0.05, max: 10 },
          ],
          ["living/share", ["Lebenswelt: Häufigkeit", "Living world: frequency"], "percent"],
          [
            "living/artifactFactor",
            ["Lebenswelt: Artefakte an Landezonen", "Living world: artifacts at landing zones"],
            "factor",
          ],
          [
            "living/baseCostFactor",
            ["Lebenswelt: Betriebskosten der Basen", "Living world: running costs of bases"],
            "percent",
            { max: 10 },
          ],
        ],
      },
      {
        id: "bookmarks",
        title: ["Merkliste", "List of systems"],
        source: bookmarkConfig,
        fields: [
          ["maxPerPlayer", ["Einträge je Spieler", "Entries per player"], "count", { max: 5_000 }],
          ["maxNoteLength", ["Zeichen je Notiz", "Characters per note"], "count", { max: 500 }],
        ],
      },
      {
        id: "exploration",
        title: ["Erkundung", "Exploration"],
        source: explorationConfig,
        fields: [
          ["dataCredits/1", ["Erkundungsdaten: einfach", "Survey data: basic"], "credits"],
          [
            "dataCredits/2",
            ["Erkundungsdaten: mit Tiefenscanner", "Survey data: with a deep scanner"],
            "credits",
          ],
          [
            "uninhabitedFactor",
            ["Aufschlag für unbewohnte Systeme", "Multiplier for uninhabited systems"],
            "factor",
          ],
          ["agingDays", ["Daten verlieren Wert über", "Data loses value over"], "days"],
          ["lowestDataShare", ["Restwert alter Daten", "Remaining value of old data"], "percent"],
          [
            "firstDiscoveryCredits",
            ["Prämie für Erstentdeckung", "Reward for a first discovery"],
            "credits",
          ],
          [
            "settlementReputation",
            ["Ruf für gefundene Siedlung", "Reputation for a settlement"],
            "count",
            { max: 1_000 },
          ],
          ["hints/count", ["Hinweise je Station", "Hints per station"], "count", { max: 20 }],
          ["artifactChance", ["Artefakt in einer Anomalie", "Artifact in an anomaly"], "percent"],
          [
            "zoneArtifactChance",
            ["Artefakt an einer Landezone", "Artifact at a landing zone"],
            "percent",
          ],
          [
            "probe/reach",
            ["Reichweite der Sonde in Lichteinheiten", "Reach of a probe in light units"],
            "count",
            { max: 500 },
          ],
          ["relics/chance", ["Relikt in einer Anomalie", "Relic in an anomaly"], "percent"],
          [
            "relics/keys",
            ["Artefakte zum Öffnen eines Relikts", "Artifacts to open a relic"],
            "count",
            { max: 100 },
          ],
          ["relics/credits", ["Belohnung für ein Relikt", "Reward for a relic"], "credits"],
          [
            "finds/orbital-site/*",
            ["Titanerz an orbitaler Einrichtung", "Titanium ore at an orbital site"],
            "count",
            { max: 1_000 },
          ],
          [
            "finds/wreck/*",
            ["Metallplatten im Wrack", "Metal plates in a wreck"],
            "count",
            { max: 1_000 },
          ],
          [
            "finds/anomaly/*",
            ["Kristalle in einer Anomalie", "Crystals in an anomaly"],
            "count",
            { max: 1_000 },
          ],
          [
            "zoneFinds/*/1",
            ["Fund an Landezonen, mindestens", "Finds at landing zones, at least"],
            "count",
            { max: 1_000 },
          ],
          [
            "zoneFinds/*/2",
            ["Fund an Landezonen, höchstens", "Finds at landing zones, at most"],
            "count",
            { max: 1_000 },
          ],
          [
            "logSize",
            ["Einträge im Erkundungslog", "Entries in the survey log"],
            "count",
            { max: 500 },
          ],
        ],
      },
      {
        id: "salvage",
        title: ["Bergung verlorener Fracht", "Salvage of lost cargo"],
        source: salvageConfig,
        fields: [
          [
            "driftShare",
            ["Anteil der Fracht, der treibt", "Share of cargo that drifts"],
            "percent",
          ],
          ["hours/*/protected", ["Nur für den Eigentümer", "Only for the owner"], "hours"],
          ["hours/*/total", ["Bis zum Verfall", "Until it is gone"], "hours"],
          [
            "robustFactor",
            ["Mehr Zeit bei wertvoller Fracht", "More time for valuable cargo"],
            "factor",
            { min: 1 },
          ],
          ["buybackHours", ["Frist zum Rückkauf", "Time to buy it back"], "hours"],
          [
            "rewardShare",
            ["Finderlohn vom üblichen Wert", "Reward as a share of the usual worth"],
            "percent",
          ],
          [
            "collectionHours",
            ["Frist zum Abholen für den Finder", "Time for the finder to collect"],
            "hours",
          ],
        ],
      },
    ],
  },
  {
    id: "resources",
    icon: "⛏️",
    title: ["Rohstoffe und Herstellung", "Resources and crafting"],
    description: [
      "Vorkommen, Abbau, Rezepte und Herstellungszeiten",
      "Deposits, mining, recipes and crafting times",
    ],
    groups: [
      {
        id: "mining",
        title: ["Abbau", "Mining"],
        source: miningConfig,
        fields: [
          [
            "regenerationHours",
            ["Leere Vorkommen sind wieder voll nach", "Empty deposits are full again after"],
            "hours",
          ],
          [
            "moonCapacity",
            ["Größe von Vorkommen auf Monden", "Size of deposits on moons"],
            "percent",
            { min: 0.05 },
          ],
        ],
      },
      {
        id: "deposits",
        things: true,
        title: ["Vorkommen", "Deposits"],
        note: [
          "Laufender Abbau behält seine Werte. Weniger Häufigkeit lässt Vorkommen verschwinden.",
          "Running mining keeps its values. A lower frequency makes deposits disappear.",
        ],
        source: byId(mineableResources),
        fields: [
          ["*/unitsPerHour", ["Abbau je Stunde", "Mined per hour"], "count"],
          [
            "*/averageCapacity",
            ["Größe im Durchschnitt", "Average size"],
            "count",
            { min: 10, max: 1_000_000 },
          ],
          ["*/frequency/core", ["Häufigkeit im Kern", "Frequency in the core"], "percent"],
          [
            "*/frequency/spiral-arm",
            ["Häufigkeit im Spiralarm", "Frequency in a spiral arm"],
            "percent",
          ],
          [
            "*/frequency/cluster",
            ["Häufigkeit im Sternhaufen", "Frequency in a cluster"],
            "percent",
          ],
          [
            "*/frequency/sparse",
            ["Häufigkeit im Randgebiet", "Frequency in sparse regions"],
            "percent",
          ],
        ],
      },
      {
        id: "crafting",
        title: ["Herstellung", "Crafting"],
        source: craftingConfig,
        fields: [
          [
            "maxRuns",
            ["Durchgänge je Auftrag, höchstens", "Runs per job, at most"],
            "count",
            { max: 1_000 },
          ],
          [
            "maxJobs",
            ["Aufträge je Schiff, höchstens", "Jobs per ship, at most"],
            "count",
            { max: 50 },
          ],
          [
            "shipDurationFactor",
            ["Dauer an Bord im Vergleich zur Station", "Duration aboard compared to a station"],
            "factor",
            { min: 0.1 },
          ],
        ],
      },
      {
        id: "recipes",
        things: true,
        title: ["Rezepte", "Recipes"],
        note: ["Laufende Herstellung bleibt unverändert.", "Running jobs stay as they are."],
        source: byId(recipes),
        fields: recipeFields(),
      },
      {
        id: "special-recipes",
        things: true,
        title: ["Einzigartige Baupläne", "Unique blueprints"],
        source: specialRecipes,
        fields: recipeFields().slice(1),
      },
    ],
  },
  {
    id: "economy",
    icon: "📈",
    title: ["Wirtschaft", "Economy"],
    description: [
      "Warenpreise, Produktion, Konjunktur und Krisen der Regionen",
      "Prices of goods, production, business cycle and crises",
    ],
    groups: [
      {
        id: "goods",
        things: true,
        title: ["Waren", "Goods"],
        source: goods,
        fields: [
          ["*/price", ["Durchschnittspreis", "Average price"], "minorUnits"],
          [
            "*/production",
            [
              "Produktion je Stunde vom üblichen Bestand",
              "Production per hour, share of the usual stock",
            ],
            "percent",
          ],
          [
            "*/consumption",
            [
              "Verbrauch je Stunde vom üblichen Bestand",
              "Consumption per hour, share of the usual stock",
            ],
            "percent",
          ],
        ],
      },
      {
        id: "price-limits",
        title: ["Preisgrenzen", "Price limits"],
        source: priceLimits,
        fields: [
          [
            "minimum",
            ["Bei Überfluss mindestens", "With plenty at least"],
            "percent",
            { min: 0.05, max: 1 },
          ],
          [
            "maximum",
            ["Bei Knappheit höchstens", "With scarcity at most"],
            "percent",
            { min: 1, max: 20 },
          ],
        ],
      },
      {
        id: "regions",
        title: ["Regionen und Konjunktur", "Regions and business cycle"],
        source: economyConfig,
        fields: [
          [
            "targetValue",
            ["Wert des üblichen Bestands je Ware", "Worth of the usual stock of each good"],
            "minorUnits",
          ],
          [
            "history/ticks",
            ["Preisverlauf: ein Wert alle", "Price history: one value every"],
            "hours",
            { max: 168 },
          ],
          [
            "history/days",
            ["Preisverlauf reicht zurück", "Price history reaches back"],
            "days",
            { max: 90 },
          ],
          ["minimumTarget", ["Üblicher Bestand mindestens", "Usual stock at least"], "count"],
          ["minimumStock", ["Bestand mindestens", "Stock at least"], "percent", { min: 0.001 }],
          ["maximumStock", ["Bestand höchstens", "Stock at most"], "percent", { min: 1, max: 100 }],
          [
            "drift",
            [
              "Ausgleich durch Fernlieferungen je Stunde",
              "Levelling by distant suppliers per hour",
            ],
            "percent",
          ],
          [
            "regionalSpread",
            ["Unterschied zwischen Regionen", "Difference between regions"],
            "percent",
            { max: 0.95 },
          ],
          [
            "specialityBonus",
            ["Mehr Produktion durch Spezialisierung", "More production by specialisation"],
            "percent",
            { max: 10 },
          ],
          [
            "cycle/minimumTicks",
            ["Konjunkturzyklus mindestens", "Business cycle at least"],
            "hours",
          ],
          ["cycle/maximumTicks", ["Konjunkturzyklus höchstens", "Business cycle at most"], "hours"],
          [
            "cycle/amplitude",
            ["Stärke der Konjunktur", "Strength of the business cycle"],
            "percent",
            { max: 0.95 },
          ],
          [
            "transport/minimumGap",
            ["NPC-Frachter ab Preisunterschied von", "NPC haulers from a price gap of"],
            "factor",
            { min: 1 },
          ],
          [
            "transport/share",
            ["Liefermenge vom üblichen Bestand", "Delivery as a share of the usual stock"],
            "percent",
          ],
          ["transport/ticks", ["Dauer einer Lieferung", "Duration of a delivery"], "hours"],
          ["crisis/chance", ["Krise je Stunde", "Crisis per hour"], "percent"],
          [
            "crisis/maximum",
            ["Krisen je Region, höchstens", "Crises per region, at most"],
            "count",
            { min: 0, max: 5 },
          ],
          ["crisis/minimumTicks", ["Krise dauert mindestens", "Crisis lasts at least"], "hours"],
          ["crisis/maximumTicks", ["Krise dauert höchstens", "Crisis lasts at most"], "hours"],
          ["crisis/shortage", ["Mangel unter Bestand von", "Shortage below stock of"], "percent"],
          [
            "crisis/shortageFactor",
            ["Mehr Krisen je Mangelware", "More crises per scarce good"],
            "percent",
            { max: 10 },
          ],
          [
            "crisis/runningFactor",
            ["Mehr Krisen bei laufender Krise", "More crises during a crisis"],
            "factor",
          ],
          [
            "crisis/neighbourFactor",
            ["Mehr Krisen durch Nachbarn in der Krise", "More crises with troubled neighbours"],
            "factor",
          ],
          [
            "maxCatchUpTicks",
            ["Nach Stillstand höchstens nachholen", "Catch up after a standstill at most"],
            "hours",
            { max: 2_000 },
          ],
          [
            "warmUpTicks",
            ["Vorgeschichte neuer Regionen", "Past of new regions"],
            "hours",
            { max: 720 },
          ],
        ],
      },
      {
        id: "crises",
        title: ["Wirkung der Krisen", "Effects of crises"],
        source: crisisEffects,
        fields: [
          ["strike/**", ["Streik", "Strike"], "percent", { max: 10 }],
          ["energy/**", ["Energiekrise", "Energy crisis"], "percent", { max: 10 }],
          ["water/**", ["Wassermangel", "Water shortage"], "percent", { max: 10 }],
          ["blockade/**", ["Blockade", "Blockade"], "percent", { max: 10 }],
          ["epidemic/**", ["Epidemie", "Epidemic"], "percent", { max: 10 }],
        ],
      },
    ],
  },
  {
    id: "trade",
    icon: "🪙",
    title: ["Handel und Lager", "Trade and storage"],
    description: [
      "Startguthaben, Gebühren, Händlerpreise und Lagerplätze",
      "Starting money, fees, station prices and storage",
    ],
    groups: [
      {
        id: "trade",
        title: ["Handel an Stationen", "Trade at stations"],
        source: tradeConfig,
        fields: [
          [
            "startingBalance",
            ["Startguthaben neuer Spieler", "Starting money of new players"],
            "minorUnits",
          ],
          [
            "saleMarkup",
            ["Aufschlag beim Verkauf durch Stationen", "Markup when stations sell"],
            "factor",
            { min: 1 },
          ],
          [
            "reserveShare",
            ["Reserve, die Stationen behalten", "Reserve that stations keep"],
            "percent",
          ],
          [
            "stationPriceSpread",
            ["Preisunterschied zwischen Stationen", "Price difference between stations"],
            "percent",
            { max: 0.9 },
          ],
          [
            "feeBasisPoints/*",
            ["Gebühr auf Verkäufe zwischen Spielern", "Fee on sales between players"],
            "basisPoints",
          ],
          [
            "adviceDays",
            ["Preisvorschlag: Verkäufe der letzten", "Suggested price: sales of the last"],
            "days",
          ],
          [
            "advice/markup",
            ["Preisvorschlag ohne Stationsangebot", "Suggested price without a station offer"],
            "percent",
            { min: 1, max: 10 },
          ],
          [
            "advice/undercut",
            [
              "Preisvorschlag unter günstigstem Angebot",
              "Suggested price below the cheapest offer",
            ],
            "percent",
            { min: 0.5 },
          ],
        ],
      },
      {
        id: "guide",
        title: ["Belohnungen der Einführung", "Rewards of the introduction"],
        source: guideConfig,
        fields: [
          ["rewards/mine", ["Rohstoffe abbauen", "Mine resources"], "credits"],
          ["rewards/sell", ["Waren verkaufen", "Sell goods"], "credits"],
          ["rewards/module", ["Modul einbauen", "Fit a module"], "credits"],
          ["rewards/travel", ["In ein anderes System fliegen", "Fly to another system"], "credits"],
          ["rewards/scan", ["System scannen", "Scan a system"], "credits"],
        ],
      },
      {
        id: "direct-trade",
        title: ["Direkter Tausch", "Direct trade"],
        source: directTradeConfig,
        fields: [
          ["validMinutes", ["Angebot gilt", "Proposal is valid for"], "minutes"],
          [
            "maxOpenProposals",
            ["Offene Angebote, höchstens", "Open proposals, at most"],
            "count",
            { max: 1_000 },
          ],
          ["historyDays", ["Erledigte Angebote sichtbar", "Closed proposals visible for"], "days"],
          [
            "maxPartners",
            ["Handelspartner in der Liste", "Partners in the list"],
            "count",
            { max: 1_000 },
          ],
        ],
      },
      {
        id: "contracts",
        title: ["Transporte für Mitspieler", "Transports for other players"],
        source: contractConfig,
        fields: [
          [
            "maxActive",
            ["Transporte gleichzeitig, höchstens", "Transports at the same time, at most"],
            "count",
            { max: 1_000 },
          ],
          ["maxDays", ["Längste Frist", "Longest time"], "days"],
          [
            "shown",
            ["Offene Transporte in der Liste", "Open transports in the list"],
            "count",
            { max: 1_000 },
          ],
          ["historyDays", ["Erledigte Transporte sichtbar", "Closed ones visible for"], "days"],
        ],
      },
      {
        id: "trade-book",
        title: ["Handelsbuch", "Trade book"],
        source: tradeBookConfig,
        fields: [
          [
            "shownTrades",
            ["Geschäfte in der Liste", "Trades in the list"],
            "count",
            { max: 1_000 },
          ],
          ["keepDays", ["Geschäfte bleiben gespeichert", "Trades are kept for"], "days"],
          ["noteMinutes", ["Preise neu notieren nach", "Note prices again after"], "minutes"],
        ],
      },
      {
        id: "item-sizes",
        things: true,
        title: ["Größe der Waren", "Size of goods"],
        note: [
          "Eine Frachteinheit fasst 1.000 kg und 1.000 Liter, der knappere Wert zählt. Volle Lager behalten ihre Waren.",
          "A cargo unit holds 1,000 kg and 1,000 litres, the scarcer value counts. Full storages keep their goods.",
        ],
        source: itemSizeConfig,
        fields: sizeFields(),
      },
      {
        id: "module-sizes",
        things: true,
        title: ["Größe der Module", "Size of modules"],
        source: moduleSizeConfig,
        fields: sizeFields(),
      },
      {
        id: "personal-storage",
        title: ["Persönliches Lager", "Personal storage"],
        note: ["Die Startgröße gilt für neue Spieler.", "The first size applies to new players."],
        source: storageConfig,
        fields: [
          ["personalCapacityUnits", ["Startgröße in Einheiten", "First size in units"], "count"],
          ["personalExpansion/units", ["Einheiten je Erweiterung", "Units per expansion"], "count"],
          [
            "personalExpansion/most",
            ["Erweiterungen, höchstens", "Expansions, at most"],
            "count",
            { min: 0, max: 1_000 },
          ],
          [
            "personalExpansion/credits",
            ["Preis der ersten Erweiterung", "Price of the first expansion"],
            "credits",
          ],
        ],
      },
      {
        id: "station-storage",
        title: ["Stationslager", "Station storage"],
        note: [
          "Vorhandene Lager ändern sich bei der nächsten Erweiterung.",
          "Existing storages change with their next expansion.",
        ],
        source: stationStorageConfig,
        fields: [
          ["baseUnits", ["Startgröße in Einheiten", "First size in units"], "count"],
          ["unitsPerExpansion", ["Einheiten je Erweiterung", "Units per expansion"], "count"],
          [
            "maxExpansions",
            ["Erweiterungen, höchstens", "Expansions, at most"],
            "count",
            { min: 0, max: 1_000 },
          ],
          ["openingMinorUnits", ["Preis zum Eröffnen", "Price for opening"], "minorUnits"],
          [
            "expansionMinorUnits",
            ["Preis der ersten Erweiterung", "Price of the first expansion"],
            "minorUnits",
          ],
        ],
      },
    ],
  },
  {
    id: "missions",
    icon: "📜",
    title: ["Missionen", "Missions"],
    description: ["Angebote, Belohnungen und Grenzen", "Offers, rewards and limits"],
    groups: [
      {
        id: "missions",
        title: ["Missionen der Stationen", "Missions of the stations"],
        note: ["Angenommene Missionen bleiben unverändert.", "Accepted missions stay as they are."],
        source: missionConfig,
        fields: [
          ["offersPerStation", ["Angebote je Station", "Offers per station"], "count", { max: 50 }],
          ["windowHours", ["Neue Angebote alle", "New offers every"], "hours", { max: 168 }],
          [
            "maxActive",
            ["Laufende Missionen, höchstens", "Running missions, at most"],
            "count",
            { max: 100 },
          ],
          ["baseCredits", ["Grundlohn", "Basic pay"], "credits"],
          [
            "collectFactor",
            ["Sammeln: Lohn im Vergleich zum Warenwert", "Collecting: pay compared to the worth"],
            "factor",
          ],
          [
            "collectValueCredits/*",
            ["Sammeln: Warenwert", "Collecting: worth of the goods"],
            "credits",
          ],
          [
            "cargoUnits/*",
            ["Transport: Frachteinheiten", "Transport: cargo units"],
            "count",
            { max: 1_000 },
          ],
          [
            "creditsPerCargoUnitAndDistance",
            ["Transport: je Einheit und Lichteinheit", "Transport: per unit and light unit"],
            "rate",
          ],
          [
            "creditsPerExploredDistance",
            ["Erkundung: je Lichteinheit", "Exploration: per light unit"],
            "rate",
          ],
          ["hunt/baseCredits", ["Jagd: Grundlohn", "Hunt: basic pay"], "credits"],
          ["hunt/creditsPerDistance", ["Jagd: je Lichteinheit", "Hunt: per light unit"], "rate"],
          ["escort/baseCredits", ["Geleitschutz: Grundlohn", "Escort: basic pay"], "credits"],
          [
            "escort/creditsPerDistance",
            ["Geleitschutz: je Lichteinheit", "Escort: per light unit"],
            "rate",
          ],
          [
            "trustedRewardFactor",
            ["Lohn für vertraute Spieler", "Pay for trusted players"],
            "factor",
          ],
          [
            "eventRewardFactor",
            ["Lohn bei Krieg oder Überfall", "Pay during a war or raid"],
            "factor",
          ],
          [
            "networkPerType",
            ["Angebote aus der Umgebung je Art", "Offers from nearby per type"],
            "count",
            { max: 100 },
          ],
        ],
      },
      {
        id: "stories",
        title: ["Geschichten der Fraktionen", "Stories of the factions"],
        source: chainConfig,
        fields: [
          ...chainConfig.steps.flatMap((_, index): Field[] => [
            [
              `steps/${index}/rewardFactor`,
              [`Teil ${index + 1}: Belohnung`, `Part ${index + 1}: reward`],
              "factor",
            ],
            [
              `steps/${index}/reputationFrom`,
              [`Teil ${index + 1}: nötiger Ruf`, `Part ${index + 1}: reputation needed`],
              "count",
              { min: -1_000, max: 1_000 },
            ],
          ]),
          [
            "finalReputation",
            ["Zusätzlicher Ruf am Ende", "Extra reputation at the end"],
            "count",
            { max: 1_000 },
          ],
        ],
      },
    ],
  },
  {
    id: "factions",
    icon: "🏛️",
    title: ["Fraktionen und Politik", "Factions and politics"],
    description: [
      "Ruf, Vorteile der Stationen, Kriege und Weltereignisse",
      "Reputation, advantages of stations, wars and world events",
    ],
    groups: [
      {
        id: "reputation",
        title: ["Ruf", "Reputation"],
        source: reputationConfig,
        fields: [
          ["limit", ["Ruf höchstens", "Reputation at most"], "count", { min: 100, max: 1_000 }],
          ["missionCompleted", ["Mission erfüllt", "Mission completed"], "count", { max: 1_000 }],
          [
            "missionCancelled",
            ["Mission abgebrochen", "Mission cancelled"],
            "count",
            { min: -1_000, max: 0 },
          ],
          ["allyShare", ["Wirkung auf Verbündete", "Effect on allies"], "percent", { min: -1 }],
          ["rivalShare", ["Wirkung auf Rivalen", "Effect on rivals"], "percent", { min: -1 }],
          [
            "saleMinorUnitsPerPoint",
            ["Verkaufswert je Rufpunkt", "Sales per point of reputation"],
            "minorUnits",
          ],
          [
            "trustedFrom",
            ["Vertrauen ab Ruf", "Trusted from reputation"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "levels/0/from",
            ["Verbündet ab Ruf", "Allied from reputation"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "levels/1/from",
            ["Freundlich ab Ruf", "Friendly from reputation"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "levels/2/from",
            ["Neutral ab Ruf", "Neutral from reputation"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "levels/3/from",
            ["Unfreundlich ab Ruf", "Unfriendly from reputation"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "levels/0/payFactor",
            ["Preise und Lohn: verbündet", "Prices and pay: allied"],
            "percent",
            { min: 0.1, max: 1.9 },
          ],
          [
            "levels/1/payFactor",
            ["Preise und Lohn: freundlich", "Prices and pay: friendly"],
            "percent",
            { min: 0.1, max: 1.9 },
          ],
          [
            "levels/2/payFactor",
            ["Preise und Lohn: neutral", "Prices and pay: neutral"],
            "percent",
            { min: 0.1, max: 1.9 },
          ],
          [
            "levels/3/payFactor",
            ["Preise und Lohn: unfreundlich", "Prices and pay: unfriendly"],
            "percent",
            { min: 0.1, max: 1.9 },
          ],
          [
            "levels/4/payFactor",
            ["Preise und Lohn: feindlich", "Prices and pay: hostile"],
            "percent",
            { min: 0.1, max: 1.9 },
          ],
        ],
      },
      {
        id: "station-kinds",
        things: true,
        title: ["Vorteile der Stationen", "Advantages of the stations"],
        source: stationKinds,
        fields: [
          ["*/marketFeeFactor", ["Gebühr auf Verkäufe", "Fee on sales"], "percent"],
          [
            "*/surveyFactor",
            ["Preis für Erkundungsdaten", "Price of survey data"],
            "percent",
            { min: 1, max: 10 },
          ],
          [
            "*/craftingTimeFactor",
            ["Dauer der Herstellung", "Duration of crafting"],
            "percent",
            { min: 0.05 },
          ],
          [
            "*/repairFactor",
            ["Preis für Reparaturen", "Price of repairs"],
            "percent",
            { min: 0.05 },
          ],
        ],
      },
      {
        id: "politics",
        title: ["Kriege und Flotten", "Wars and fleets"],
        source: politicsConfig,
        fields: [
          [
            "relations/ally",
            ["Übliche Beziehung: Verbündete", "Usual relation: allies"],
            "count",
            { min: -100, max: 100 },
          ],
          [
            "relations/rival",
            ["Übliche Beziehung: Rivalen", "Usual relation: rivals"],
            "count",
            { min: -100, max: 100 },
          ],
          [
            "relations/drift",
            [
              "Annäherung an die übliche Beziehung je Stunde",
              "Return to the usual relation per hour",
            ],
            "percent",
          ],
          [
            "relations/noise",
            ["Zufällige Änderung je Stunde", "Random change per hour"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "relations/perPoint",
            ["Wirkung je Missionspunkt auf Beziehungen", "Effect per mission point on relations"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "relations/afterWar",
            ["Beziehung nach einem Krieg", "Relation after a war"],
            "count",
            { min: -100, max: 100 },
          ],
          [
            "fleets/*",
            ["Flottenstärke je Stunde", "Fleet strength per hour"],
            "decimal",
            { min: -100, max: 100 },
          ],
          [
            "fleets/perPoint",
            ["Flottenstärke je Missionspunkt", "Fleet strength per mission point"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "fleets/retreatBelow",
            ["Flotte zieht sich zurück unter", "Fleet retreats below"],
            "count",
            { min: 0, max: 100 },
          ],
          [
            "fleets/readyFrom",
            ["Flotte ist wieder bereit ab", "Fleet is ready again from"],
            "count",
            { min: 0, max: 100 },
          ],
          [
            "start/*/*",
            ["Stärke in neuen Sektoren", "Strength in new sectors"],
            "count",
            { min: 0, max: 100 },
          ],
          [
            "war/threshold",
            ["Krieg möglich ab Beziehung von", "War possible from a relation of"],
            "count",
            { min: -100, max: 100 },
          ],
          ["war/chance", ["Kriegsbeginn je Stunde", "Start of a war per hour"], "percent"],
          ["war/reconquest", ["Rückeroberung je Stunde", "Reconquest per hour"], "percent"],
          ["war/goal", ["Krieg: Punkte bis zum Sieg", "War: points for victory"], "count"],
          [
            "war/perStrength",
            ["Krieg: Fortschritt je Flottenstärke", "War: progress per fleet strength"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "war/advantage",
            ["Krieg: Gewicht des Angriffsvorteils", "War: weight of the attacker's advantage"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "war/noise",
            ["Krieg: Zufall je Stunde", "War: chance per hour"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "war/momentum",
            ["Krieg: Schwung der führenden Seite", "War: momentum of the leading side"],
            "decimal",
            { min: 0, max: 10 },
          ],
          [
            "war/perPoint",
            ["Krieg: Fortschritt je Missionspunkt", "War: progress per mission point"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "raid/from",
            ["Überfall ab Piratenstärke", "Raid from pirate strength"],
            "count",
            { min: 0, max: 100 },
          ],
          ["raid/chance", ["Überfall je Stunde", "Raid per hour"], "percent"],
          ["raid/goal", ["Überfall: Punkte zur Abwehr", "Raid: points to stop it"], "count"],
          [
            "raid/perHunter",
            ["Überfall: Fortschritt je Sicherheitsflotte", "Raid: progress per security fleet"],
            "decimal",
            { min: 0, max: 100 },
          ],
          [
            "raid/perVictory",
            ["Überfall: Fortschritt je Sieg", "Raid: progress per victory"],
            "count",
          ],
          ["raid/ticks", ["Überfall dauert höchstens", "Raid lasts at most"], "hours"],
          [
            "raid/afterSuccess",
            ["Piratenstärke nach der Abwehr", "Pirate strength after it was stopped"],
            "count",
            { min: 0, max: 100 },
          ],
          [
            "raid/afterFailure",
            [
              "Piratenstärke nach erfolgreichem Überfall",
              "Pirate strength after a successful raid",
            ],
            "count",
            { min: 0, max: 100 },
          ],
          [
            "raid/damage",
            ["Verlust der Sicherheitskräfte", "Loss of the security forces"],
            "count",
            { min: 0, max: 100 },
          ],
          ["anomaly/chance", ["Anomalie je Stunde", "Anomaly per hour"], "percent"],
          [
            "anomaly/goal",
            ["Anomalie: nötige Untersuchungen", "Anomaly: examinations needed"],
            "count",
          ],
          ["anomaly/ticks", ["Anomalie bleibt", "Anomaly stays for"], "hours"],
          [
            "maxCatchUpTicks",
            ["Nach Stillstand höchstens nachholen", "Catch up after a standstill at most"],
            "hours",
            { max: 2_000 },
          ],
        ],
      },
      {
        id: "incidents",
        title: ["Belohnungen für Weltereignisse", "Rewards for world events"],
        source: incidentConfig,
        fields: [
          ["bonusCredits/*", ["Prämie", "Bonus"], "credits"],
          [
            "bonusReputation",
            ["Zusätzlicher Ruf", "Extra reputation"],
            "count",
            { min: 0, max: 1_000 },
          ],
          [
            "deliveryFactor",
            ["Lohn für Lieferungen vom Warenwert", "Pay for deliveries, compared to the worth"],
            "factor",
          ],
          [
            "aidCredits",
            ["Warenwert, der eine Krise beendet", "Worth of goods that ends a crisis"],
            "credits",
          ],
          ["aidUnits/*", ["Menge der Hilfsgüter", "Quantity of aid"], "count"],
          [
            "researchHours",
            ["Anomalie erneut untersuchen nach", "Examine an anomaly again after"],
            "hours",
          ],
          ["listSize", ["Ereignisse in der Liste", "Events in the list"], "count", { max: 1_000 }],
        ],
      },
      {
        id: "npc-ships",
        title: ["NPC-Schiffe", "NPC ships"],
        source: npcShipConfig,
        fields: [
          ["berths", ["Liegeplätze je System", "Berths per system"], "count", { min: 0, max: 50 }],
          ["busy", ["Belegte Liegeplätze", "Berths in use"], "percent"],
          [
            "usualShare",
            [
              "Schiffe mit typischer Aufgabe der Fraktion",
              "Ships with the usual task of the faction",
            ],
            "percent",
          ],
          ["shortestStayHours", ["Aufenthalt mindestens", "Stay at least"], "hours", { max: 168 }],
          ["longestStayHours", ["Aufenthalt höchstens", "Stay at most"], "hours", { max: 168 }],
        ],
      },
    ],
  },
  {
    id: "bases",
    icon: "🏗️",
    title: ["Planeten und Basen", "Planets and bases"],
    description: [
      "Beanspruchen, Bauen, Förderung, Lager und Verteidigung",
      "Claims, construction, yields, storage and defense",
    ],
    groups: [
      {
        id: "bases",
        title: ["Besitz und Betrieb", "Ownership and operation"],
        source: baseConfig,
        fields: [
          ["planets/*/claimCredits", ["Gebühr zum Beanspruchen", "Fee for a claim"], "credits"],
          [
            "planets/*/unitsPerHour",
            ["Förderung je Anlage und Stunde", "Yield per extractor and hour"],
            "decimal",
            { min: 0.1, max: 10_000 },
          ],
          ["claimSeconds", ["Dauer des Beanspruchens", "Duration of a claim"], "secondsAsMinutes"],
          [
            "moonShare",
            ["Gebühr und Förderung auf Monden", "Fee and yield on moons"],
            "percent",
            { min: 0.05 },
          ],
          ["orbitalSites", ["Bauplätze im Orbit", "Sites in orbit"], "count", { min: 0, max: 10 }],
          [
            "maxModules",
            ["Module je Basis, höchstens", "Modules per base, at most"],
            "count",
            { max: 100 },
          ],
          ["coreStorageUnits", ["Lager der Zentrale", "Storage of the core"], "count"],
          ["storageModuleUnits", ["Lager je Lagermodul", "Storage per storage module"], "count"],
          [
            "extractorHourlyCredits",
            ["Betrieb einer Förderanlage je Stunde", "Running an extractor per hour"],
            "credits",
          ],
          [
            "factoryHourlyCredits",
            ["Betrieb einer Fabrik je Stunde", "Running a factory per hour"],
            "credits",
          ],
        ],
      },
      {
        id: "base-costs",
        things: true,
        title: ["Baukosten der Basen", "Costs of bases"],
        note: ["Laufender Bau bleibt unverändert.", "Running construction stays as it is."],
        source: baseCosts,
        fields: costFields("*"),
      },
      {
        id: "module-costs",
        things: true,
        title: ["Baukosten der Module", "Costs of modules"],
        note: ["Laufender Bau bleibt unverändert.", "Running construction stays as it is."],
        source: moduleCosts,
        fields: costFields("*"),
      },
      {
        id: "base-market",
        title: ["Markt einer Basis", "Market of a base"],
        source: baseMarketConfig,
        fields: [
          ["feeBasisPoints", ["Übliche Gebühr", "Usual fee"], "basisPoints"],
          ["maxFeeBasisPoints", ["Höchste Gebühr", "Highest fee"], "basisPoints"],
        ],
      },
      {
        id: "defense",
        title: ["Überfälle und Verteidigung", "Raids and defense"],
        source: defenseConfig,
        fields: [
          [
            "raidChance/*",
            ["Chance auf einen Überfall je Prüfung", "Chance of a raid per check"],
            "percent",
          ],
          ["checkHours", ["Prüfung auf Überfälle alle", "Check for raids every"], "hours"],
          ["warningHours", ["Vorwarnzeit", "Warning time"], "hours"],
          ["strength/*", ["Stärke der Angreifer", "Strength of the attackers"], "count"],
          ["moduleStrength", ["Mehr Angreifer je Modul", "More attackers per module"], "count"],
          [
            "spread",
            ["Schwankung der Stärke", "Variation of the strength"],
            "percent",
            { max: 0.95 },
          ],
          [
            "lowestShare",
            ["Eingesetzte Stärke mindestens", "Strength used at least"],
            "percent",
            { min: 0.05 },
          ],
          ["lossShare", ["Verlust nach einer Niederlage", "Loss after a defeat"], "percent"],
          ["turretStrength", ["Stärke eines Geschützturms", "Strength of a gun turret"], "count"],
          ["guardStrength", ["Stärke eines Wächters", "Strength of a guard"], "count"],
          [
            "maxGuards",
            ["Wächter je Basis, höchstens", "Guards per base, at most"],
            "count",
            { min: 0, max: 100 },
          ],
          ["guardCredits", ["Preis je Wächter", "Price per guard"], "credits"],
          ["guardDays", ["Wächter bleiben", "Guards stay for"], "days"],
          [
            "protection/credits",
            ["Schutz der Fraktion: Preis", "Protection by a faction: price"],
            "credits",
          ],
          [
            "protection/days",
            ["Schutz der Fraktion: Dauer", "Protection by a faction: duration"],
            "days",
          ],
          [
            "protection/strength",
            ["Schutz der Fraktion: Stärke", "Protection by a faction: strength"],
            "count",
          ],
          [
            "protection/reputation",
            ["Schutz der Fraktion: nötiger Ruf", "Protection by a faction: reputation needed"],
            "count",
            { min: -1_000, max: 1_000 },
          ],
          [
            "protection/raidFactor",
            [
              "Schutz der Fraktion: Risiko eines Überfalls",
              "Protection by a faction: risk of a raid",
            ],
            "percent",
          ],
          [
            "historySize",
            ["Überfälle in der Übersicht", "Raids in the overview"],
            "count",
            { max: 500 },
          ],
        ],
      },
    ],
  },
  {
    id: "research",
    icon: "🔬",
    title: ["Forschung", "Research"],
    description: [
      "Kosten, Dauer und Voraussetzungen der Technologien",
      "Costs, duration and requirements of technologies",
    ],
    groups: [
      {
        id: "research",
        title: ["Eigene Forschung", "Personal research"],
        source: researchConfig,
        fields: [
          [
            "costShare",
            ["Kosten im Vergleich zur Crew", "Costs compared to a crew"],
            "percent",
            { min: 0.01, max: 10 },
          ],
          [
            "focusFactor",
            ["Dauer im Schwerpunkt", "Duration in the focus"],
            "percent",
            { min: 0.05, max: 10 },
          ],
          [
            "otherFactor",
            ["Dauer in anderen Bereichen", "Duration in other fields"],
            "percent",
            { min: 0.05, max: 10 },
          ],
          [
            "milestones/every",
            ["Stufen bis zum nächsten Meilenstein", "Levels up to the next milestone"],
            "count",
            { min: 1, max: 100 },
          ],
          [
            "milestones/craftingJobs",
            [
              "Werkstoffkunde: zusätzliche Aufträge je Meilenstein",
              "Materials science: additional jobs per milestone",
            ],
            "count",
            { max: 100 },
          ],
          [
            "milestones/craftingRuns",
            [
              "Präzisionsfertigung: zusätzliche Durchläufe je Meilenstein",
              "Precision manufacturing: additional runs per milestone",
            ],
            "count",
            { max: 100 },
          ],
          [
            "milestones/baseModules",
            [
              "Bautechnik: zusätzliche Module je Basis und Meilenstein",
              "Construction: additional modules per base and milestone",
            ],
            "count",
            { max: 20 },
          ],
          [
            "milestones/orbitalSites",
            [
              "Geologie: zusätzliche Bauplätze im Orbit je Meilenstein",
              "Geology: additional sites in orbit per milestone",
            ],
            "count",
            { max: 10 },
          ],
          [
            "milestones/bareMining",
            [
              "Abbautechnik: Tempo ohne passendes Modul je Meilenstein",
              "Mining technology: speed without a matching module per milestone",
            ],
            "percent",
          ],
        ],
      },
      {
        id: "technologies",
        things: true,
        title: ["Technologien der Crews", "Technologies of crews"],
        note: [
          "Stufe n kostet das n-Fache. Laufende Forschung bleibt unverändert.",
          "Level n costs n times as much. Running research stays as it is.",
        ],
        source: technologies,
        fields: [
          ...costFields("*/cost"),
          ["*/requires/*", ["Nötige Stufe von", "Required level of"], "count", { max: 100 }],
        ],
      },
      {
        id: "personal-technologies",
        things: true,
        title: ["Technologien nur für Spieler", "Technologies only for players"],
        source: {
          precision: personalTechnologies.precision,
          cartography: personalTechnologies.cartography,
        },
        fields: costFields("*/cost"),
      },
      {
        id: "personal-requirements",
        title: ["Voraussetzungen eigener Forschung", "Requirements of personal research"],
        source: Object.fromEntries(
          Object.entries(personalTechnologies).map(([id, { requires }]) => [id, requires]),
        ),
        fields: [["*/*", ["Nötige Stufe von", "Required level of"], "count", { max: 100 }]],
      },
    ],
  },
  {
    id: "crews",
    icon: "👥",
    title: ["Crews", "Crews"],
    description: [
      "Lager, Personal, Projekte, Flotten und Einsätze",
      "Storage, staff, projects, fleets and operations",
    ],
    groups: [
      {
        id: "crews",
        title: ["Crew und Lager", "Crew and storage"],
        source: crewConfig,
        fields: [
          [
            "storage/startUnits",
            ["Lager: Startgröße in Einheiten", "Storage: first size in units"],
            "count",
          ],
          [
            "storage/stepUnits",
            ["Lager: Einheiten je Erweiterung", "Storage: units per expansion"],
            "count",
          ],
          ["storage/maxUnits", ["Lager: höchstens", "Storage: at most"], "count"],
          [
            "storage/stepCostMinorUnits",
            ["Lager: Preis der ersten Erweiterung", "Storage: price of the first expansion"],
            "minorUnits",
          ],
          [
            "limitWindowMs",
            ["Zeitraum für Auszahlungsgrenzen", "Period of withdrawal limits"],
            "msAsHours",
          ],
          [
            "actionLogMs",
            ["Protokoll bleibt", "Log is kept for"],
            "msAsDays",
            { min: 30 * 86_400_000 },
          ],
          [
            "maxPositions",
            ["Ränge und Rollen, höchstens", "Ranks and roles, at most"],
            "count",
            { max: 200 },
          ],
          [
            "maxPinned",
            ["Angeheftete Nachrichten, höchstens", "Pinned messages, at most"],
            "count",
            { max: 200 },
          ],
          [
            "directorySize",
            ["Crews im Verzeichnis", "Crews in the directory"],
            "count",
            { max: 500 },
          ],
          ["logSize", ["Einträge im Protokoll", "Entries in the log"], "count", { max: 1_000 }],
        ],
      },
      {
        id: "crew-ships",
        title: ["Crew-Schiffe", "Crew ships"],
        source: crewShipConfig,
        fields: [
          [
            "maxShips",
            ["Schiffe je Crew, höchstens", "Ships per crew, at most"],
            "count",
            { max: 1_000 },
          ],
          [
            "maxControlled",
            ["Gesteuerte Schiffe je Mitglied, höchstens", "Ships controlled per member, at most"],
            "count",
            { max: 1_000 },
          ],
        ],
      },
      {
        id: "development",
        title: ["Personal und Entwicklung", "Staff and development"],
        source: developmentConfig,
        fields: [
          [
            "technologyBonus",
            ["Wirkung je Forschungsstufe", "Effect per research level"],
            "percent",
          ],
          ["staffBonus", ["Wirkung je Angestelltem", "Effect per employee"], "percent"],
          [
            "maxStaffPerPlace",
            ["Angestellte je Beruf und Ort, höchstens", "Employees per role and place, at most"],
            "count",
            { max: 100 },
          ],
          [
            "maxStaff",
            ["Angestellte je Crew, höchstens", "Employees per crew, at most"],
            "count",
            { max: 1_000 },
          ],
          ["staff/*/hireCredits", ["Kosten der Einstellung", "Costs of hiring"], "credits"],
          ["staff/*/hourlyCredits", ["Gehalt je Stunde", "Salary per hour"], "credits"],
          [
            "hangarShips",
            ["Raumdock: weitere Schiffe", "Hangar: more ships"],
            "count",
            { max: 1_000 },
          ],
          [
            "academyStaff",
            ["Akademie: weitere Angestellte", "Academy: more employees"],
            "count",
            { max: 1_000 },
          ],
          [
            "depotUnits",
            ["Zentraldepot: weitere Lagereinheiten", "Depot: more storage units"],
            "count",
          ],
          [
            "instituteBonus",
            ["Forschungsinstitut: schnellere Forschung", "Institute: faster research"],
            "percent",
          ],
          [
            "warningHours",
            ["Warnung, wenn das Geld nur reicht für", "Warning if the money only lasts for"],
            "hours",
          ],
          ["highExpense/credits", ["Hohe Ausgabe ab", "High expense from"], "credits"],
          [
            "highExpense/share",
            ["Hohe Ausgabe ab Anteil der Kasse", "High expense from this share of the treasury"],
            "percent",
          ],
        ],
      },
      {
        id: "projects",
        things: true,
        title: ["Großprojekte", "Projects"],
        note: ["Stufe n kostet das n-Fache.", "Level n costs n times as much."],
        source: projectCosts,
        fields: costFields("*"),
      },
      {
        id: "operations",
        title: ["Flotten und Expeditionen", "Fleets and expeditions"],
        note: ["Gilt für neue Einsätze.", "Applies to new operations."],
        source: operationConfig,
        fields: [
          [
            "maxFleets",
            ["Flotten je Crew, höchstens", "Fleets per crew, at most"],
            "count",
            { max: 100 },
          ],
          [
            "maxFleetShips",
            ["Schiffe je Flotte, höchstens", "Ships per fleet, at most"],
            "count",
            { max: 100 },
          ],
          ["siteHours/*", ["Dauer am Ziel", "Time at the destination"], "hours"],
          ["maxTravelHours", ["Flugzeit höchstens", "Travel time at most"], "hours"],
          ["fuelCredits", ["Kosten je Einheit Treibstoff", "Costs per unit of fuel"], "credits"],
          ["supplyCredits", ["Vorräte je Schiff", "Supplies per ship"], "credits"],
          [
            "memberBonus",
            ["Mehr Stärke je Teilnehmer", "More strength per participant"],
            "percent",
          ],
          [
            "maxMemberBonus",
            ["Mehr Stärke höchstens", "More strength at most"],
            "percent",
            { max: 10 },
          ],
          ["activeHours", ["Mitglied zählt als aktiv", "Member counts as active for"], "hours"],
          [
            "requiredStrength/*",
            ["Stärke für beste Erfolgschance", "Strength for the best chance"],
            "count",
          ],
          ["chance/*", ["Erfolgschance", "Chance of success"], "percent"],
          ["failureShare", ["Ertrag trotz Misserfolg", "Yield in spite of failure"], "percent"],
          ["classShare/*", ["Gewicht eines Schiffs", "Weight of a ship"], "count", { max: 100 }],
          [
            "scannerBonus",
            ["Mehr Funde mit Tiefenscanner", "More finds with a deep scanner"],
            "percent",
            { max: 10 },
          ],
          ["damage/*", ["Verlust an Hülle, höchstens", "Loss of hull, at most"], "percent"],
          ["fightDamage", ["Schaden bei Kampfeinsätzen", "Damage in strikes"], "factor"],
          ["successDamage", ["Schaden bei Erfolg", "Damage with success"], "percent"],
          [
            "lowestHull",
            ["Hülle bleibt mindestens", "Hull remains at least"],
            "percent",
            { min: 0.01 },
          ],
          ["artifactChance", ["Chance auf ein Artefakt", "Chance of an artifact"], "percent"],
          [
            "finds/expedition/secure/*",
            ["Expedition gesichert: Funde", "Expedition secured: finds"],
            "count",
          ],
          [
            "finds/expedition/guarded/*",
            ["Expedition teilweise gesichert: Funde", "Expedition partly secured: finds"],
            "count",
          ],
          [
            "finds/expedition/dangerous/*",
            ["Expedition gefährlich: Funde", "Expedition dangerous: finds"],
            "count",
          ],
          [
            "finds/strike/guarded/*",
            ["Kampfeinsatz teilweise gesichert: Beute", "Strike partly secured: loot"],
            "count",
          ],
          [
            "finds/strike/dangerous/*",
            ["Kampfeinsatz gefährlich: Beute", "Strike dangerous: loot"],
            "count",
          ],
          [
            "bountyCredits/*",
            ["Prämie je Schiff für Kampfeinsätze", "Bounty per ship for strikes"],
            "credits",
          ],
          [
            "historySize",
            ["Einsätze in der Übersicht", "Operations in the overview"],
            "count",
            { max: 500 },
          ],
        ],
      },
      {
        id: "planning",
        title: ["Aufgaben, Termine und Abstimmungen", "Tasks, dates and polls"],
        source: planningConfig,
        fields: [
          ["reminderMs", ["Erinnerung vor einem Termin", "Reminder before a date"], "msAsMinutes"],
          [
            "keepMs",
            ["Erledigtes verschwindet nach", "Finished entries disappear after"],
            "msAsDays",
          ],
          ["maxAheadMs", ["Termine höchstens im Voraus", "Dates at most ahead"], "msAsDays"],
          ["minPollMs", ["Abstimmung dauert mindestens", "Poll lasts at least"], "msAsMinutes"],
          ["maxPollMs", ["Abstimmung dauert höchstens", "Poll lasts at most"], "msAsDays"],
          ["maxDeputyMs", ["Vertretung dauert höchstens", "Deputy acts at most for"], "msAsDays"],
          [
            "maxTasks",
            ["Aufgaben je Mitglied, höchstens", "Tasks per member, at most"],
            "count",
            { max: 1_000 },
          ],
          [
            "maxEvents",
            ["Termine je Mitglied, höchstens", "Dates per member, at most"],
            "count",
            { max: 1_000 },
          ],
          [
            "maxOpenPolls",
            ["Offene Abstimmungen je Mitglied", "Open polls per member"],
            "count",
            { max: 1_000 },
          ],
        ],
      },
    ],
  },
  {
    id: "social",
    icon: "💬",
    title: ["Chat und Gemeinschaft", "Chat and community"],
    description: [
      "Aufbewahrung von Nachrichten, Spamschutz und Meldungen",
      "Lifetime of messages, protection against spam and reports",
    ],
    groups: [
      {
        id: "chat",
        title: ["Chat", "Chat"],
        source: socialConfig,
        fields: [
          ["globalMessageMs", ["Globaler Chat bleibt", "Global chat is kept for"], "msAsHours"],
          ["crewMessageMs", ["Crew-Chat bleibt", "Crew chat is kept for"], "msAsHours"],
          [
            "privateMessageMs",
            ["Ungelesene Nachrichten bleiben", "Unread messages are kept for"],
            "msAsHours",
          ],
          [
            "readMessageMs",
            ["Gelesene Nachrichten bleiben", "Read messages are kept for"],
            "msAsHours",
          ],
          [
            "maxMessageLength",
            ["Zeichen je Nachricht, höchstens", "Characters per message, at most"],
            "count",
            { max: 500 },
          ],
          [
            "spamLimit",
            ["Nachrichten im Zeitraum, höchstens", "Messages within the period, at most"],
            "count",
            { max: 1_000 },
          ],
          [
            "spamWindowMs",
            ["Zeitraum für den Spamschutz", "Period of the spam protection"],
            "msAsSeconds",
          ],
          [
            "onlineMs",
            ["Gilt als online nach letzter Aktivität", "Counts as online after the last activity"],
            "msAsMinutes",
            { min: 6 * 60_000 },
          ],
          ["pageSize", ["Nachrichten je Seite", "Messages per page"], "count", { max: 500 }],
          [
            "playersPerPage",
            ["Spieler je Seite der Liste", "Players per page of the list"],
            "count",
            { min: 5, max: 200 },
          ],
        ],
      },
      {
        id: "achievements",
        title: ["Erfolge und Bestenlisten", "Achievements and leaderboards"],
        note: [
          "Bereits erreichte Stufen behalten Spieler auch nach einer Änderung.",
          "Players keep the tiers they have reached, also after a change.",
        ],
        source: achievementConfig,
        fields: [
          ...deedFields([
            ["scans", ["Systeme gescannt", "Systems scanned"]],
            ["discoveries", ["Erstentdeckungen", "First discoveries"]],
            ["trips", ["Reisen beendet", "Journeys completed"]],
            ["missions", ["Missionen erfüllt", "Missions completed"]],
            ["victories", ["Kämpfe gewonnen", "Fights won"]],
            ["mined", ["Rohstoffe gefördert", "Resources mined"]],
            ["crafted", ["Gegenstände hergestellt", "Items crafted"]],
            ["sales", ["Verkäufe in Credits", "Sales in credits"]],
            ["help", ["Bei Ereignissen geholfen", "Events helped with"]],
          ]),
          [
            "places",
            ["Plätze je Bestenliste", "Places per leaderboard"],
            "count",
            { min: 3, max: 100 },
          ],
          [
            "weekDays",
            ["Zeitraum der aktuellen Liste", "Period of the current list"],
            "days",
            { min: 1 },
          ],
        ],
      },
      {
        id: "news",
        title: ["Galaxienachrichten", "Galaxy news"],
        source: newsConfig,
        fields: [
          ["days", ["Zeitraum", "Period"], "days", { min: 1, max: 90 }],
          ["entries", ["Meldungen, höchstens", "Entries, at most"], "count", { min: 5, max: 200 }],
        ],
      },
      {
        id: "alerts",
        title: ["Meldungen per Browser und E-Mail", "Messages by browser and email"],
        source: alertConfig,
        fields: [
          [
            "mailDelayMinutes",
            ["E-Mail frühestens nach", "Email after, at the earliest"],
            "minutes",
            { min: 0, max: 1_440 },
          ],
          [
            "mailPauseMinutes",
            ["Abstand zwischen zwei E-Mails", "Time between two emails"],
            "minutes",
            { min: 5, max: 10_080 },
          ],
          [
            "lines",
            ["Genannte Ereignisse je Nachricht", "Events named in a message"],
            "count",
            { min: 1, max: 50 },
          ],
          ["devices", ["Browser je Spieler", "Browsers per player"], "count", { min: 1, max: 50 }],
        ],
      },
      {
        id: "moderation",
        title: ["Meldungen und Verwaltung", "Reports and administration"],
        source: adminConfig,
        fields: [
          [
            "reportsPerDay",
            ["Meldungen je Spieler und Tag", "Reports per player and day"],
            "count",
            { max: 1_000 },
          ],
          [
            "feedbackPerDay",
            ["Rückmeldungen je Spieler und Tag", "Feedback per player and day"],
            "count",
            { max: 1_000 },
          ],
          [
            "pageSize",
            ["Einträge je Liste in der Verwaltung", "Entries per list in the administration"],
            "count",
            { min: 10, max: 500 },
          ],
        ],
      },
    ],
  },
  {
    id: "server",
    icon: "🖥️",
    title: ["Server und Fristen", "Server and periods"],
    description: [
      "Registrierung, Aufbewahrung von Daten und Prüfabstände",
      "Registration, lifetime of data and intervals",
    ],
    groups: [
      {
        id: "registration",
        title: ["Registrierung", "Registration"],
        note: [
          "Mit 0 kommen neue Spieler nur noch über eine Einladung herein.",
          "With 0, new players can only join through an invitation.",
        ],
        source: registrationConfig,
        fields: [
          [
            "newAccountsPerDay",
            ["Neue Konten innerhalb von 24 Stunden", "New accounts within 24 hours"],
            "count",
            { min: 0, max: 10_000 },
          ],
        ],
      },
      {
        id: "retention",
        title: ["Aufbewahrung", "Lifetime of data"],
        source: retentionConfig,
        fields: [
          ["credentialDays", ["Abgelaufene Zugangsdaten", "Expired credentials"], "days"],
          ["notificationDays/*", ["Benachrichtigungen", "Notifications"], "days"],
          ["otherNotificationDays", ["Übrige Benachrichtigungen", "Other notifications"], "days"],
          ["closedReportDays", ["Erledigte Meldungen", "Closed reports"], "days"],
          ["closedFeedbackDays", ["Erledigte Rückmeldungen", "Answered feedback"], "days"],
          ["failedWorkDays", ["Gescheiterte Arbeit", "Failed work"], "days"],
        ],
      },
      {
        id: "deletion",
        title: ["Kontolöschung", "Deletion of accounts"],
        note: ["Gilt für neue Anträge.", "Applies to new requests."],
        source: deletionConfig,
        fields: [["waitDays", ["Wartefrist", "Waiting period"], "days"]],
      },
      {
        id: "due-work",
        title: ["Wiederholung nach Fehlern", "Attempts after errors"],
        source: dueWorkConfig,
        fields: [
          ["firstRetrySeconds", ["Erste Wiederholung nach", "First repeat after"], "seconds"],
          ["longestRetrySeconds", ["Längste Pause", "Longest pause"], "seconds"],
          ["attempts", ["Versuche", "Attempts"], "count", { max: 100 }],
        ],
      },
      {
        id: "sweeps",
        title: ["Prüfabstände", "Intervals"],
        note: [
          "So oft erledigt der Server fällige Arbeit. Kurze Abstände belasten ihn stärker.",
          "How often the server does due work. Short intervals put more load on it.",
        ],
        source: {
          travel: travelConfig,
          mining: miningConfig,
          crafting: craftingConfig,
          research: researchConfig,
          bases: baseConfig,
          defense: defenseConfig,
          economy: economyConfig,
          politics: politicsConfig,
          chat: socialConfig,
          achievements: achievementConfig,
          alerts: alertConfig,
          crews: crewConfig,
          crewShips: crewShipConfig,
          upkeep: upkeepConfig,
          supplies: supplyConfig,
          orders: orderConfig,
          operations: operationConfig,
          loss: lossConfig,
          salvage: salvageConfig,
          development: developmentConfig,
          planning: planningConfig,
          deletion: deletionConfig,
          retention: retentionConfig,
        },
        fields: [
          ["travel/arrivalSweepMs", ["Ankünfte", "Arrivals"], "msAsSeconds", { min: 1_000 }],
          ...sweeps([
            ["mining", ["Abbau", "Mining"]],
            ["crafting", ["Herstellung", "Crafting"]],
            ["research", ["Forschung", "Research"]],
            ["bases", ["Basen", "Bases"]],
            ["defense", ["Überfälle auf Basen", "Raids on bases"]],
            ["economy", ["Regionalwirtschaft", "Regional economy"]],
            ["politics", ["Politik", "Politics"]],
            ["chat", ["Alte Nachrichten", "Old messages"]],
            ["achievements", ["Erfolge", "Achievements"]],
            ["alerts", ["Browser- und E-Mail-Meldungen", "Browser and email messages"]],
            ["crews", ["Crew-Protokolle", "Logs of crews"]],
            ["crewShips", ["Crew-Schiffe", "Crew ships"]],
            ["upkeep", ["Betriebskosten", "Running costs"]],
            ["supplies", ["Vorräte der Flotten", "Supplies of fleets"]],
            ["orders", ["Schiffsaufträge und Routen", "Ship orders and routes"]],
            ["operations", ["Einsätze der Crews", "Operations of crews"]],
            ["loss", ["Verlorene Schiffe", "Lost ships"]],
            ["salvage", ["Treibende Fracht", "Drifting cargo"]],
            ["development", ["Personal und Projekte", "Staff and projects"]],
            ["planning", ["Termine und Abstimmungen", "Dates and polls"]],
            ["deletion", ["Kontolöschung", "Deletion of accounts"]],
            ["retention", ["Alte Daten", "Old data"]],
          ]),
        ],
      },
    ],
  },
];

function costFields(path: string): Field[] {
  return [
    [`${path}/credits`, ["Kosten", "Costs"], "credits"],
    [`${path}/materials/*`, ["Material", "Materials"], "count", { max: 10_000 }],
    [`${path}/seconds`, ["Dauer", "Duration"], "secondsAsMinutes"],
  ];
}

function sizeFields(): Field[] {
  return [
    ["*/kilograms", ["Gewicht", "Weight"], "kilograms"],
    ["*/litres", ["Rauminhalt", "Volume"], "litres"],
  ];
}

/** The three tiers of every achievement. */
function deedFields(entries: ReadonlyArray<readonly [string, Words]>): Field[] {
  return entries.flatMap(([id, [german, english]]) =>
    [0, 1, 2].map((tier): Field => [
      `tiers/${id}/${tier}`,
      [`${german}: Stufe ${tier + 1}`, `${english}: tier ${tier + 1}`],
      "count",
      { min: 1, max: 100_000_000 },
    ]),
  );
}

function recipeFields(): Field[] {
  return [
    ["*/output", ["Ergebnis je Durchgang", "Output per run"], "count", { max: 1_000 }],
    ["*/materials/*", ["Material", "Materials"], "count", { max: 10_000 }],
    ["*/seconds", ["Dauer", "Duration"], "seconds"],
  ];
}

function sweeps(entries: ReadonlyArray<readonly [string, Words]>): Field[] {
  return entries.map(([id, label]) => [`${id}/sweepMs`, label, "msAsSeconds", { min: 1_000 }]);
}

/** The first number of each pair must not exceed the second one. */
const storyFinds = Object.entries(storyConfig as Readonly<Record<string, Story>>).flatMap(
  ([kind, story]) =>
    Object.entries(story).flatMap(([choice, { results }]) =>
      Object.entries(results).flatMap(([result, { items = {} }]) =>
        Object.keys(items).map((itemId) => {
          const path = `stories/${kind}/${choice}/results/${result}/items/${itemId}`;
          return [path + "/min", path + "/max"] as const;
        }),
      ),
    ),
);

export const ascending: ReadonlyArray<readonly [lower: string, higher: string]> = [
  ...Object.keys(achievementConfig.tiers).flatMap((id) => [
    [`achievements/tiers/${id}/0`, `achievements/tiers/${id}/1`] as const,
    [`achievements/tiers/${id}/1`, `achievements/tiers/${id}/2`] as const,
  ]),
  ...storyFinds,
  ["travel/speedFactors/1", "travel/speedFactors/2"],
  ["events/from", "events/to"],
  ["events/cargo/min", "events/cargo/max"],
  ["events/hazardDamage/min", "events/hazardDamage/max"],
  ["events/wreck/0/min", "events/wreck/0/max"],
  ["events/wreck/1/min", "events/wreck/1/max"],
  ["events/anomaly/0/min", "events/anomaly/0/max"],
  ["combat/secureWithin", "combat/guardedWithin"],
  ["combat/attackFrom", "combat/attackTo"],
  ["exploration/finds/orbital-site/min", "exploration/finds/orbital-site/max"],
  ["exploration/finds/wreck/min", "exploration/finds/wreck/max"],
  ["exploration/finds/anomaly/min", "exploration/finds/anomaly/max"],
  ...["rock", "crater", "dust", "sand", "ice", "snow", "vegetation"].map(
    (zone) => [`exploration/zoneFinds/${zone}/1`, `exploration/zoneFinds/${zone}/2`] as const,
  ),
  ["exploration/dataCredits/1", "exploration/dataCredits/2"],
  ...Object.keys(salvageConfig.hours).map(
    (danger) => [`salvage/hours/${danger}/protected`, `salvage/hours/${danger}/total`] as const,
  ),
  ["regions/minimumStock", "regions/maximumStock"],
  ["regions/cycle/minimumTicks", "regions/cycle/maximumTicks"],
  ["regions/crisis/minimumTicks", "regions/crisis/maximumTicks"],
  ["missions/collectValueCredits/min", "missions/collectValueCredits/max"],
  ["missions/cargoUnits/min", "missions/cargoUnits/max"],
  ["reputation/levels/1/from", "reputation/levels/0/from"],
  ["reputation/levels/2/from", "reputation/levels/1/from"],
  ["reputation/levels/3/from", "reputation/levels/2/from"],
  ["politics/fleets/retreatBelow", "politics/fleets/readyFrom"],
  ["politics/start/security/min", "politics/start/security/max"],
  ["politics/start/pirates/min", "politics/start/pirates/max"],
  ["incidents/aidUnits/minimum", "incidents/aidUnits/maximum"],
  ["npc-ships/shortestStayHours", "npc-ships/longestStayHours"],
  ["base-market/feeBasisPoints", "base-market/maxFeeBasisPoints"],
  ["crews/storage/startUnits", "crews/storage/maxUnits"],
  ["operations/chance/lowest", "operations/chance/base"],
  ["operations/chance/base", "operations/chance/highest"],
  ["planning/minPollMs", "planning/maxPollMs"],
  ["due-work/firstRetrySeconds", "due-work/longestRetrySeconds"],
];

/** Without an effect, or zeros with a meaning of their own like basic equipment. */
export const hidden: readonly string[] = [
  "quality/blueprintPrice/unique",
  "quality/blueprintReputation/unique",
  "operations/siteHours/defense",
  "modules/mining-laser/cost",
  "modules/gas-collector/cost",
  // Nobody can land there.
  "exploration/zoneFinds/water/1",
  "exploration/zoneFinds/water/2",
  "exploration/zoneFinds/cloud/1",
  "exploration/zoneFinds/cloud/2",
];

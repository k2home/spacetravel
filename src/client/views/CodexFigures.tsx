import type { ReactNode } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import type { GuideTopicId } from "../content/guide.js";
import { shipClassName } from "./shipClasses.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

export type CodexData = ApiResponses["/api/codex"];

function Table({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="codex-table">
      <table>
        <thead>
          <tr>
            {head.map((cell) => (
              <th key={cell} scope="col">
                {cell}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              {row.map((cell, column) => (
                <td key={column}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** The numbers behind a topic, straight from the rules of the server. */
export function CodexFigures({ topic, data }: { topic: GuideTopicId; data: CodexData }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const number = (value: number) => value.toLocaleString(language);
  const credits = (value: number) => `${number(value)} Credits`;
  const facts = (rows: ReactNode[][]) => <Table head={[t("Regel"), t("Wert")]} rows={rows} />;

  if (topic === "ships") {
    const signed = (percent: number) => (percent > 0 ? "+" : "") + number(percent) + " %";
    return (
      <Table
        head={[
          t("Klasse"),
          t("Preis"),
          t("Hülle"),
          t("Schilde"),
          t("Fracht"),
          t("Tank"),
          t("Tempo"),
          t("Sparsamkeit"),
          t("Abbau"),
          t("Zusatz- und Waffenplätze"),
          t("Angriff"),
          t("Betrieb je Stunde"),
        ]}
        rows={data.ships.map((ship) => [
          t(shipClassName(ship.class)),
          number(ship.price),
          ship.hull,
          ship.shield,
          ship.cargo,
          ship.fuel,
          signed(ship.speedPercent),
          signed(ship.economyPercent),
          signed(ship.miningPercent),
          `${ship.slots.filter((slot) => slot.startsWith("utility")).length} + ${ship.slots.filter((slot) => slot.startsWith("weapon")).length}`,
          ship.attack,
          number(ship.hourlyCredits),
        ])}
      />
    );
  }
  if (topic === "navigation") {
    const { travel, exploration } = data;
    return facts([
      [t("Geschwindigkeit ohne Antriebsmodul, Entfernung je Stunde"), number(travel.speed)],
      [t("Treibstoff je 100 Entfernung"), number(travel.fuelPer100)],
      [t("Treibstoffpreis je Einheit"), credits(travel.fuelPrice)],
      [t("Grundgebühr für den Notruf"), credits(travel.emergencyCall)],
      [t("Ziele je Route"), travel.maxStops],
      [t("Daten eines einfachen Scans"), credits(exploration.scanCredits)],
      [t("Daten eines Tiefenscans"), credits(exploration.deepScanCredits)],
      [t("Daten unbewohnter Systeme"), `× ${number(exploration.uninhabitedFactor)}`],
      [t("Prämie für die Erstentdeckung"), credits(exploration.firstDiscovery)],
      [t("Pulsar: Wert der Daten"), `× ${number(exploration.traits.pulsar)}`],
      [t("Riesenstern: Gasabbau"), `× ${number(exploration.traits.giant)}`],
      [t("Dunkelwolke: Angriffe durch Piraten"), `× ${number(exploration.traits["dark-cloud"])}`],
      [t("Ringplanet: Größe der Vorkommen"), `× ${number(exploration.traits.ringed)}`],
      [t("Vulkanwelt: Erzabbau"), `× ${number(exploration.traits.volcanic)}`],
      [
        t("Kristallwelt: Größe der Kristallvorkommen"),
        `× ${number(exploration.traits.crystalline)}`,
      ],
      [t("Lebenswelt: Artefakte an Landestellen"), `× ${number(exploration.traits.living)}`],
    ]);
  }
  if (topic === "resources") {
    return facts([
      [t("Dauer in der Bordwerkstatt"), `× ${number(data.workshopFactor)}`],
      [t("Wirkung je Forschungsstufe"), `${number(data.crew.technologyPercent)} %`],
    ]);
  }
  if (topic === "trade") {
    const levels = {
      allied: t("Verbündet"),
      friendly: t("Befreundet"),
      neutral: t("Neutral"),
      unfriendly: t("Unfreundlich"),
      hostile: t("Feindlich"),
    };
    return facts([
      [t("Startguthaben"), credits(data.trade.startingCredits)],
      [t("Aufschlag beim Kauf an Stationen"), `${number(data.trade.markupPercent)} %`],
      [t("Preisunterschied zwischen Stationen"), `± ${number(data.trade.spreadPercent)} %`],
      ...data.trade.feePercent.map((fee) => [
        `${t("Gebühr für Verkäufe an Spieler")}: ${levels[fee.level]}`,
        `${number(fee.percent)} %`,
      ]),
    ]);
  }
  if (topic === "missions") {
    const names = {
      secure: t("Gesichert"),
      guarded: t("Teilweise gesichert"),
      dangerous: t("Gefährlich"),
    };
    return (
      <>
        <Table
          head={[
            t("Gebiet"),
            t("Angriff je 100 Entfernung"),
            t("Verlust nach Niederlage"),
            t("Gegner: Hülle / Angriff"),
          ]}
          rows={data.danger.map((entry) => [
            names[entry.danger],
            t("bis zu") + ` ${number(entry.attackPercentPer100)} %`,
            `${number(entry.lossPercent)} %`,
            `${entry.enemyHull} / ${entry.enemyAttack}`,
          ])}
        />
        {facts([
          [t("Aktive Missionen gleichzeitig"), data.missions.maxActive],
          [t("Neue Angebote alle"), `${number(data.missions.windowHours)} h`],
          [t("Bergung nach einer Niederlage"), credits(data.recoveryCredits)],
        ])}
      </>
    );
  }
  if (topic === "crew") {
    return facts([
      [t("Nachrichten im globalen Chat bleiben"), `${number(data.social.globalDays)} ${t("Tage")}`],
      [t("Nachrichten im Crew-Chat bleiben"), `${number(data.social.crewHours)} h`],
      [
        t("Ungelesene private Nachrichten bleiben"),
        `${number(data.social.privateDays)} ${t("Tage")}`,
      ],
    ]);
  }
  if (topic === "bases") {
    const { exploration } = data;
    return (
      <>
        <Table
          head={[t("Planet"), t("Gebühr"), t("Förderung je Stunde")]}
          rows={data.bases.planets.map((planet) => [
            t(planet.type),
            credits(planet.claimCredits),
            `${number(planet.unitsPerHour)} × ${t(planet.resourceName)}`,
          ])}
        />
        {facts([
          [t("Wartezeit bis zum Besitz"), `${number(data.bases.claimMinutes)} min`],
          [t("Module je Basis neben dem Kernmodul"), data.bases.maxModules],
          [t("Ringplanet: Lager der Basen"), `× ${number(exploration.baseTraits.ringed)}`],
          [t("Vulkanwelt: Förderung der Basen"), `× ${number(exploration.baseTraits.volcanic)}`],
          [t("Kristallwelt: Dauer in Fabriken"), `× ${number(exploration.baseTraits.crystalline)}`],
          [t("Lebenswelt: Betriebskosten der Basen"), `× ${number(exploration.baseTraits.living)}`],
        ])}
      </>
    );
  }
  if (topic === "automation") {
    return facts([[t("Schritte je Auftrag"), data.orders.maxSteps]]);
  }
  return null;
}

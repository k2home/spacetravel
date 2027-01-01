import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ApiResponses } from "../../../shared/contracts.js";
import { useApiResource } from "../../api/useApiResource.js";
import { usePreferences, useTranslation } from "../../preferences/PreferencesProvider.js";
import { LoadState, useFormats } from "./tools.js";
import "./AdminBalance.css";

type Balance = ApiResponses["/api/admin/balance"];
const periods = [7, 30, 90] as const;

/** Figures of a period. Every section leads to the values that change them. */
export function AdminBalance() {
  const t = useTranslation();
  const { money, number } = useFormats();
  const { language } = usePreferences();
  const [days, setDays] = useState<(typeof periods)[number]>(30);
  const { data, loading, error } = useApiResource<Balance>(`/api/admin/balance?days=${days}`);
  const choice = (
    <div className="social-conversations" role="group" aria-label={t("Zeitraum")}>
      {periods.map((period) => (
        <button
          type="button"
          key={period}
          aria-pressed={period === days}
          onClick={() => setDays(period)}
        >
          {period} {t("Tage")}
        </button>
      ))}
    </div>
  );
  if (!data) {
    return (
      <>
        {choice}
        <LoadState loading={loading} error={error} />
      </>
    );
  }
  const { currency, wallets } = data;
  const credits = (minorUnits: string) => money(minorUnits, currency);
  const share = (value: number) =>
    value.toLocaleString(language, { style: "percent", maximumFractionDigits: 0 });
  const decimal = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 });
  const sum = (pick: (entry: Balance["money"]["activities"][number]) => string) =>
    String(data.money.activities.reduce((total, entry) => total + BigInt(pick(entry)), 0n));
  const income = sum((entry) => entry.incomeMinorUnits);
  const spent = sum((entry) => entry.spentMinorUnits);
  return (
    <div className="balance" aria-busy={loading}>
      {choice}
      <dl className="balance-tiles">
        <Tile label={t("Aktive Spieler")} value={number(data.activePlayers)} />
        <Tile label={t("Neue Spieler")} value={number(data.newPlayers)} />
        <Tile label={t("Vom Spiel erhalten")} value={credits(income)} />
        <Tile label={t("An das Spiel gezahlt")} value={credits(spent)} />
      </dl>

      <Section title={t("Geldmenge je Tag")} category="economy">
        <p>
          {t(
            "Was Spieler und Crews an einem Tag mehr bekommen als ausgegeben haben. Steigt das dauerhaft, verliert Geld an Wert.",
          )}
        </p>
        <DayChart daily={data.money.daily} credits={credits} />
      </Section>

      <Section title={t("Einnahmen und Ausgaben nach Tätigkeit")} category="economy">
        <Activities activities={data.money.activities} credits={credits} />
      </Section>

      <Section title={t("Vermögen")} category="economy">
        <dl className="admin-facts">
          <dt>{t("In der Mitte")}</dt>
          <dd>{credits(wallets.medianMinorUnits)}</dd>
          <dt>{t("Durchschnitt")}</dt>
          <dd>{credits(wallets.averageMinorUnits)}</dd>
          <dt>{t("Anteil des reichsten Zehntels")}</dt>
          <dd>{share(wallets.richestTenth)}</dd>
        </dl>
        <Table head={[t("Guthaben"), t("Spieler")]}>
          {wallets.groups.map((group) => (
            <tr key={group.from}>
              <th scope="row">
                {group.below === null
                  ? `${t("ab")} ${number(group.from)}`
                  : `${number(group.from)} ${t("bis unter")} ${number(group.below)}`}
              </th>
              <Bar
                share={group.players / Math.max(1, ...wallets.groups.map((entry) => entry.players))}
                text={number(group.players)}
              />
            </tr>
          ))}
        </Table>
      </Section>

      <Section title={t("Fortschritt nach Dauer der Mitgliedschaft")} category="missions">
        <Table
          head={[
            t("Dabei seit"),
            t("Spieler"),
            t("Guthaben"),
            t("Schiffe"),
            t("Missionen"),
            t("Mit Basis"),
            t("In einer Crew"),
          ]}
        >
          {data.progress.map((row) => (
            <tr key={row.fromDays}>
              <th scope="row">
                {row.belowDays === null
                  ? `${t("mehr als")} ${row.fromDays} ${t("Tagen")}`
                  : `${t("weniger als")} ${row.belowDays} ${row.belowDays === 1 ? t("Tag") : t("Tagen")}`}
              </th>
              <td>{number(row.players)}</td>
              <td>{credits(row.averageMinorUnits)}</td>
              <td>{decimal(row.ships)}</td>
              <td>{decimal(row.missions)}</td>
              <td>{share(row.withBase)}</td>
              <td>{share(row.withCrew)}</td>
            </tr>
          ))}
        </Table>
        <small>{t("Guthaben, Schiffe und Missionen sind Durchschnitte je Spieler.")}</small>
      </Section>

      <Missions missions={data.missions} credits={credits} decimal={decimal} />

      <Section title={t("Kämpfe")} category="combat">
        <Fights data={data} share={share} />
      </Section>

      <Goods data={data} credits={credits} share={share} />
    </div>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Section({
  title,
  category,
  children,
}: {
  title: string;
  category: string;
  children: ReactNode;
}) {
  const t = useTranslation();
  return (
    <article className="market-station">
      <header>
        <h2>{title}</h2>
        <Link className="text-link" to={`/admin?tab=settings&category=${category}`}>
          {t("Spielwerte dazu")}
        </Link>
      </header>
      {children}
    </article>
  );
}

function Table({ head, children }: { head: readonly string[]; children: ReactNode }) {
  return (
    <div className="admin-table">
      <table>
        <thead>
          <tr>
            {head.map((label) => (
              <th scope="col" key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  );
}

/** A cell whose bar has the length of its number. */
function Bar({ share, text }: { share: number; text: string }) {
  return (
    <td className="balance-bar">
      <span aria-hidden="true">
        <i style={{ width: `${Math.max(0, Math.min(1, share)) * 100}%` }} />
      </span>
      {text}
    </td>
  );
}

const chart = { width: 640, height: 190, left: 4, right: 4, top: 6, bottom: 6 } as const;

/** One column for each day, upwards if money was added and downwards if it was taken away. */
function DayChart({
  daily,
  credits,
}: {
  daily: Balance["money"]["daily"];
  credits: (minorUnits: string) => string;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const [active, setActive] = useState<number | null>(null);
  const values = daily.map((entry) => Number(entry.changeMinorUnits));
  if (values.every((value) => value === 0)) return <p>{t("Noch keine Buchungen.")}</p>;
  const { width, height, left, right, top, bottom } = chart;
  const high = Math.max(0, ...values);
  const low = Math.min(0, ...values);
  const y = (value: number) => top + ((high - value) / (high - low)) * (height - top - bottom);
  const step = (width - left - right) / daily.length;
  const day = (text: string) =>
    new Date(text + "T00:00:00Z").toLocaleDateString(language, {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
    });
  const shown = Math.min(active ?? daily.length - 1, daily.length - 1);
  const signed = (minorUnits: string) =>
    (minorUnits.startsWith("-") || minorUnits === "0" ? "" : "+") + credits(minorUnits);
  return (
    <figure className="balance-chart">
      <figcaption>
        {day(daily[shown]!.day)}: <strong>{signed(daily[shown]!.changeMinorUnits)}</strong>
      </figcaption>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        tabIndex={0}
        aria-label={`${t("Geldmenge je Tag")}, ${day(daily[shown]!.day)}: ${signed(daily[shown]!.changeMinorUnits)}`}
        onPointerMove={(event) => {
          const box = event.currentTarget.getBoundingClientRect();
          const at = ((event.clientX - box.left) / box.width) * width - left;
          setActive(Math.min(daily.length - 1, Math.max(0, Math.floor(at / step))));
        }}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          const move = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (move) setActive(Math.min(daily.length - 1, Math.max(0, shown + move)));
        }}
      >
        {active === null ? null : (
          <rect
            className="marked"
            x={left + shown * step}
            y={top}
            width={step}
            height={height - top - bottom}
          />
        )}
        {values.map((value, index) => {
          const gap = Math.min(2, step / 4);
          const size = Math.abs(y(value) - y(0));
          return value === 0 ? null : (
            <path
              key={daily[index]!.day}
              d={column(left + index * step + gap / 2, step - gap, y(0), value > 0 ? -size : size)}
            />
          );
        })}
        <line x1={left} x2={width - right} y1={y(0)} y2={y(0)} />
      </svg>
      <div className="balance-axis" aria-hidden="true">
        <span>{day(daily[0]!.day)}</span>
        <span>
          {t("Höchster Wert")}: {signed(String(high))}
        </span>
        <span>{day(daily.at(-1)!.day)}</span>
      </div>
      <details>
        <summary>{t("Als Tabelle")}</summary>
        <Table head={[t("Tag"), t("Veränderung")]}>
          {daily.map((entry) => (
            <tr key={entry.day}>
              <th scope="row">{day(entry.day)}</th>
              <td>{signed(entry.changeMinorUnits)}</td>
            </tr>
          ))}
        </Table>
      </details>
    </figure>
  );
}

/** A column that starts at the base line and has round corners at its end only. */
function column(x: number, width: number, base: number, length: number): string {
  const radius = Math.min(3, width / 2, Math.abs(length));
  const turn = length < 0 ? radius : -radius;
  const end = base + length;
  return `M${x},${base}V${end + turn}Q${x},${end} ${x + radius},${end}H${x + width - radius}Q${x + width},${end} ${x + width},${end + turn}V${base}Z`;
}

function Activities({
  activities,
  credits,
}: {
  activities: Balance["money"]["activities"];
  credits: (minorUnits: string) => string;
}) {
  const t = useTranslation();
  const { number } = useFormats();
  const names: Record<(typeof activities)[number]["activity"], string> = {
    missions: t("Missionen"),
    market: t("Handel mit Stationen"),
    exploration: t("Erkundung"),
    ships: t("Schiffe, Module und Verluste"),
    travel: t("Treibstoff und Betrieb"),
    bases: t("Basen"),
    storage: t("Lager"),
    research: t("Forschung und Baupläne"),
    crews: t("Crews"),
    events: t("Ereignisse"),
    start: t("Startguthaben und Einführung"),
    administration: t("Korrekturen und gelöschte Konten"),
    other: t("Sonstiges"),
  };
  if (activities.length === 0) return <p>{t("Noch keine Buchungen.")}</p>;
  const most = Math.max(
    1,
    ...activities.flatMap((entry) => [
      Number(entry.incomeMinorUnits),
      Number(entry.spentMinorUnits),
    ]),
  );
  const sorted = [...activities].sort(
    (a, b) =>
      Math.max(Number(b.incomeMinorUnits), Number(b.spentMinorUnits)) -
      Math.max(Number(a.incomeMinorUnits), Number(a.spentMinorUnits)),
  );
  return (
    <Table head={[t("Tätigkeit"), t("Einnahmen"), t("Ausgaben"), t("Buchungen")]}>
      {sorted.map((entry) => (
        <tr key={entry.activity}>
          <th scope="row">{names[entry.activity]}</th>
          <Bar
            share={Number(entry.incomeMinorUnits) / most}
            text={credits(entry.incomeMinorUnits)}
          />
          <Bar share={Number(entry.spentMinorUnits) / most} text={credits(entry.spentMinorUnits)} />
          <td>{number(entry.count)}</td>
        </tr>
      ))}
    </Table>
  );
}

function Missions({
  missions,
  credits,
  decimal,
}: {
  missions: Balance["missions"];
  credits: (minorUnits: string) => string;
  decimal: (value: number) => string;
}) {
  const t = useTranslation();
  const { number } = useFormats();
  const types: Record<Balance["missions"][number]["type"], string> = {
    collect: t("Rohstoffe liefern"),
    transport: t("Fracht transportieren"),
    explore: t("System erkunden"),
    hunt: t("Piraten jagen"),
    escort: t("Frachter begleiten"),
  };
  return (
    <Section title={t("Missionen")} category="missions">
      {missions.length === 0 ? (
        <p>{t("In diesem Zeitraum gab es keine Missionen.")}</p>
      ) : (
        <Table
          head={[
            t("Art"),
            t("Angenommen"),
            t("Geschafft"),
            t("Abgebrochen"),
            t("Lohn im Schnitt"),
            t("Dauer im Schnitt"),
          ]}
        >
          {missions.map((row) => (
            <tr key={row.type}>
              <th scope="row">{types[row.type]}</th>
              <td>{number(row.accepted)}</td>
              <td>{number(row.completed)}</td>
              <td>{number(row.cancelled)}</td>
              <td>
                {row.averageRewardMinorUnits === null ? "–" : credits(row.averageRewardMinorUnits)}
              </td>
              <td>{row.averageHours === null ? "–" : `${decimal(row.averageHours)} h`}</td>
            </tr>
          ))}
        </Table>
      )}
    </Section>
  );
}

function Fights({ data, share }: { data: Balance; share: (value: number) => string }) {
  const t = useTranslation();
  const { number } = useFormats();
  const dangers = {
    secure: t("Sicher"),
    guarded: t("Bewacht"),
    dangerous: t("Gefährlich"),
  };
  const { fights, raids } = data;
  const count = (value: number, total: number) =>
    `${number(value)} (${share(value / Math.max(1, total))})`;
  return (
    <>
      {fights.length === 0 ? (
        <p>{t("In diesem Zeitraum gab es keine Kämpfe.")}</p>
      ) : (
        <Table
          head={[
            t("Gebiet"),
            t("Kämpfe"),
            t("Gewonnen"),
            t("Entkommen"),
            t("Ergeben"),
            t("Verloren"),
            t("Schiffe verloren"),
          ]}
        >
          {fights.map((row) => (
            <tr key={row.danger}>
              <th scope="row">{dangers[row.danger]}</th>
              <td>{number(row.total)}</td>
              <td>{count(row.won, row.total)}</td>
              <td>{count(row.escaped, row.total)}</td>
              <td>{count(row.surrendered, row.total)}</td>
              <td>{count(row.defeated, row.total)}</td>
              <td>{number(row.shipsLost)}</td>
            </tr>
          ))}
        </Table>
      )}
      <p>
        {t("Überfälle auf Basen")}: {number(raids.won)} {t("abgewehrt")}, {number(raids.lost)}{" "}
        {t("verloren")}
      </p>
    </>
  );
}

function Goods({
  data,
  credits,
  share,
}: {
  data: Balance;
  credits: (minorUnits: string) => string;
  share: (value: number) => string;
}) {
  const t = useTranslation();
  const { number } = useFormats();
  const sorted = [...data.goods].sort((a, b) => b.sold + b.bought - (a.sold + a.bought));
  return (
    <Section title={t("Waren und Preise")} category="economy">
      <p>
        {t("100 % ist der Grundpreis. Die Preise sind die von heute in allen besuchten Regionen.")}
      </p>
      <Table
        head={[
          t("Ware"),
          t("Verkauft"),
          t("Gekauft"),
          t("Erlös der Verkäufer"),
          t("Preis im Schnitt"),
          t("Spanne"),
        ]}
      >
        {sorted.map((row) => (
          <tr key={row.itemId}>
            <th scope="row">{t(row.name)}</th>
            <td>{number(row.sold)}</td>
            <td>{number(row.bought)}</td>
            <td>{credits(row.earnedMinorUnits)}</td>
            <td>{share(row.averagePrice)}</td>
            <td>
              {share(row.lowestPrice)} – {share(row.highestPrice)}
            </td>
          </tr>
        ))}
      </Table>
    </Section>
  );
}

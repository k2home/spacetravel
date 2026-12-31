import { Link } from "react-router-dom";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { LoadState, useFormats, type Currency } from "./tools.js";

type Party = { type: string; name: string | null };
export type Economy = {
  currency: Currency;
  supply: Array<{ ownerType: string; accounts: number; balanceMinorUnits: string }>;
  richest: Array<{ id: string; playerName: string; balanceMinorUnits: string }>;
  day: { transfers: number; volumeMinorUnits: string; playerSales: number };
  transactions: Array<{
    id: string;
    kind: string;
    occurredAt: string;
    amountMinorUnits: string;
    from: Party;
    to: Party;
  }>;
};

function useOwnerNames(): (type: string) => string {
  const t = useTranslation();
  const names: Record<string, string> = {
    player: t("Spieler"),
    crew: t("Crews"),
    treasury: t("Staatskasse"),
    npc: t("NPC-Händler"),
    faction: t("Fraktionen"),
    system: t("System"),
  };
  return (type) => names[type] ?? type;
}

export function Transactions({ economy }: { economy: Economy }) {
  const t = useTranslation();
  const { date, money } = useFormats();
  const owner = useOwnerNames();
  const party = ({ type, name }: Party) => name ?? owner(type);
  if (economy.transactions.length === 0) return <p>{t("Noch keine Buchungen.")}</p>;
  return (
    <div className="admin-table">
      <table>
        <thead>
          <tr>
            <th scope="col">{t("Zeit")}</th>
            <th scope="col">{t("Vorgang")}</th>
            <th scope="col">{t("Von")}</th>
            <th scope="col">{t("An")}</th>
            <th scope="col">{t("Betrag")}</th>
          </tr>
        </thead>
        <tbody>
          {economy.transactions.map((entry) => (
            <tr key={entry.id}>
              <td>{date(entry.occurredAt)}</td>
              <td>{entry.kind}</td>
              <td>{party(entry.from)}</td>
              <td>{party(entry.to)}</td>
              <td>{money(entry.amountMinorUnits, economy.currency)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AdminEconomy() {
  const t = useTranslation();
  const { money, number } = useFormats();
  const owner = useOwnerNames();
  const { data, loading, error, reload } = useApiResource<Economy>("/api/admin/economy");
  if (!data) return <LoadState loading={loading} error={error} />;
  return (
    <>
      <article className="market-station">
        <h2>{t("Geld im Umlauf")}</h2>
        <dl className="admin-facts">
          {data.supply.map((entry) => (
            <div key={entry.ownerType}>
              <dt>
                {owner(entry.ownerType)} ({number(entry.accounts)})
              </dt>
              <dd>{money(entry.balanceMinorUnits, data.currency)}</dd>
            </div>
          ))}
        </dl>
        <h3>{t("Letzte 24 Stunden")}</h3>
        <dl className="admin-facts">
          <dt>{t("Buchungen")}</dt>
          <dd>{number(data.day.transfers)}</dd>
          <dt>{t("Bewegte Summe")}</dt>
          <dd>{money(data.day.volumeMinorUnits, data.currency)}</dd>
          <dt>{t("Verkäufe von Spielern")}</dt>
          <dd>{number(data.day.playerSales)}</dd>
        </dl>
      </article>
      <article className="market-station">
        <h2>{t("Höchste Guthaben")}</h2>
        <p>{t("Korrekturen buchst du beim jeweiligen Spieler.")}</p>
        <ul>
          {data.richest.map((entry) => (
            <li key={entry.id}>
              <div>
                <Link to={"/admin?tab=players&player=" + entry.id}>{entry.playerName}</Link>
              </div>
              <span>{money(entry.balanceMinorUnits, data.currency)}</span>
            </li>
          ))}
        </ul>
      </article>
      <article className="market-station">
        <h2>{t("Letzte Buchungen")}</h2>
        <button type="button" disabled={loading} onClick={() => void reload()}>
          {t("Aktualisieren")}
        </button>
        <Transactions economy={data} />
      </article>
    </>
  );
}

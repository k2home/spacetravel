import { useState } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { profitText } from "./marketModel.js";
import { formatDuration } from "./travelModel.js";

type Book = ApiResponses["/api/market/book"];
type Money = (minorUnits: string) => string;

/** Prices as they were at the last visit, and own trades. It is loaded when opened. */
export function TradeBook({ money }: { money: Money }) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <article className="market-station">
      <details onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>
          <h2>{t("Handelsbuch")}</h2>
        </summary>
        {open ? <Pages money={money} /> : null}
      </details>
    </article>
  );
}

function Pages({ money }: { money: Money }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { data, error } = useApiResource<Book>("/api/market/book");
  const [chosen, setChosen] = useState("");
  if (error) {
    return (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    );
  }
  if (!data) return <p role="status">{t("Handelsbuch wird geladen …")}</p>;
  const itemId = chosen || data.items[0]?.id;
  const now = Date.now();
  const rows = data.stations
    .flatMap((station) => {
      const price = itemId ? station.prices[itemId] : undefined;
      return price ? [{ station, price }] : [];
    })
    .sort((a, b) => Number(b.price.purchase) - Number(a.price.purchase));
  return (
    <>
      <h3>{t("Preise an besuchten Stationen")}</h3>
      {itemId ? (
        <>
          <label>
            {t("Ware")}
            <select value={itemId} onChange={(event) => setChosen(event.target.value)}>
              {data.items.map((item) => (
                <option key={item.id} value={item.id}>
                  {t(item.name)}
                </option>
              ))}
            </select>
          </label>
          <div className="table-scroll">
            <table className="region-goods">
              <thead>
                <tr>
                  <th scope="col">{t("Station")}</th>
                  <th scope="col">{t("Station zahlt")}</th>
                  <th scope="col">{t("Station verlangt")}</th>
                  <th scope="col">{t("Entfernung")}</th>
                  <th scope="col">{t("Zuletzt gesehen vor")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ station, price }) => (
                  <tr key={station.stationId}>
                    <th scope="row">{station.stationName}</th>
                    <td>{money(price.purchase)}</td>
                    <td>{price.sale ? money(price.sale) : "–"}</td>
                    <td>
                      {station.distance === null
                        ? "–"
                        : `${station.distance.toLocaleString(language)} ${t("LE")}`}
                    </td>
                    <td>
                      {formatDuration(Math.max(60, (now - Date.parse(station.seenAt)) / 1_000))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <small>
            {t("Die Preise stammen von deinem letzten Besuch und können sich geändert haben.")}
          </small>
        </>
      ) : (
        <p>{t("Sobald du eine Handelsstation besuchst, stehen ihre Preise hier.")}</p>
      )}
      <h3>{t("Deine letzten Geschäfte")}</h3>
      {data.trades.length ? (
        <ul>
          {data.trades.map((trade) => (
            <li key={trade.id}>
              <div>
                <strong>
                  {trade.side === "buy" ? t("Gekauft") : t("Verkauft")}: {trade.quantity} ×{" "}
                  {t(trade.itemName)}
                </strong>
                <span>
                  {money(trade.totalMinorUnits)}
                  {trade.profitMinorUnits === null
                    ? ""
                    : ` · ${profitText(trade.profitMinorUnits, money, t)}`}
                </span>
                <small>
                  {trade.stationName}
                  {trade.crew ? ` · ${t("Crew")}` : ""} ·{" "}
                  {new Date(trade.occurredAt).toLocaleString(language, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </small>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("Du hast noch nichts gekauft oder verkauft.")}</p>
      )}
    </>
  );
}

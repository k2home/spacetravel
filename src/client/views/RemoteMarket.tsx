import { Link } from "react-router-dom";
import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney, type Market, type Offer } from "./marketModel.js";

type View = {
  currency: Market["currency"];
  systemName: string;
  factionName: string;
  distance: number | null;
  stations: Array<{
    name: string;
    purchasePrices: Record<string, string>;
    offers: Offer[];
    requests: Offer[];
  }>;
  items: Market["items"];
};

/** Market of a distant station. Trading needs a ship there, so this view has no actions. */
export function RemoteMarket({ query }: { query: URLSearchParams }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const system = new URLSearchParams();
  for (const key of ["systemId", "x", "y", "z"]) system.set(key, query.get(key) ?? "");
  const { data, error } = useApiResource<View>("/api/market/remote?" + system.toString());
  const money = (minorUnits: string) =>
    data
      ? formatMoney(minorUnits, data.currency.fractionDigits, language) + " " + data.currency.name
      : "";
  const offers = (list: Offer[], empty: string) =>
    list.length ? (
      <ul>
        {list.map((offer) => (
          <li key={offer.id}>
            <div>
              <strong>{t(offer.itemName)}</strong>
              <span>
                {offer.remainingQuantity} {t("Einheiten")}, {t("je Einheit")}{" "}
                {money(offer.unitPriceMinorUnits)}
              </span>
              <span>{offer.own ? t("Du") : offer.shopName}</span>
            </div>
          </li>
        ))}
      </ul>
    ) : (
      <p>{empty}</p>
    );
  return (
    <section className="market-page">
      <header>
        <div className="eyebrow">{t("HANDEL")}</div>
        <h1>{t("Markt in der Ferne")}</h1>
        <p>
          <Link to="/market">{t("Zu deinen Märkten und Shops")}</Link>
        </p>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error.message}
        </p>
      ) : null}
      {data ? (
        <>
          <p>
            {t("Standort")}: <Link to={"/system?" + system.toString()}>{data.systemName}</Link>
            {" · "}
            {t("Entfernung")}:{" "}
            {data.distance === null
              ? t("Alle Schiffe unterwegs")
              : data.distance.toLocaleString(language) + " LE"}
            {" · "}
            {t("Fraktion")}: {t(data.factionName)}
          </p>
          {data.stations.map((station) => (
            <article className="market-station" key={station.name}>
              <h2>{station.name}</h2>
              <h3>{t("Ankaufspreise der Station")}</h3>
              <ul className="market-prices">
                {Object.entries(station.purchasePrices).map(([itemId, price]) => (
                  <li key={itemId}>
                    <span>{t(data.items.find((item) => item.id === itemId)?.name ?? itemId)}</span>
                    <strong>{money(price)}</strong>
                  </li>
                ))}
              </ul>
              <h3>{t("Angebote von Spielern")}</h3>
              {offers(station.offers, t("Zurzeit gibt es hier keine Angebote."))}
              <h3>{t("Kaufgesuche von Spielern")}</h3>
              {offers(station.requests, t("Zurzeit sucht hier niemand Ware."))}
            </article>
          ))}
        </>
      ) : error ? null : (
        <p role="status">{t("Markt wird geladen …")}</p>
      )}
    </section>
  );
}

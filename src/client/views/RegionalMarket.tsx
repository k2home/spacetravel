import { useState } from "react";
import { marketPrice, scarcityFactor } from "../../shared/pricing.js";
import { useGameRules, type GameRules } from "../api/gameRules.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import {
  containerLabel,
  multiplyMoney,
  type Container,
  type Market,
  type MarketTools,
  type Region,
  type RegionGood,
} from "./marketModel.js";

function supplyLevel(
  good: RegionGood,
  limits: GameRules["priceLimits"] | undefined,
): "short" | "normal" | "plenty" {
  const factor = scarcityFactor(good.stock, good.target, limits);
  return factor > 1.2 ? "short" : factor < 0.85 ? "plenty" : "normal";
}

/** State of the region: business cycle, crises and deliveries by NPC haulers. */
export function RegionState({ region }: { region: Region }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const crises = {
    strike: [t("Streik in den Minen"), t("Weniger Erze")],
    energy: [t("Energiekrise"), t("Treibstoffe knapp, Fabriken gedrosselt")],
    water: [t("Wasserkrise"), t("Hoher Bedarf an Wassereis")],
    blockade: [t("Handelsblockade"), t("Kaum Lieferungen von außen")],
    epidemic: [t("Seuche"), t("Minen und Fabriken arbeiten kaum")],
  } as const;
  return (
    <div className="region-state">
      <p>
        {t("Konjunktur")}: <strong>{region.rising ? t("Aufschwung") : t("Abschwung")}</strong>,{" "}
        {t("Nachfrage")} {region.demandPercent} %
        {region.incoming > 0
          ? ` · ${t("Händler liefern")} ${region.incoming.toLocaleString(language)} ${t("Einheiten")}`
          : ""}
      </p>
      {region.crises.map(({ kind, endsAt }) => (
        <p key={kind} className="region-crisis">
          <strong>{crises[kind][0]}</strong> · {crises[kind][1]} · {t("voraussichtlich bis")}{" "}
          {new Date(endsAt).toLocaleString(language, { dateStyle: "short", timeStyle: "short" })}
        </p>
      ))}
    </div>
  );
}

/** Prices of a station, and controls for buying from it if `trade` is given. */
export function RegionGoods({
  region,
  items,
  money,
  trade,
}: {
  region: Region;
  items: Market["items"];
  money: (minorUnits: string) => string;
  trade?: {
    stationId: string;
    containers: Container[];
    balanceOf: (container: Container | undefined) => string;
  } & MarketTools;
}) {
  const t = useTranslation();
  const limits = useGameRules()?.priceLimits;
  const levels = { short: t("knapp"), normal: t("normal"), plenty: t("reichlich") };
  return (
    <>
      <table className="region-goods">
        <thead>
          <tr>
            <th scope="col">{t("Ware")}</th>
            <th scope="col">{t("Station zahlt")}</th>
            <th scope="col">{t("Station verlangt")}</th>
            <th scope="col">{t("Vorrat")}</th>
          </tr>
        </thead>
        <tbody>
          {region.goods.map((good) => {
            const level = supplyLevel(good, limits);
            return (
              <tr key={good.itemId}>
                <th scope="row">
                  {t(items.find((item) => item.id === good.itemId)?.name ?? good.itemId)}
                </th>
                <td>
                  {money(marketPrice(good.purchaseBase, good.stock + 1, good.target, limits))}
                </td>
                <td>
                  {good.saleBase !== null && good.available > 0
                    ? money(marketPrice(good.saleBase, good.stock - 1, good.target, limits))
                    : "–"}
                </td>
                <td className={"supply-" + level}>{levels[level]}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {trade ? <StationPurchase region={region} items={items} {...trade} /> : null}
    </>
  );
}

function StationPurchase({
  region,
  items,
  stationId,
  containers,
  balanceOf,
  money,
  saving,
  run,
}: {
  region: Region;
  items: Market["items"];
  stationId: string;
  containers: Container[];
  balanceOf: (container: Container | undefined) => string;
} & MarketTools) {
  const t = useTranslation();
  const limits = useGameRules()?.priceLimits;
  const [selected, setSelected] = useState("");
  const [requested, setQuantity] = useState(1);
  const [containerId, setContainerId] = useState("");
  const offered = region.goods.filter((good) => good.saleBase !== null && good.available > 0);
  const good = offered.find((entry) => entry.itemId === selected) ?? offered[0];
  const container = containers.find((entry) => entry.id === containerId) ?? containers.at(-1);
  if (!good) return <p>{t("Die Station hat zurzeit nichts zu verkaufen.")}</p>;
  const quantity = Math.min(Math.max(1, Math.trunc(requested)), good.available);
  const price = marketPrice(good.saleBase!, good.stock - quantity, good.target, limits);
  const total = multiplyMoney(price, quantity);
  return (
    <form
      className="market-request-form"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          "/api/market/station-purchase",
          {
            stationId,
            containerId: container?.id,
            itemId: good.itemId,
            quantity,
            expectedUnitPrice: price,
          },
          t("Ware wurde gekauft."),
        );
      }}
    >
      <label>
        {t("Bei der Station kaufen")}
        <select value={good.itemId} onChange={(event) => setSelected(event.target.value)}>
          {offered.map((entry) => (
            <option key={entry.itemId} value={entry.itemId}>
              {t(items.find((item) => item.id === entry.itemId)?.name ?? entry.itemId)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Menge")}
        <input
          type="number"
          min={1}
          max={good.available}
          value={quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
        />
      </label>
      <label>
        {t("Ziel")}
        <select
          value={container?.id ?? ""}
          onChange={(event) => setContainerId(event.target.value)}
        >
          {containers.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {containerLabel(entry, t)}
            </option>
          ))}
        </select>
      </label>
      <button
        type="submit"
        disabled={saving || !container || BigInt(total) > BigInt(balanceOf(container))}
      >
        {t("Kaufen")} ({money(total)})
      </button>
      <small>
        {t(
          "Große Mengen verändern den Preis: Käufe verteuern die Ware, Verkäufe machen sie günstiger.",
        )}
      </small>
    </form>
  );
}

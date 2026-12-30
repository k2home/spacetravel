import { useState } from "react";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { multiplyMoney, parseMoney, type Market, type MarketTools } from "./marketModel.js";

/** Creates a buy offer at one station. */
export function RequestForm({
  stationId,
  items,
  balance,
  money,
  fractionDigits,
  saving,
  run,
}: {
  stationId: string;
  items: Market["items"];
  balance: string;
} & MarketTools) {
  const t = useTranslation();
  const [selected, setSelected] = useState("");
  const [requested, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const itemId = selected || items[0]?.id;
  const quantity = Math.max(1, Math.trunc(requested));
  const unitPrice = parseMoney(price, fractionDigits);
  const total = unitPrice ? multiplyMoney(unitPrice, quantity) : null;
  return (
    <form
      className="market-request-form"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          "/api/market/requests",
          { stationId, itemId, quantity, unitPriceMinorUnits: unitPrice },
          t("Kaufgesuch wurde eingestellt."),
        );
      }}
    >
      <label>
        {t("Ware")}
        <select value={itemId} onChange={(event) => setSelected(event.target.value)}>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {t(item.name)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Menge")}
        <input
          type="number"
          min={1}
          value={quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
        />
      </label>
      <label>
        {t("Eigener Preis je Einheit")}
        <input
          inputMode="decimal"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
        />
      </label>
      <button
        type="submit"
        disabled={saving || !itemId || total === null || BigInt(total) > BigInt(balance)}
      >
        {t("Kaufgesuch einstellen")}
        {total ? " (" + money(total) + ")" : ""}
      </button>
      <small>{t("Der Gesamtbetrag wird reserviert, bis geliefert oder zurückgezogen wird.")}</small>
    </form>
  );
}

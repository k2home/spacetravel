import { useState } from "react";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { PriceField } from "./PriceField.js";
import { multiplyMoney, parseMoney, type Market, type MarketTools } from "./marketModel.js";

/** Creates a buy offer at one station. */
export function RequestForm({
  stationId,
  suggestions,
  items,
  balance: ownBalance,
  crew = null,
  money,
  fractionDigits,
  saving,
  run,
}: {
  stationId: string;
  suggestions: Record<string, string>;
  items: Market["items"];
  balance: string;
  crew?: Market["crew"];
} & MarketTools) {
  const t = useTranslation();
  const [selected, setSelected] = useState("");
  const [requested, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const [wanted, setForCrew] = useState(false);
  const forCrew = wanted && crew?.mayManageOffers === true;
  const balance = forCrew ? crew!.balanceMinorUnits : ownBalance;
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
          { stationId, itemId, quantity, unitPriceMinorUnits: unitPrice, forCrew },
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
      <PriceField
        value={price}
        onChange={setPrice}
        suggestion={itemId ? suggestions[itemId] : undefined}
        fractionDigits={fractionDigits}
      />
      {crew?.mayManageOffers ? (
        <label>
          <input
            type="checkbox"
            checked={forCrew}
            onChange={(event) => setForCrew(event.target.checked)}
          />
          {t("Für die Crew, bezahlt aus der Crew-Kasse")}
        </label>
      ) : null}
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

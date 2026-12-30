import { useTranslation } from "../preferences/PreferencesProvider.js";
import { formatAmount } from "./marketModel.js";

/** Input for an own price. The suggestion only fills the field, the player decides. */
export function PriceField({
  value,
  onChange,
  suggestion,
  fractionDigits,
}: {
  value: string;
  onChange: (value: string) => void;
  suggestion: string | undefined;
  fractionDigits: number;
}) {
  const t = useTranslation();
  const amount = suggestion ? formatAmount(suggestion, fractionDigits) : null;
  return (
    <span className="price-field">
      <label>
        {t("Eigener Preis je Einheit")}
        <input
          inputMode="decimal"
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {amount ? (
        <button type="button" className="price-suggestion" onClick={() => onChange(amount)}>
          {t("Vorschlag")}: {amount}
        </button>
      ) : null}
    </span>
  );
}

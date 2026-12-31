import { useState } from "react";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";

type Action = "recover" | "secure" | "buyback" | "collect";
type LostCargo = {
  id: string;
  systemName: string;
  ownerName: string | null;
  own: boolean;
  salvager: boolean;
  goods: Array<{ itemName: string; quantity: number }>;
  protectedUntil: string;
  custodyUntil: string | null;
  expiresAt: string;
  buybackMinorUnits: string;
  action: Action | null;
  ships: Array<{ id: string; name: string }>;
};
type Salvage = { currency: { name: string; fractionDigits: number }; cargo: LostCargo[] };

/** Cargo that was lost in fights: own, of the crew, or found near the own ships. */
export function SalvagePanel({
  version,
  onChanged,
}: {
  /** Changes with the ships, so a new loss appears at once. */
  version: string;
  onChanged: () => Promise<unknown>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, reload } = useApiResource<Salvage>(
    `/api/salvage?state=${encodeURIComponent(version)}`,
  );
  useLiveReload(["events"], reload, 60_000);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);
  const [saving, setSaving] = useState(false);

  const labels: Record<Action, string> = {
    recover: t("Bergen"),
    secure: t("Sichern"),
    buyback: t("Zurückkaufen"),
    collect: t("Abholen"),
  };
  async function act(cargo: LostCargo, action: Action, shipId: string) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setMessage(null);
    try {
      await apiRequest("/api/salvage", {
        method: "POST",
        csrfToken,
        body: { id: cargo.id, shipId, action },
      });
      setMessage({
        error: false,
        text:
          action === "secure"
            ? t("Fracht gesichert. Der Besitzer kann sie jetzt zurückkaufen.")
            : t("Fracht an Bord genommen."),
      });
    } catch (cause) {
      setMessage({
        error: true,
        text: cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      });
    } finally {
      setSaving(false);
      await Promise.all([reload(), onChanged()]);
    }
  }

  if (!message && !data?.cargo.length) return null;
  const time = (value: string) =>
    new Date(value).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  const status = (cargo: LostCargo) => {
    if (cargo.custodyUntil && Date.parse(cargo.custodyUntil) > Date.now()) {
      return cargo.salvager
        ? `${t("Von dir gesichert. Der Besitzer kann sie zurückkaufen bis")} ${time(cargo.custodyUntil)}`
        : `${t("Gesichert. Rückkauf möglich bis")} ${time(cargo.custodyUntil)}`;
    }
    const end = `${t("verfügbar bis")} ${time(cargo.expiresAt)}`;
    if (!cargo.own || cargo.custodyUntil || Date.parse(cargo.protectedUntil) <= Date.now()) {
      return end;
    }
    return `${t("Für andere gesperrt bis")} ${time(cargo.protectedUntil)} · ${end}`;
  };
  return (
    <section className="lost-ships" aria-label={t("Verlorene Fracht")}>
      <h3>{t("Verlorene Fracht")}</h3>
      <p>
        {t(
          "Nach einer Niederlage treibt ein Teil der Ladung im Zielsystem. Zum Bergen braucht ein Schiff vor Ort einen Bergungsarm.",
        )}
      </p>
      {message ? (
        <p
          className={message.error ? "form-error" : undefined}
          role={message.error ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}
      <ul>
        {(data?.cargo ?? []).map((cargo) => {
          const ship = cargo.ships.find((entry) => entry.id === chosen[cargo.id]) ?? cargo.ships[0];
          const { action } = cargo;
          return (
            <li key={cargo.id}>
              <div>
                <strong>
                  {cargo.goods
                    .map((entry) => `${entry.quantity} × ${t(entry.itemName)}`)
                    .join(", ")}
                </strong>
                <span>
                  {cargo.systemName} · {t("Besitzer")}: {cargo.ownerName ?? t("unbekannt")}
                </span>
                <small>{status(cargo)}</small>
              </div>
              {action ? (
                <div>
                  {cargo.ships.length > 1 ? (
                    <select
                      aria-label={t("Schiff")}
                      value={ship!.id}
                      onChange={(event) => setChosen({ ...chosen, [cargo.id]: event.target.value })}
                    >
                      {cargo.ships.map((entry) => (
                        <option key={entry.id} value={entry.id}>
                          {entry.name}
                        </option>
                      ))}
                    </select>
                  ) : null}
                  <button
                    type="button"
                    disabled={!csrfToken || saving || !ship}
                    onClick={() => void act(cargo, action, ship!.id)}
                  >
                    {labels[action]}
                    {action === "buyback"
                      ? ` (${formatMoney(cargo.buybackMinorUnits, data!.currency.fractionDigits, language)} ${data!.currency.name})`
                      : null}
                  </button>
                  {ship ? null : <small>{t("Kein passendes Schiff vor Ort.")}</small>}
                </div>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

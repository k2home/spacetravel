import { useRef, useState } from "react";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";

type LostShip = {
  id: string;
  name: string;
  systemName: string;
  costMinorUnits: string;
  openMinorUnits: string;
  expiresAt: string;
  payments: Array<{ name: string | null; amountMinorUnits: string }>;
};
type Wrecks = {
  currency: { name: string; fractionDigits: number };
  mayUseTreasury?: boolean;
  ships: LostShip[];
};

/** Destroyed ships that can be rebuilt. Members of a crew can share the price. */
export function LostShips({
  owner,
  version,
  onChanged,
}: {
  owner: "player" | "crew";
  /** Changes with the list of ships, so a new loss appears at once. */
  version: string;
  onChanged: () => Promise<unknown>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const path = owner === "crew" ? "/api/crew/ships/lost" : "/api/ships/lost";
  const { data, reload } = useApiResource<Wrecks>(`${path}?state=${encodeURIComponent(version)}`);
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // A failed payment is repeated with the same key, so it cannot be booked twice.
  const attempt = useRef<{ signature: string; key: string } | null>(null);

  async function send(body: Record<string, unknown>) {
    if (!csrfToken || saving) return;
    setSaving(true);
    setError("");
    const signature = JSON.stringify(body);
    if (attempt.current?.signature !== signature) {
      attempt.current = { signature, key: crypto.randomUUID() };
    }
    try {
      await apiRequest(path, {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: attempt.current.key },
      });
      attempt.current = null;
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      setSaving(false);
      await Promise.all([reload(), onChanged()]);
    }
  }

  if (!error && !data?.ships.length) return null;
  const money = (value: string) =>
    `${formatMoney(value, data?.currency.fractionDigits ?? 2, language)} ${data?.currency.name}`;
  return (
    <section className="lost-ships" aria-label={t("Zerstörte Schiffe")}>
      <h3>{t("Zerstörte Schiffe")}</h3>
      <p>
        {t(
          "Ein zerstörtes Schiff lässt sich mit seinen Modulen am letzten Standort wiederherstellen. Die Fracht ist verloren.",
        )}
      </p>
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      <ul>
        {(data?.ships ?? []).map((ship) => {
          const credits = Math.floor(Number(amounts[ship.id] ?? ""));
          return (
            <li key={ship.id}>
              <div>
                <strong>{ship.name}</strong>
                <span>
                  {ship.systemName} · {t("möglich bis")}{" "}
                  {new Date(ship.expiresAt).toLocaleString(language, {
                    dateStyle: "short",
                    timeStyle: "short",
                  })}
                </span>
                {ship.payments.length ? (
                  <small>
                    {t("Bereits gezahlt")}:{" "}
                    {ship.payments
                      .map((entry) => `${entry.name ?? "–"} ${money(entry.amountMinorUnits)}`)
                      .join(", ")}
                  </small>
                ) : null}
              </div>
              {owner === "player" ? (
                <button
                  type="button"
                  disabled={!csrfToken || saving}
                  onClick={() => void send({ id: ship.id })}
                >
                  {t("Wiederherstellen")} ({money(ship.costMinorUnits)})
                </button>
              ) : (
                <div className="lost-ship-payment">
                  <label>
                    {t("Eigener Beitrag in Credits")}
                    <input
                      type="number"
                      min={1}
                      step={1}
                      value={amounts[ship.id] ?? ""}
                      onChange={(event) =>
                        setAmounts({ ...amounts, [ship.id]: event.target.value })
                      }
                    />
                  </label>
                  <button
                    type="button"
                    disabled={!csrfToken || saving || !(credits >= 1)}
                    onClick={() => void send({ id: ship.id, source: "wallet", credits })}
                  >
                    {t("Beitragen")}
                  </button>
                  {data?.mayUseTreasury ? (
                    <button
                      type="button"
                      disabled={!csrfToken || saving}
                      onClick={() => void send({ id: ship.id, source: "treasury", credits: 1 })}
                    >
                      {t("Rest aus der Crew-Kasse zahlen")} ({money(ship.openMinorUnits)})
                    </button>
                  ) : null}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

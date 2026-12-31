import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";

type Costs = {
  days: number;
  ships: Record<string, { amountMinorUnits: string; unpaidMinorUnits: string }>;
};
type Supplies = { ships: Array<{ shipId: string; repairKits: number; fuelCells: number }> };

/** Wear, running costs and supplies of one ship. */
export function ShipCarePanel({
  ship,
  groupIds,
  disabled,
  onUse,
}: {
  ship: {
    id: string;
    wear?: number;
    hull: number;
    maxHull: number;
    fuel: number;
    maxFuel: number;
    damageZones: readonly string[];
    crewId?: string;
  };
  /** The ships of the same fleet, with this one. */
  groupIds: readonly string[];
  disabled: boolean;
  onUse: (supply: "repair-kit" | "fuel-cell") => Promise<boolean>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const costs = useApiResource<Costs>("/api/ships/costs");
  const supplies = useApiResource<Supplies>("/api/ships/supplies");
  const spent = costs.data?.ships[ship.id];
  const wear = Math.floor(ship.wear ?? 0);
  const count = (kind: "repairKits" | "fuelCells", ids: readonly string[]) =>
    (supplies.data?.ships ?? [])
      .filter((entry) => ids.includes(entry.shipId))
      .reduce((sum, entry) => sum + entry[kind], 0);
  const use = async (supply: "repair-kit" | "fuel-cell") => {
    await onUse(supply);
    await supplies.reload();
  };
  const rows = [
    {
      kind: "repairKits",
      supply: "repair-kit",
      label: t("Reparatursätze"),
      needed: ship.hull < ship.maxHull || ship.damageZones.length > 0,
    },
    {
      kind: "fuelCells",
      supply: "fuel-cell",
      label: t("Treibstoffzellen"),
      needed: ship.fuel < ship.maxFuel,
    },
  ] as const;
  const error = costs.error ?? supplies.error;

  return (
    <section className="ship-care" aria-label={t("Wartung und Vorräte")}>
      <h3>{t("Wartung und Vorräte")}</h3>
      {error ? <p role="alert">{error.message}</p> : null}
      <dl>
        <dt>{t("Verschleiß")}</dt>
        <dd>
          {wear} %{wear > 50 ? ` · ${t("bremst das Schiff")}` : ""}
        </dd>
        <dt>
          {t("Betriebskosten")} ({costs.data?.days ?? 7} {t("Tage")})
        </dt>
        <dd>
          {ship.crewId
            ? t("zahlt die Crew-Kasse")
            : `${formatMoney(spent?.amountMinorUnits ?? "0", 2, language)} Credits`}
        </dd>
      </dl>
      {!ship.crewId && Number(spent?.unpaidMinorUnits ?? 0) > 0 ? (
        <p>{t("Ein Teil der Kosten blieb unbezahlt. Das Schiff verschleißt dadurch schneller.")}</p>
      ) : null}
      <ul>
        {rows.map(({ kind, supply, label, needed }) => {
          const total = count(kind, groupIds);
          return (
            <li key={kind}>
              <span>
                {label}: {count(kind, [ship.id])}
                {groupIds.length > 1 ? ` · ${t("Flotte")}: ${total}` : ""}
              </span>
              <button
                type="button"
                disabled={disabled || !needed || total === 0}
                onClick={() => void use(supply)}
              >
                {t("Einsetzen")}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

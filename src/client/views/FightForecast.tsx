import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { readApi } from "../api/http.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { useEnemyWords, type EnemyType } from "./enemyWords.js";

export interface Fight {
  readonly danger: "secure" | "guarded" | "dangerous";
  readonly type: EnemyType;
}

type Forecasts = ApiResponses["/api/encounters/forecast"]["fights"];
const maxAgeMs = 15_000;
const asked = new Map<string, { at: number; answer: Promise<Forecasts> }>();

/** One question for each ship, however many missions show the answer. */
function useForecasts(shipId: string): Forecasts | null {
  const [found, setFound] = useState<{ shipId: string; fights: Forecasts } | null>(null);
  useEffect(() => {
    let current = true;
    let entry = asked.get(shipId);
    if (!entry || Date.now() - entry.at > maxAgeMs) {
      const answer = readApi<ApiResponses["/api/encounters/forecast"]>(
        `/api/encounters/forecast?shipId=${encodeURIComponent(shipId)}`,
      ).then(({ fights }) => fights);
      entry = { at: Date.now(), answer };
      asked.set(shipId, entry);
    }
    entry.answer.then(
      (fights) => current && setFound({ shipId, fights }),
      // The next page that needs the answer asks again.
      () => asked.delete(shipId),
    );
    return () => void (current = false);
  }, [shipId]);
  return found?.shipId === shipId ? found.fights : null;
}

/** Who waits on the way, how the ship would do against them and what would help. */
export function FightForecast({
  shipId,
  shipName,
  fight,
}: {
  shipId: string;
  shipName?: string;
  fight: Fight;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const describe = useEnemyWords();
  const forecasts = useForecasts(shipId);
  const data = forecasts?.find(
    (entry) => entry.danger === fight.danger && entry.enemy.type === fight.type,
  );
  if (forecasts && !data) return null;
  if (!data) return <small role="status">{t("Siegchance wird berechnet …")}</small>;
  const percent = (share: number) =>
    share.toLocaleString(language, { style: "percent", maximumFractionDigits: 0 });
  const mood = data.winChance >= 0.75 ? "good" : data.winChance >= 0.4 ? "fair" : "poor";
  return (
    <div className="fight-forecast">
      <small>
        {t("Gegner")}: <strong>{t(data.enemy.name)}</strong> ({t("Hülle etwa")} {data.enemy.hull},{" "}
        {t("Angriff")} {data.enemy.attack}). {describe(fight.type)}
      </small>
      <small>
        {t("Siegchance")}
        {shipName ? ` (${shipName})` : ""}:{" "}
        <strong className={`forecast-${mood}`}>{percent(data.winChance)}</strong>{" "}
        <meter min={0} max={1} low={0.4} high={0.75} optimum={1} value={data.winChance} />
      </small>
      {data.tip ? (
        <small>
          💡{" "}
          {data.tip.kind === "repair"
            ? t("Tipp: Repariere das Schiff vorher.")
            : `${t("Tipp: Baue vorher dieses Modul ein:")} ${t(data.tip.moduleName)}.`}{" "}
          {t("Damit steigt die Chance auf")} {percent(data.tip.winChance)}.{" "}
          <Link to="/ships">{t("Schiff ausrüsten")}</Link>
        </small>
      ) : null}
    </div>
  );
}

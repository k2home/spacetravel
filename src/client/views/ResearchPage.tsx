import { fillIn, percentOf, useGameRules } from "../api/gameRules.js";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "./marketModel.js";
import {
  milestoneState,
  useMilestoneWords,
  useResearchLabels,
  type BlueprintView,
  type ResearchData,
} from "./researchModel.js";
import { formatDuration } from "./travelModel.js";

export function ResearchPage() {
  const rules = useGameRules();
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const labels = useResearchLabels();
  const milestoneWords = useMilestoneWords();
  const { data, error, reload } = useApiResource<ResearchData>("/api/research");
  const [selectedShipId, setShipId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  // Kept after an unanswered request so that a manual retry cannot pay twice.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useLiveReload([], reload, 30_000);

  const finishesAt = data?.running?.finishesAt;
  useEffect(() => {
    if (!finishesAt || !data) return;
    const offset = Date.parse(data.serverTime) - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const clock = window.setInterval(tick, 1_000);
    return () => window.clearInterval(clock);
  }, [finishesAt, data]);

  if (!data) {
    return (
      <section className="market-page">
        <h1>{t("Forschung und Baupläne")}</h1>
        {error ? (
          <p className="form-error" role="alert">
            {error.message}
          </p>
        ) : (
          <p role="status">{t("Forschung wird geladen …")}</p>
        )}
      </section>
    );
  }

  const branches = {
    production: t("Produktion"),
    resources: t("Rohstoffe"),
    exploration: t("Erkundung"),
  };
  const rarities = {
    rare: t("Selten"),
    "very-rare": t("Sehr selten"),
    unique: t("Einzigartige Variante"),
  };
  const money = (amount: string) =>
    `${formatMoney(amount, data.currency.fractionDigits, language)} ${data.currency.name}`;
  const hold = data.holds.find((entry) => entry.shipId === selectedShipId) ?? data.holds[0];
  const station = data.stations.find((entry) => entry.id === hold?.stationId);
  const affordable = (amount: string) => BigInt(data.balanceMinorUnits) >= BigInt(amount);

  async function run(action: string, body: Record<string, string>, success: string) {
    if (!csrfToken || saving) return;
    const fingerprint = action + JSON.stringify(body);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setSaving(true);
    setMessage(null);
    try {
      await apiRequest("/api/research/" + action, {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: key },
      });
      setPending(null);
      setMessage({ text: success, failed: false });
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) setPending(null);
      setMessage({
        text: cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
        failed: true,
      });
    } finally {
      setSaving(false);
      await reload();
    }
  }

  const title = (blueprint: BlueprintView) => (
    <>
      <strong>{t(blueprint.itemName)}</strong>
      <span>{rarities[blueprint.rarity]}</span>
    </>
  );

  return (
    <section className="market-page">
      <h1>{t("Forschung und Baupläne")}</h1>
      <p>
        {t("Guthaben")}: <strong>{money(data.balanceMinorUnits)}</strong>
      </p>
      {message ? (
        <p
          className={message.failed ? "form-error" : "form-success"}
          role={message.failed ? "alert" : "status"}
        >
          {message.text}
        </p>
      ) : null}
      {data.holds.length > 1 && hold ? (
        <label>
          {t("Schiff")}{" "}
          <select value={hold.shipId} onChange={(event) => setShipId(event.target.value)}>
            {data.holds.map((entry) => (
              <option key={entry.shipId} value={entry.shipId}>
                {entry.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <article className="market-station">
        <h2>{t("Eigene Forschung")}</h2>
        <p>
          {t(
            "Du erforschst ein Thema nach dem anderen. Ergebnisse bleiben bei dir und kommen zu denen deiner Crew hinzu. Die Materialien stammen aus dem Frachtraum des gewählten Schiffs.",
          )}
        </p>
        <label>
          {t("Schwerpunkt")}{" "}
          <select
            value={data.focus ?? ""}
            disabled={saving || !csrfToken || data.running !== null}
            onChange={(event) =>
              void run("focus", { branch: event.target.value }, t("Schwerpunkt gewählt."))
            }
          >
            <option value="" disabled>
              {t("Kein Schwerpunkt")}
            </option>
            {data.branches.map((branch) => (
              <option key={branch} value={branch}>
                {branches[branch]}
              </option>
            ))}
          </select>
        </label>
        <p>
          <small>
            {fillIn(
              t("Dauer der Forschung: im Schwerpunkt {focus} %, in anderen Bereichen {other} %."),
              {
                focus: percentOf(rules?.focusFactor),
                other: percentOf(rules?.otherFactor),
              },
            )}
          </small>
        </p>
        <ul>
          {data.technologies.map((entry) => {
            const milestones = rules?.milestones;
            const milestone = milestones && milestoneState(entry.id, entry.level, milestones);
            const running = data.running?.technology === entry.id ? data.running : null;
            const missing = entry.requires.filter((required) => !required.met);
            const complete = entry.next.materials.every(
              (material) => (hold?.stock[material.itemId] ?? 0) >= material.quantity,
            );
            return (
              <li key={entry.id}>
                <div>
                  <strong>
                    {labels[entry.id].name} · {t("Stufe")} {entry.level}
                  </strong>
                  <span>
                    {branches[entry.branch]}: {labels[entry.id].effect}
                  </span>
                  {milestone?.reached ? (
                    <span>
                      ★ {t("Freigeschaltet")}:{" "}
                      {milestoneWords(entry.id, milestone.reached, milestones!)}
                    </span>
                  ) : null}
                  {milestone?.nextLevel ? (
                    <span>
                      ☆ {t("Meilenstein auf Stufe")} {milestone.nextLevel}:{" "}
                      {milestoneWords(entry.id, milestone.reached + 1, milestones!)}
                    </span>
                  ) : null}
                  {running ? (
                    <span role="status">
                      {t("Stufe")} {running.level}: {t("noch")}{" "}
                      {formatDuration(Math.max(0, (Date.parse(running.finishesAt) - now) / 1_000))}
                    </span>
                  ) : missing.length ? (
                    <small>
                      {t("Voraussetzung")}:{" "}
                      {missing
                        .map((required) => `${labels[required.id].name} ${required.level}`)
                        .join(", ")}
                    </small>
                  ) : (
                    <small>
                      {money(entry.next.creditsMinorUnits)} ·{" "}
                      {entry.next.materials
                        .map(
                          (material) =>
                            `${t(material.name)} ${hold?.stock[material.itemId] ?? 0}/${material.quantity}`,
                        )
                        .join(", ")}{" "}
                      · {formatDuration(entry.next.seconds)}
                    </small>
                  )}
                </div>
                {!running && !missing.length && hold ? (
                  <button
                    type="button"
                    disabled={
                      saving ||
                      !csrfToken ||
                      data.running !== null ||
                      !complete ||
                      !affordable(entry.next.creditsMinorUnits)
                    }
                    onClick={() =>
                      void run(
                        "start",
                        { technology: entry.id, shipId: hold.shipId },
                        t("Forschung begonnen."),
                      )
                    }
                  >
                    {t("Erforschen")}: {t("Stufe")} {entry.level + 1}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      </article>
      <article className="market-station">
        <h2>{t("Baupläne")}</h2>
        <p>
          {t(
            "Baupläne findest du bei gefährlichen Missionen und Anomalien oder kaufst sie an Stationen und von anderen Spielern. Nach dem Lernen ist der Bauplan verbraucht, das Rezept behältst du.",
          )}
        </p>
        {hold?.blueprints.length ? (
          <>
            <h3>{t("Im Frachtraum")}</h3>
            <ul>
              {hold.blueprints.map((blueprint) => (
                <li key={blueprint.recipeId}>
                  <div>{title(blueprint)}</div>
                  <button
                    type="button"
                    disabled={saving || !csrfToken || blueprint.known}
                    onClick={() =>
                      void run(
                        "blueprints/learn",
                        { shipId: hold.shipId, recipeId: blueprint.recipeId },
                        t("Rezept gelernt."),
                      )
                    }
                  >
                    {blueprint.known ? t("Bereits bekannt") : t("Lernen")}
                  </button>
                </li>
              ))}
            </ul>
          </>
        ) : null}
        <h3>{t("Gelernte Rezepte")}</h3>
        {data.blueprints.length ? (
          <ul>
            {data.blueprints.map((blueprint) => (
              <li key={blueprint.recipeId}>
                <div>{title(blueprint)}</div>
                <Link className="text-link" to="/ships">
                  {t("Zur Herstellung")}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("Du kennst noch keine besonderen Rezepte.")}</p>
        )}
        <h3>{station ? `${t("Angebote")}: ${station.name}` : t("Angebote")}</h3>
        {station && hold ? (
          <ul>
            {station.offers.map((offer) => (
              <li key={offer.recipeId}>
                <div>
                  {title(offer)}
                  <small>
                    {money(offer.priceMinorUnits)}
                    {offer.trusted
                      ? ""
                      : ` · ${t("Nötiger Ruf bei")} ${t(station.factionName)}: ${offer.requiredReputation}`}
                  </small>
                </div>
                <button
                  type="button"
                  disabled={
                    saving || !csrfToken || !offer.trusted || !affordable(offer.priceMinorUnits)
                  }
                  onClick={() =>
                    void run(
                      "blueprints/purchase",
                      { shipId: hold.shipId, recipeId: offer.recipeId },
                      t("Bauplan gekauft. Er liegt im Frachtraum."),
                    )
                  }
                >
                  {t("Kaufen")}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t("Zum Kaufen muss das Schiff an einer Station liegen.")}</p>
        )}
      </article>
    </section>
  );
}

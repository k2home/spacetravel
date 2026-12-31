import { useState } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { apiRequest } from "../api/http.js";
import { useGameRules } from "../api/gameRules.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { CombatReplay } from "./CombatReplay.js";
import { useEnemyWords } from "./enemyWords.js";

type Zone = "bow" | "port" | "starboard" | "aft";
type Encounters = ApiResponses["/api/encounters"];
type Encounter = Encounters["encounters"][number];
type Round = Encounter["rounds"][number];

function RoundText({ round }: { round: Round }) {
  const t = useTranslation();
  const zones: Record<Zone, string> = {
    bow: t("Bug beschädigt, Angriff halbiert"),
    port: t("Schilde beschädigt"),
    starboard: t("Sensoren beschädigt"),
    aft: t("Antrieb beschädigt, Schiff langsamer"),
  };
  const action =
    round.action === "boost"
      ? t("Schilde verstärkt")
      : round.action === "retreat"
        ? round.escaped
          ? t("Rückzug gelungen")
          : t("Rückzug misslungen")
        : `${round.action === "volley" ? t("Salve") : t("Treffer")}: ${round.dealt}`;
  const parts = [
    action,
    round.disabled === "weapons" ? t("Waffen des Gegners ausgefallen") : "",
    round.disabled === "drive" ? t("Antrieb des Gegners ausgefallen") : "",
    round.taken > 0 ? `${t("Erlittener Schaden")}: ${round.taken}` : "",
    round.damagedZone ? zones[round.damagedZone] : "",
  ];
  return <>{parts.filter(Boolean).join(" · ")}</>;
}

function Replay({ encounter, autoPlay = false }: { encounter: Encounter; autoPlay?: boolean }) {
  const { enemy, start, rounds, shipClass } = encounter;
  if (!start) return null;
  return (
    <CombatReplay
      shipClass={shipClass}
      enemyType={enemy.type ?? "raider"}
      rounds={rounds}
      start={start}
      enemyHull={enemy.maxHull}
      autoPlay={autoPlay}
    />
  );
}

/** Attacks that wait for a decision, and the last finished ones. */
export function EncounterPanel({
  condition,
  onChanged,
}: {
  /** Changes whenever a ship was stopped or continues. */
  condition: string;
  onChanged: () => Promise<void>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Encounters>(
    `/api/encounters?state=${encodeURIComponent(condition)}`,
  );
  const describe = useEnemyWords();
  const rules = useGameRules();
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState("");
  const outcomes = {
    waiting: t("Entscheidung nötig"),
    won: t("Gewonnen"),
    escaped: t("Entkommen"),
    rescued: t("Von Sicherheitskräften gerettet"),
    surrendered: t("Fracht abgegeben"),
    defeated: t("Besiegt"),
  };

  async function act(encounter: Encounter, action: string, target = "hull") {
    if (!csrfToken || saving) return;
    setSaving(true);
    setActionError("");
    try {
      // The round makes a repeated request harmless.
      await apiRequest("/api/encounters/action", {
        method: "POST",
        csrfToken,
        body: { encounterId: encounter.id, round: encounter.round, action, target },
      });
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await Promise.all([reload(), onChanged()]);
      setSaving(false);
    }
  }

  const waiting = data?.encounters.filter((entry) => entry.status === "waiting") ?? [];
  const finished = data?.encounters.filter((entry) => entry.status !== "waiting") ?? [];
  if (error || actionError || waiting.length || finished.length) {
    return (
      <section className="encounters" aria-label={t("Angriffe")}>
        <h2>{t("Angriffe")}</h2>
        {error || actionError ? (
          <p className="form-error" role="alert">
            {actionError || error?.message}
          </p>
        ) : null}
        {waiting.map((encounter) => {
          const button = (label: string, action: string, target?: string, disabled = false) => (
            <button
              type="button"
              className="secondary-button"
              disabled={saving || !csrfToken || disabled}
              onClick={() => void act(encounter, action, target)}
            >
              {label}
            </button>
          );
          const percent = encounter.retreatChance.toLocaleString(language, { style: "percent" });
          return (
            <article key={encounter.id}>
              <h3>
                {t(encounter.enemy.name)}: {encounter.shipName}
              </h3>
              <p>{t("Das Schiff wartet auf deine Entscheidung. Die Reise ruht so lange.")}</p>
              {encounter.enemy.type ? <p>{describe(encounter.enemy.type)}</p> : null}
              <Replay encounter={encounter} autoPlay />
              <dl>
                <dt>{t("Deine Schilde")}</dt>
                <dd>
                  {encounter.shield} / {encounter.maxShield}
                </dd>
                <dt>{t("Deine Hülle")}</dt>
                <dd>
                  {encounter.hull} / {encounter.maxHull}
                </dd>
                <dt>{t("Deine Energie")}</dt>
                <dd>
                  {encounter.energy} / {encounter.maxEnergy}
                </dd>
                <dt>{t("Dein Angriff")}</dt>
                <dd>
                  {encounter.attack}
                  {encounter.weakness && encounter.weakness === encounter.weapon
                    ? ` (${t("passende Waffe")})`
                    : encounter.resistance && encounter.resistance === encounter.weapon
                      ? ` (${t("unpassende Waffe")})`
                      : ""}
                </dd>
                <dt>{t("Hülle des Gegners")}</dt>
                <dd>
                  {encounter.enemy.hull} / {encounter.enemy.maxHull}
                </dd>
                <dt>{t("Angriff des Gegners")}</dt>
                <dd>
                  {encounter.enemy.attack}
                  {encounter.enemy.weaponsDisabled ? ` (${t("Waffen ausgefallen")})` : ""}
                </dd>
              </dl>
              {encounter.lossChance > 0 ? (
                <p>
                  {t("Gefahr des Schiffsverlusts nach einer Niederlage")}:{" "}
                  <strong>
                    {encounter.lossChance.toLocaleString(language, {
                      style: "percent",
                      maximumFractionDigits: 1,
                    })}
                  </strong>
                </p>
              ) : null}
              <div className="encounter-actions">
                {button(t("Angreifen"), "attack")}
                {button(
                  `${t("Salve")} (−${rules?.combat.volleyEnergy ?? "–"} ${t("Energie")})`,
                  "volley",
                  undefined,
                  !encounter.volleyAvailable,
                )}
                {button(
                  t("Auf Waffen zielen"),
                  "attack",
                  "weapons",
                  encounter.enemy.weaponsDisabled,
                )}
                {button(t("Auf Antrieb zielen"), "attack", "drive", encounter.enemy.driveDisabled)}
                {button(
                  `${t("Schilde verstärken")} (−${rules?.combat.boostEnergy ?? "–"} ${t("Energie")})`,
                  "boost",
                  undefined,
                  !encounter.boostAvailable,
                )}
                {button(`${t("Rückzug")} (${percent})`, "retreat")}
                {button(t("Automatisch kämpfen"), "auto")}
                {encounter.enemy.kind === "drones"
                  ? null
                  : button(t("Gesamte Fracht abgeben"), "surrender")}
              </div>
              <ol>
                {encounter.rounds.map((round, index) => (
                  <li key={index}>
                    <RoundText round={round} />
                  </li>
                ))}
              </ol>
            </article>
          );
        })}
        {finished.length ? (
          <details open={waiting.length === 0 && finished.length === 1}>
            <summary>
              {t("Frühere Angriffe")} ({finished.length})
            </summary>
            <ul>
              {finished.map((encounter) => (
                <li key={encounter.id}>
                  <span>
                    {new Date(encounter.startedAt).toLocaleString(language, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}
                    : {encounter.shipName || t("Verkauftes Schiff")}, {t(encounter.enemy.name)},{" "}
                    <strong>{outcomes[encounter.status]}</strong>
                    {encounter.loot.length
                      ? `. ${t("Beute")}: ${encounter.loot
                          .map((item) => `${item.quantity} × ${t(item.itemName)}`)
                          .join(", ")}`
                      : ""}
                    {encounter.destroyed
                      ? `. ${t("Schiff zerstört. Du kannst es unter Schiffe wiederherstellen.")}`
                      : ""}
                    {encounter.status === "defeated" && !encounter.destroyed
                      ? `. ${t("Fracht verloren, Schiff geborgen")}: ${encounter.recoveryCredits} Credits`
                      : ""}
                  </span>
                  {encounter.start ? (
                    <details>
                      <summary>{t("Kampf ansehen")}</summary>
                      <Replay encounter={encounter} />
                    </details>
                  ) : null}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    );
  }
  return null;
}

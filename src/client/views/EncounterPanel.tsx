import { useState } from "react";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Zone = "bow" | "port" | "starboard" | "aft";
type Round = {
  action: "attack" | "boost" | "retreat";
  target: "hull" | "weapons" | "drive" | null;
  dealt: number;
  taken: number;
  disabled: "weapons" | "drive" | null;
  damagedZone: Zone | null;
  escaped: boolean;
};
type Encounter = {
  id: string;
  shipName: string;
  destinationName: string;
  status: "waiting" | "won" | "escaped" | "surrendered" | "defeated" | "rescued";
  round: number;
  enemy: {
    kind?: "pirates" | "drones";
    name: string;
    hull: number;
    maxHull: number;
    attack: number;
    weaponsDisabled: boolean;
    driveDisabled: boolean;
  };
  shield: number;
  maxShield: number;
  hull: number;
  maxHull: number;
  attack: number;
  retreatChance: number;
  boostAvailable: boolean;
  lossChance: number;
  destroyed: boolean;
  rounds: Round[];
  loot: Array<{ itemName: string; quantity: number }>;
  recoveryCredits: number;
  startedAt: string;
};

function RoundText({ round }: { round: Round }) {
  const t = useTranslation();
  const zones: Record<Zone, string> = {
    bow: t("Bug beschädigt, Angriff halbiert"),
    port: t("Backbord beschädigt"),
    starboard: t("Steuerbord beschädigt"),
    aft: t("Antrieb beschädigt, Schiff langsamer"),
  };
  const action =
    round.action === "boost"
      ? t("Schilde verstärkt")
      : round.action === "retreat"
        ? round.escaped
          ? t("Rückzug gelungen")
          : t("Rückzug misslungen")
        : `${t("Treffer")}: ${round.dealt}`;
  const parts = [
    action,
    round.disabled === "weapons" ? t("Waffen des Gegners ausgefallen") : "",
    round.disabled === "drive" ? t("Antrieb des Gegners ausgefallen") : "",
    round.taken > 0 ? `${t("Erlittener Schaden")}: ${round.taken}` : "",
    round.damagedZone ? zones[round.damagedZone] : "",
  ];
  return <>{parts.filter(Boolean).join(" · ")}</>;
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
  const { data, error, reload } = useApiResource<{ encounters: Encounter[] }>(
    "/api/encounters?state=" + encodeURIComponent(condition),
  );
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
              <dl>
                <dt>{t("Deine Schilde")}</dt>
                <dd>
                  {encounter.shield} / {encounter.maxShield}
                </dd>
                <dt>{t("Deine Hülle")}</dt>
                <dd>
                  {encounter.hull} / {encounter.maxHull}
                </dd>
                <dt>{t("Dein Angriff")}</dt>
                <dd>{encounter.attack}</dd>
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
                  t("Auf Waffen zielen"),
                  "attack",
                  "weapons",
                  encounter.enemy.weaponsDisabled,
                )}
                {button(t("Auf Antrieb zielen"), "attack", "drive", encounter.enemy.driveDisabled)}
                {button(t("Schilde verstärken"), "boost", undefined, !encounter.boostAvailable)}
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

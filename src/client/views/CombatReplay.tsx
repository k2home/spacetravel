import { useEffect, useState } from "react";
import { paintColours, type Paint } from "../../shared/paint.js";
import { shipDesigns, type ShipDesignId } from "../components/ShipSchematic.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import type { EnemyType } from "./enemyWords.js";

export interface ReplayRound {
  readonly action: "attack" | "volley" | "boost" | "retreat";
  readonly dealt: number;
  readonly taken: number;
  readonly escaped: boolean;
  readonly after?: { readonly shield: number; readonly hull: number; readonly enemyHull: number };
}

const stepMs = 1_100;
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const enemyShapes: Record<EnemyType, string> = {
  raider: "M-34 0 L6 -16 L30 -28 L22 -8 L34 0 L22 8 L30 28 L6 16 Z",
  swarm:
    "M-30 0 L-12 -7 L-16 0 L-12 7 Z M-8 -24 L10 -31 L6 -24 L10 -17 Z M-8 24 L10 17 L6 24 L10 31 Z M14 -8 L32 -15 L28 -8 L32 -1 Z M16 12 L34 5 L30 12 L34 19 Z",
  armoured:
    "M-36 -8 L-20 -22 L24 -22 L34 -12 L34 12 L24 22 L-20 22 L-36 8 Z M-14 -10 L16 -10 L16 10 L-14 10 Z",
  jammer: "M-26 -26 Q-6 0 -26 26 L-16 26 Q0 12 8 8 L30 14 L30 -14 L8 -8 Q0 -12 -16 -26 Z",
  drones:
    "M-22 0 L-13 -15 L4 -15 L13 0 L4 15 L-13 15 Z M8 -24 L14 -34 L26 -34 L32 -24 L26 -14 L14 -14 Z M8 24 L14 14 L26 14 L32 24 L26 34 L14 34 Z",
};

function Bar({
  x,
  y,
  label,
  value,
  max,
  kind,
}: {
  x: number;
  y: number;
  label: string;
  value: number;
  max: number;
  kind: string;
}) {
  const width = 120;
  return (
    <g>
      <text x={x} y={y - 4}>
        {label} {value}
      </text>
      <rect className="replay-bar" x={x} y={y} width={width} height="6" rx="3" />
      <rect
        className={`replay-bar-${kind}`}
        x={x}
        y={y}
        width={width * Math.min(1, value / Math.max(1, max))}
        height="6"
        rx="3"
      />
    </g>
  );
}

/** The fight as a short animation. New rounds of a running fight play by themselves. */
export function CombatReplay({
  shipClass,
  paint,
  enemyType,
  rounds,
  start,
  enemyHull,
  autoPlay,
}: {
  shipClass: ShipDesignId;
  paint: Paint | null;
  enemyType: EnemyType;
  rounds: readonly ReplayRound[];
  start: { readonly shield: number; readonly hull: number };
  enemyHull: number;
  autoPlay: boolean;
}) {
  const t = useTranslation();
  /** Rounds that have been shown. */
  const [shown, setShown] = useState(() => (autoPlay && !calm() ? 0 : rounds.length));
  const [playing, setPlaying] = useState(autoPlay && !calm());
  const count = rounds.length;

  // A new round continues where the animation has stopped.
  useEffect(() => {
    if (calm()) setShown(count);
    else setPlaying(true);
  }, [count]);
  useEffect(() => {
    if (!playing) return;
    if (shown >= count) {
      setPlaying(false);
      return;
    }
    const timer = window.setTimeout(() => setShown(shown + 1), shown === 0 ? 300 : stepMs);
    return () => window.clearTimeout(timer);
  }, [playing, shown, count]);

  if (count === 0 || !rounds.every((round) => round.after)) return null;
  const round = rounds[shown - 1];
  const now = round?.after ?? { ...start, enemyHull };
  const destroyed = now.enemyHull <= 0;
  const escaped = round?.escaped ?? false;
  return (
    <figure className="combat-replay">
      <svg viewBox="0 0 400 170" role="img" aria-label={t("Kampfverlauf")}>
        {[18, 61, 97, 143, 188, 214, 251, 306, 342, 383].map((x, index) => (
          <circle key={x} className="replay-star" cx={x} cy={(index * 53 + 17) % 165} r="1" />
        ))}
        <g
          className={`replay-ship${escaped ? " replay-escape" : ""}${now.hull <= 0 ? " replay-lost" : ""}`}
        >
          <g transform="translate(80 84) rotate(90) scale(0.26) translate(-120 -220)">
            <path d={shipDesigns[shipClass].wings} className="replay-own" />
            <path
              d={shipDesigns[shipClass].hull}
              className="replay-own"
              {...(paint ? { style: { fill: paintColours[paint.colour]?.hex } } : {})}
            />
          </g>
          {now.shield > 0 ? (
            <ellipse className="replay-shield" cx="80" cy="84" rx="66" ry="40" />
          ) : null}
        </g>
        <g
          transform="translate(320 84)"
          className={`replay-enemy${destroyed ? " replay-lost" : ""}`}
        >
          <path d={enemyShapes[enemyType]} />
        </g>
        {/* The key restarts the animation for every round. */}
        <g key={shown}>
          {round && round.dealt > 0 ? (
            <>
              <line
                className={`replay-shot${round.action === "volley" ? " replay-volley" : ""}`}
                x1="136"
                y1="84"
                x2="292"
                y2="84"
              />
              <text className="replay-hit" x="320" y="42" textAnchor="middle">
                −{round.dealt}
              </text>
            </>
          ) : null}
          {round && round.taken > 0 ? (
            <>
              <line className="replay-answer" x1="290" y1="94" x2="130" y2="94" />
              <text className="replay-hit replay-hit-own" x="80" y="42" textAnchor="middle">
                −{round.taken}
              </text>
            </>
          ) : null}
          {round?.action === "boost" ? (
            <ellipse className="replay-boost" cx="80" cy="84" rx="70" ry="44" />
          ) : null}
          {destroyed ? <circle className="replay-blast" cx="320" cy="84" r="34" /> : null}
        </g>
        <Bar
          x={20}
          y={142}
          label={t("Schilde")}
          value={now.shield}
          max={Math.max(start.shield, now.shield)}
          kind="shield"
        />
        <Bar x={20} y={162} label={t("Hülle")} value={now.hull} max={start.hull} kind="hull" />
        <Bar
          x={260}
          y={162}
          label={t("Gegner")}
          value={now.enemyHull}
          max={enemyHull}
          kind="enemy"
        />
      </svg>
      <figcaption>
        <span aria-live="polite">
          {t("Runde")} {shown} / {count}
        </span>
        <button
          type="button"
          className="secondary-button"
          disabled={playing}
          onClick={() => {
            setShown(0);
            setPlaying(true);
          }}
        >
          {t("Kampf abspielen")}
        </button>
      </figcaption>
    </figure>
  );
}

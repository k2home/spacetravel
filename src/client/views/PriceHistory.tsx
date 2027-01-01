import { useState } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { useApiResource } from "../api/useApiResource.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type History = ApiResponses["/api/market/history"];
const chart = { width: 560, height: 170, left: 8, right: 76, top: 14, bottom: 24 } as const;

function PriceCurve({
  points,
  money,
}: {
  points: Array<{ at: number; price: string }>;
  money: (minorUnits: string) => string;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const [active, setActive] = useState<number | null>(null);
  const values = points.map((point) => Number(point.price));
  const low = Math.min(...values);
  const high = Math.max(...values);
  const first = points[0]!.at;
  const span = Math.max(1, points.at(-1)!.at - first);
  const { width, height, left, right, top, bottom } = chart;
  const x = (at: number) => left + ((at - first) / span) * (width - left - right);
  const y = (value: number) =>
    high === low
      ? (top + height - bottom) / 2
      : top + ((high - value) / (high - low)) * (height - top - bottom);
  const day = (at: number) =>
    new Date(at).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  const shown = active ?? points.length - 1;
  const point = points[shown]!;
  const seek = (clientX: number, box: DOMRect) => {
    const at =
      first + (((clientX - box.left) / box.width) * width - left) * (span / (width - left - right));
    const gaps = points.map((entry) => Math.abs(entry.at - at));
    setActive(gaps.indexOf(Math.min(...gaps)));
  };
  return (
    <figure className="price-curve">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        tabIndex={0}
        aria-label={`${t("Preisverlauf")}: ${t("niedrigster Preis")} ${money(String(low))}, ${t("höchster Preis")} ${money(String(high))}`}
        onPointerMove={(event) => seek(event.clientX, event.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setActive(null)}
        onBlur={() => setActive(null)}
        onKeyDown={(event) => {
          const step = event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
          if (step) setActive(Math.min(points.length - 1, Math.max(0, shown + step)));
        }}
      >
        {(high === low ? [low] : [high, low]).map((value) => (
          <g key={value}>
            <line className="grid" x1={left} x2={width - right} y1={y(value)} y2={y(value)} />
            <text x={width - right + 10} y={y(value) + 4}>
              {money(String(value)).split(" ")[0]}
            </text>
          </g>
        ))}
        <polyline
          points={points.map((entry) => `${x(entry.at)},${y(Number(entry.price))}`).join(" ")}
        />
        {active === null ? null : (
          <line className="grid" x1={x(point.at)} x2={x(point.at)} y1={top} y2={height - bottom} />
        )}
        <circle cx={x(point.at)} cy={y(Number(point.price))} r="4.5" />
        <text x={left} y={height - 6}>
          {day(first)}
        </text>
        <text x={width - right} y={height - 6} textAnchor="end">
          {day(points.at(-1)!.at)}
        </text>
      </svg>
      <figcaption>
        {day(point.at)}: <strong>{money(point.price)}</strong>
      </figcaption>
    </figure>
  );
}

/** What the station paid for one good during the last days. It is loaded when opened. */
export function PriceHistory({
  stationId,
  items,
  money,
}: {
  stationId: string;
  items: ReadonlyArray<{ id: string; name: string }>;
  money: (minorUnits: string) => string;
}) {
  const t = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t("Preisverlauf")}</summary>
      {open ? <Curves stationId={stationId} items={items} money={money} /> : null}
    </details>
  );
}

function Curves({ stationId, items, money }: Parameters<typeof PriceHistory>[0]) {
  const t = useTranslation();
  const { data, error } = useApiResource<History>(`/api/market/history?stationId=${stationId}`);
  const [chosen, setChosen] = useState("");
  if (error) {
    return (
      <p className="form-error" role="alert">
        {error.message}
      </p>
    );
  }
  if (!data) return <p role="status">{t("Preisverlauf wird geladen …")}</p>;
  if (data.points.length < 2) {
    return <p>{t("Für diese Region gibt es noch keinen Verlauf. Er füllt sich mit der Zeit.")}</p>;
  }
  const known = Object.keys(data.points.at(-1)!.prices);
  const itemId = known.includes(chosen) ? chosen : known[0]!;
  return (
    <>
      <label>
        {t("Ware")}
        <select value={itemId} onChange={(event) => setChosen(event.target.value)}>
          {known.map((id) => (
            <option key={id} value={id}>
              {t(items.find((item) => item.id === id)?.name ?? id)}
            </option>
          ))}
        </select>
      </label>
      <PriceCurve
        key={itemId}
        points={data.points.flatMap(({ at, prices }) =>
          prices[itemId] ? [{ at: Date.parse(at), price: prices[itemId] }] : [],
        )}
        money={money}
      />
      <small>{t("Gezeigt wird, was die Station für eine Einheit gezahlt hat.")}</small>
    </>
  );
}

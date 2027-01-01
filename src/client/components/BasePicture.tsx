import type { ModuleKind, SiteKind } from "../views/basesModel.js";
import "./BasePicture.css";

type Extension = Exclude<ModuleKind, "core">;

/** Each drawing stands on the line y = 0 and is at most 22 wide. */
const drawings: Record<Extension, React.ReactNode> = {
  storage: (
    <>
      <path d="M-9 0V-13a4 3 0 0 1 8 0V0Z" />
      <path d="M1 0V-18a4 3 0 0 1 8 0V0Z" />
      <path className="base-detail" d="M-9 -7h8M1 -7h8M1 -13h8" />
    </>
  ),
  extractor: (
    <>
      <path d="M-8 0 L-2 -24 H2 L8 0Z" />
      <path className="base-detail" d="M-6.5 -6h13M-5 -12h10M-3.5 -18h7M0 -24V4" />
      <circle className="base-light" cy="-26" r="1.6" />
    </>
  ),
  factory: (
    <>
      <path d="M-10 0V-11l6 -4v4l6 -4v4l6 -4V0Z" />
      <path d="M5 -13V-23h3V0" />
      <path className="base-detail" d="M-7 -5h3M-1 -5h3" />
    </>
  ),
  lab: (
    <>
      <path d="M-9 0a9 11 0 0 1 18 0Z" />
      <path className="base-detail" d="M0 -11V-20M-4 -19a5 4 0 0 0 8 0" />
      <circle className="base-light" cy="-21" r="1.6" />
    </>
  ),
  defense: (
    <>
      <path d="M-8 0 L-5 -9 H5 L8 0Z" />
      <path d="M-5 -9a5 5 0 0 1 10 0Z" />
      <path className="base-barrel" d="M2 -12 L11 -19M-1 -13 L8 -20" />
    </>
  ),
  trade: (
    <>
      <path d="M-11 0V-4H11V0Z" />
      <path className="base-detail" d="M-6 -4V-16M6 -4V-16M-8 -16H8" />
      <path d="M-4 -6 L0 -14 L4 -6Z" />
    </>
  ),
};

const spacing = 25;

/** Shows what has been built so far. Modules alternate between both sides of the centre. */
export function BasePicture({
  kind,
  modules,
  label,
}: {
  kind: SiteKind;
  modules: ReadonlyArray<{ kind: ModuleKind; completed: boolean }>;
  label: string;
}) {
  const extensions = modules.filter((module) => module.kind !== "core");
  const reach = 28 + Math.ceil(extensions.length / 2) * spacing + (kind === "orbital" ? 16 : 0);
  const ready = modules.some((module) => module.kind === "core" && module.completed);
  return (
    <svg
      className={`base-picture base-picture-${kind}`}
      viewBox={`${-reach} -38 ${2 * reach} 48`}
      style={{ aspectRatio: `${2 * reach} / 48` }}
      role="img"
      aria-label={label}
    >
      {kind === "surface" ? (
        <path className="base-ground" d={`M${-reach + 2} 1H${reach - 2}`} />
      ) : (
        <>
          <path className="base-ground" d={`M${-reach + 16} 1H${reach - 16}`} />
          {[-1, 1].map((side) => (
            <g key={side} transform={`translate(${side * (reach - 9)} 1)`}>
              <path className="base-panel" d="M-7 -14H7V-2H-7ZM-7 2H7V9H-7Z" />
              <path className="base-detail" d="M0 -14V9" />
            </g>
          ))}
        </>
      )}
      <g className={ready ? "base-core" : "base-core base-unfinished"}>
        {kind === "surface" ? (
          <>
            <path d="M-17 0a17 19 0 0 1 34 0Z" />
            <path className="base-detail" d="M-12 -9H12M-7 -16H7M0 -19V-28" />
            <circle className="base-light" cy="-29" r="1.8" />
          </>
        ) : (
          <>
            <ellipse cy="-9" rx="18" ry="6" />
            <path d="M-8 1V-20a8 6 0 0 1 16 0V1Z" />
            <path className="base-detail" d="M-4 -19H4M-4 -13H4M-4 -5H4M0 -26V-32" />
            <circle className="base-light" cy="-33" r="1.8" />
          </>
        )}
      </g>
      {extensions.map((module, index) => {
        const side = index % 2 ? -1 : 1;
        const x = side * (32 + Math.floor(index / 2) * spacing);
        return (
          <g
            key={index}
            transform={`translate(${x} 0)`}
            className={`base-module-${module.kind}${module.completed ? "" : " base-unfinished"}`}
          >
            {drawings[module.kind as Extension]}
          </g>
        );
      })}
    </svg>
  );
}

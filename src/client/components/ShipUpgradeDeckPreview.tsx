import "./ShipUpgradeDeckPreview.css";

export const shipUpgradeDeckSlots = [
  { id: "drive", label: "Antrieb", points: "145,92 205,75 247,98 187,117" },
  { id: "reactor", label: "Reaktor", points: "220,70 280,53 322,76 262,94" },
  { id: "cargo", label: "Fracht", points: "185,125 245,108 287,131 227,150" },
  { id: "utility", label: "Utility", points: "260,103 320,86 362,109 302,128" },
] as const;

export function ShipUpgradeDeckPreview({
  label,
  slotLabels,
}: {
  label: string;
  slotLabels: Readonly<Record<(typeof shipUpgradeDeckSlots)[number]["id"], string>>;
}) {
  return (
    <svg
      className="ship-upgrade-deck"
      viewBox="0 0 460 260"
      role="img"
      aria-label={label}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        <linearGradient id="upgrade-deck-top" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#829eb9" />
          <stop offset="100%" stopColor="#263e59" />
        </linearGradient>
        <linearGradient id="upgrade-deck-side" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#314c68" />
          <stop offset="100%" stopColor="#142437" />
        </linearGradient>
      </defs>
      <path className="upgrade-deck-shadow" d="M56 87 L270 23 L420 104 L205 180 Z" />
      <path className="upgrade-deck-side" d="M56 87 L205 180 L205 226 L56 133 Z" />
      <path className="upgrade-deck-side" d="M205 180 L420 104 L420 150 L205 226 Z" />
      <path className="upgrade-deck-top" d="M56 87 L270 23 L420 104 L205 180 Z" />
      <path className="upgrade-deck-spine" d="M132 64 L281 143 M202 43 L351 121" />
      <path className="upgrade-deck-spine" d="M113 111 L327 47 M148 132 L362 68" />
      {shipUpgradeDeckSlots.map((slot) => (
        <g className="upgrade-deck-slot" key={slot.id}>
          <polygon points={slot.points} />
          <text x="0" y="0" transform={slot.id === "drive" ? "translate(195 103)" : slot.id === "reactor" ? "translate(270 80)" : slot.id === "cargo" ? "translate(235 137)" : "translate(310 115)"}>
            {slotLabels[slot.id]}
          </text>
        </g>
      ))}
      <path className="upgrade-deck-nose" d="M56 87 L270 23 L420 104 L205 180 Z" />
    </svg>
  );
}

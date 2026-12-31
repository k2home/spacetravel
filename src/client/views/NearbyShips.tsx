import { useTranslation } from "../preferences/PreferencesProvider.js";

export type Nearby = {
  systems: Array<{
    systemId: string;
    count: number;
    ships: Array<{ id: string; name: string; class: string; owner: string }>;
  }>;
};

const classNames: Record<string, string> = { scout: "Aufklärer", courier: "Kurier" };

/** Ships of other players in a system where the player has a ship as well. */
export function NearbyShips({ nearby }: { nearby: Nearby["systems"][number] | undefined }) {
  const t = useTranslation();
  if (!nearby) return null;
  return (
    <details className="nearby-ships">
      <summary>
        {t("Schiffe anderer Spieler")} ({nearby.count})
      </summary>
      <ul className="system-list">
        {nearby.ships.map((ship) => (
          <li key={ship.id}>
            <span>
              {ship.name} ({t(classNames[ship.class] ?? "Fregatte")})
            </span>
            <small>{ship.owner}</small>
          </li>
        ))}
      </ul>
      {nearby.count > nearby.ships.length ? (
        <p>
          {t("und weitere")}: {nearby.count - nearby.ships.length}
        </p>
      ) : null}
    </details>
  );
}

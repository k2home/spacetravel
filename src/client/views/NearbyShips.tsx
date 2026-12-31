import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

export type Nearby = {
  systems: Array<{
    systemId: string;
    count: number;
    ships: Array<{ id: string; name: string; class: string; owner: string }>;
  }>;
  npcs: Array<{
    systemId: string;
    ships: Array<{
      id: string;
      name: string;
      role: "trader" | "miner" | "patrol" | "explorer";
      faction: string;
      leavesAt: string;
    }>;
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

/** Ships of the factions. They come and go on their own. */
export function NpcShips({ ships }: { ships: Nearby["npcs"][number]["ships"] | undefined }) {
  const t = useTranslation();
  const { language } = usePreferences();
  if (!ships?.length) return null;
  const roles = {
    trader: t("Händler"),
    miner: t("Bergbauschiff"),
    patrol: t("Patrouille"),
    explorer: t("Forschungsschiff"),
  };
  return (
    <details className="nearby-ships">
      <summary>
        {t("Schiffe der Fraktionen")} ({ships.length})
      </summary>
      <ul className="system-list">
        {ships.map((ship) => (
          <li key={ship.id}>
            <span>
              {ship.name} ({roles[ship.role]})
            </span>
            <small>
              {t(ship.faction)} · {t("fliegt weiter")}:{" "}
              {new Date(ship.leavesAt).toLocaleTimeString(language, {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </small>
          </li>
        ))}
      </ul>
    </details>
  );
}

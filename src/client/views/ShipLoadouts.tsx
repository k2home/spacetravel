import { useState } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { useApiResource } from "../api/useApiResource.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { shipClassName } from "./shipClasses.js";

/** Saved sets of modules. What is missing has to be in the hold before a set can be fitted. */
export function ShipLoadouts({
  ship,
  stored,
  names,
  free,
  disabled,
  onChange,
}: {
  ship: {
    readonly id: string;
    readonly class: string;
    readonly crewId?: string;
    readonly modules: Readonly<Record<string, string | null>>;
  };
  /** Modules in the hold of this ship. */
  stored: readonly string[];
  names: ReadonlyMap<string, string>;
  /** Basic equipment that is always available. */
  free: ReadonlySet<string>;
  disabled: boolean;
  onChange: (path: string, method: "POST" | "DELETE", body: object) => Promise<boolean>;
}) {
  const t = useTranslation();
  const { data, reload } =
    useApiResource<ApiResponses["/api/ships/loadouts"]>("/api/ships/loadouts");
  const [name, setName] = useState("");
  const change = async (...input: Parameters<typeof onChange>) => {
    const done = await onChange(...input);
    await reload();
    return done;
  };
  const present = Object.values(ship.modules).filter((id): id is string => id !== null);
  const missing = (modules: Readonly<Record<string, string | null | undefined>>) =>
    Object.values(modules).filter(
      (id): id is string => !!id && !free.has(id) && !present.includes(id) && !stored.includes(id),
    );
  const fitting = data?.loadouts.filter((entry) => entry.shipClass === ship.class) ?? [];
  const others = (data?.loadouts.length ?? 0) - fitting.length;
  return (
    <section className="ship-loadouts">
      <h3>{t("Gespeicherte Ausrüstungen")}</h3>
      {fitting.length ? (
        <ul>
          {fitting.map((entry) => {
            const lacking = missing(entry.modules);
            const list = Object.values(entry.modules).filter((id): id is string => id !== null);
            return (
              <li key={entry.id}>
                <span>
                  <strong>{entry.name}</strong>
                  <small>
                    {list.length
                      ? list.map((id) => t(names.get(id) ?? id)).join(", ")
                      : t("Keine Module eingebaut")}
                  </small>
                  {lacking.length ? (
                    <small className="compatibility-no">
                      {t("Fehlt im Frachtraum")}:{" "}
                      {lacking.map((id) => t(names.get(id) ?? id)).join(", ")}
                    </small>
                  ) : null}
                </span>
                <span className="ship-loadout-actions">
                  <button
                    type="button"
                    disabled={disabled || lacking.length > 0 || ship.crewId !== undefined}
                    onClick={() =>
                      void change("/api/ships/loadouts/apply", "POST", {
                        shipId: ship.id,
                        loadoutId: entry.id,
                      })
                    }
                  >
                    {t("Einbauen")}
                  </button>
                  <button
                    type="button"
                    disabled={disabled}
                    aria-label={`${t("Löschen")}: ${entry.name}`}
                    onClick={() =>
                      void change("/api/ships/loadouts", "DELETE", { loadoutId: entry.id })
                    }
                  >
                    {t("Löschen")}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>
          {t("Speichere die eingebauten Module als Set, um sie später mit einem Klick einzubauen.")}
        </p>
      )}
      {others > 0 ? (
        <small>
          {t("Sets für andere Schiffsklassen")}: {others} ({t("dieses Schiff")}:{" "}
          {t(shipClassName(ship.class))})
        </small>
      ) : null}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void change("/api/ships/loadouts", "POST", { shipId: ship.id, name }).then(
            (done) => done && setName(""),
          );
        }}
      >
        <label>
          {t("Name des Sets")}
          <input
            value={name}
            maxLength={40}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit" disabled={disabled || !name.trim()}>
          {t("Ausrüstung speichern")}
        </button>
      </form>
    </section>
  );
}

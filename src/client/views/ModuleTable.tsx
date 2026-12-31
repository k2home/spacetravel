import { useTranslation } from "../preferences/PreferencesProvider.js";

interface Entry {
  readonly id: string;
  readonly stats: Readonly<Record<string, number>>;
}

/** All modules of one kind side by side. The best value of every column stands out. */
export function ModuleTable<T extends Entry>({
  modules,
  installed,
  nameOf,
  priceOf,
}: {
  modules: readonly T[];
  installed: ReadonlyArray<string | null | undefined>;
  nameOf: (module: T) => string;
  priceOf: (module: T) => string;
}) {
  const t = useTranslation();
  const stats = [...new Set(modules.flatMap((module) => Object.keys(module.stats)))];
  if (modules.length < 2 || stats.length === 0) return null;
  const best = (stat: string) => Math.max(...modules.map((module) => module.stats[stat] ?? 0));
  return (
    <details className="module-table">
      <summary>{t("Alle Module dieser Art vergleichen")}</summary>
      <div>
        <table>
          <thead>
            <tr>
              <th scope="col">{t("Modul")}</th>
              {stats.map((stat) => (
                <th scope="col" key={stat}>
                  {t(stat)}
                </th>
              ))}
              <th scope="col">{t("Preis")}</th>
            </tr>
          </thead>
          <tbody>
            {modules.map((module) => (
              <tr key={module.id}>
                <th scope="row">
                  {nameOf(module)}
                  {installed.includes(module.id) ? ` (${t("eingebaut")})` : ""}
                </th>
                {stats.map((stat) => (
                  <td key={stat}>
                    {module.stats[stat] === best(stat) ? (
                      <strong>{module.stats[stat]}</strong>
                    ) : (
                      (module.stats[stat] ?? "–")
                    )}
                  </td>
                ))}
                <td>{priceOf(module)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

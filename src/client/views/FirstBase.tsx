import { Link } from "react-router-dom";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import { firstBaseSteps, type Bases, type FirstBaseStep } from "./basesModel.js";

/** What is still missing for the first base of one's own. Disappears once it produces. */
export function FirstBase({ data }: { data: Bases }) {
  const t = useTranslation();
  const steps = firstBaseSteps(data);
  if (!steps) return null;
  const words: Record<FirstBaseStep, { title: string; hint: string; link?: [string, string] }> = {
    credits: {
      title: t("Gebühr ansparen"),
      hint: t("Jeder Planet kostet einmalig eine Gebühr. Monde sind günstiger."),
      link: ["/missions", t("Missionen bringen Credits")],
    },
    beacon: {
      title: t("Besitzbake an Bord nehmen"),
      hint: t("Du stellst sie in der Werkstatt her. Sie muss im Frachtraum eines Schiffs liegen."),
      link: ["/ships", t("Zur Herstellung")],
    },
    planet: {
      title: t("Zu einem freien Planeten fliegen"),
      hint: t("Das System muss gescannt sein. Besondere Planeten haben eigene Vorteile."),
      link: ["/galaxy", t("Zur Sternenkarte")],
    },
    claim: {
      title: t("Planeten beanspruchen"),
      hint: t("Dein Schiff bleibt im System, bis die Reservierung abgelaufen ist."),
    },
    materials: {
      title: t("Material und Baukosten bereithalten"),
      hint: t("Das Material liegt in einem Schiff im System. Die Mengen stehen am Bauplatz."),
      link: ["/ships", t("Zur Herstellung")],
    },
    build: {
      title: t("Basis bauen"),
      hint: t("Der Bau läuft auch weiter, wenn dein Schiff abfliegt oder du nicht da bist."),
    },
    extractor: {
      title: t("Förderanlage bauen"),
      hint: t("Sie fördert jede Stunde Rohstoffe, auch während du nicht spielst."),
    },
  };
  const current = steps.find((step) => !step.done)?.id;
  return (
    <article className="market-station first-base" aria-labelledby="first-base">
      <h2 id="first-base">{t("Dein Weg zur ersten Basis")}</h2>
      <p>
        {steps.filter((step) => step.done).length} / {steps.length} {t("erledigt")}
      </p>
      <ol>
        {steps.map(({ id, done }) => {
          const { title, hint, link } = words[id];
          return (
            <li key={id} className={done ? "done" : id === current ? "current" : ""}>
              <span aria-hidden="true">{done ? "✓" : "○"}</span>
              <div>
                <strong>
                  {title}
                  {done ? <span className="sr-only"> ({t("erledigt")})</span> : null}
                </strong>
                {id === current ? (
                  <span>
                    {hint}{" "}
                    {link ? (
                      <Link className="text-link" to={link[0]}>
                        {link[1]}
                      </Link>
                    ) : null}
                  </span>
                ) : null}
              </div>
            </li>
          );
        })}
      </ol>
    </article>
  );
}

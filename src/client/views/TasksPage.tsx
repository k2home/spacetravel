import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";
type Task = { id: string; title: string; description: string; route: string; done: boolean };
const taskKey = "spacetravel.personal-tasks.v1";
const defaults: Omit<Task, "done">[] = [
  {
    id: "explore",
    title: "Einen Sektor erkunden",
    description: "Öffne die Sternenkarte, lade einen Sektor und wähle ein Sternensystem aus.",
    route: "/galaxy",
  },
  {
    id: "discover",
    title: "Eine Entdeckung registrieren",
    description:
      "Melde dich an und registriere die Entdeckung eines noch nicht entdeckten Systems.",
    route: "/galaxy",
  },
  {
    id: "security",
    title: "Aktive Sitzungen prüfen",
    description:
      "Kontrolliere die Sitzungen deines Kontos und widerrufe nicht mehr benötigte Zugänge.",
    route: "/account",
  },
  {
    id: "preferences",
    title: "Einstellungen anpassen",
    description: "Wähle Sprache, Schriftgröße und Audioeinstellungen.",
    route: "/settings",
  },
  {
    id: "codex",
    title: "Nachschlagewerk lesen",
    description: "Sieh dir die Grundlagen der wichtigsten Spielsysteme an.",
    route: "/codex",
  },
];
function readTasks(): Task[] {
  try {
    const raw = window.localStorage.getItem(taskKey);
    const saved = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    return defaults.map((task) => ({ ...task, done: saved[task.id] === true }));
  } catch {
    return defaults.map((task) => ({ ...task, done: false }));
  }
}
export function TasksPage() {
  const t = useTranslation();
  const [tasks, setTasks] = useState<Task[]>(readTasks);
  const [verified, setVerified] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let active = true;
    void apiRequest<{ sector: { systems: Array<{ id: string }> } }>("/api/world/sectors/preview?x=0&y=0&z=0")
      .then(async ({ sector }) => {
        if (!active) return;
        setVerified((previous) => ({ ...previous, explore: true }));
        const ids = sector.systems.map((system) => system.id);
        const result = await apiRequest<{ discoveries: Array<{ systemId: string }> }>("/api/world/systems/discoveries?ids=" + ids.join(","));
        if (active && result.discoveries.length > 0) setVerified((previous) => ({ ...previous, discover: true }));
      })
      .catch(() => {
        /* Keep the checklist usable while world data is unavailable. */
      });
    return () => {
      active = false;
    };
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem(
        taskKey,
        JSON.stringify(Object.fromEntries(tasks.map((task) => [task.id, task.done]))),
      );
    } catch {
      /* Checklist remains available for this visit. */
    }
  }, [tasks]);
  const isDone = (task: Task) => task.done || verified[task.id] === true;
  const done = tasks.filter(isDone).length;
  return (
    <section className="section-placeholder tasks-panel">
      <div className="eyebrow">{t("PERSÖNLICHER FORTSCHRITT")}</div>
      <h1>{t("Empfohlene nächste Schritte")}</h1>
      <p>
        {t(
          "Dein Fortschritt wird soweit möglich mit den serverseitig gespeicherten Entdeckungen abgeglichen. Weitere persönliche Ziele kannst du selbst abhaken.",
        )}
      </p>
      <div className="task-progress">
        <strong>
          {done} / {tasks.length}
        </strong>
        <span>{t("Schritte erledigt")}</span>
        <div className="task-progress-track">
          <span style={{ width: `${(done / tasks.length) * 100}%` }} />
        </div>
      </div>
      <div className="personal-task-list">
        {tasks.map((task) => (
          <article className="personal-task" key={task.id}>
            <label>
              <input
                type="checkbox"
                checked={isDone(task)}
                disabled={verified[task.id] === true}
                onChange={(event) =>
                  setTasks((previous) =>
                    previous.map((item) =>
                      item.id === task.id ? { ...item, done: event.target.checked } : item,
                    ),
                  )
                }
              />
              <span>
                <strong>{t(task.title)}</strong>
                <small>{t(task.description)}</small>
              </span>
            </label>
            <Link className="text-link" to={task.route}>
              {t("Öffnen")}
            </Link>
          </article>
        ))}
      </div>
      <button
        type="button"
        className="secondary-button"
        onClick={() => setTasks((previous) => previous.map((task) => ({ ...task, done: false })))}
      >
        {t("Checkliste zurücksetzen")}
      </button>
    </section>
  );
}

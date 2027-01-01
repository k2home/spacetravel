import { fillIn, percentOf, useGameRules } from "../api/gameRules.js";
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import {
  deliverable,
  shortageOf,
  useDevelopmentLabels,
  type Cost,
  type Development,
  type PlaceType,
  type StaffRole,
} from "./developmentModel.js";
import { formatMoney } from "./marketModel.js";
import { formatDuration } from "./travelModel.js";

type Run = (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;
type Section = { data: Development; now: number; run: Run };

const refreshMs = 30_000;

function useMoney(data: Development) {
  const { language } = usePreferences();
  return (amount: string) =>
    `${formatMoney(amount, data.currency.fractionDigits, language)} ${data.currency.name}`;
}

function CostText({ cost, factor = 1, data }: { cost: Cost; factor?: number; data: Development }) {
  const t = useTranslation();
  const money = useMoney(data);
  return (
    <small>
      {money(cost.creditsMinorUnits)} ·{" "}
      {cost.materials.map((entry) => `${entry.quantity} × ${t(entry.name)}`).join(", ")} ·{" "}
      {formatDuration(Math.ceil(cost.seconds * factor))}
    </small>
  );
}

function Finances({ data }: Section) {
  const t = useTranslation();
  const money = useMoney(data);
  const { hourlyMinorUnits, hoursLeft, warningHours, details } = data.finances;
  const kinds: Record<string, string> = {
    cash: t("Ein- und Auszahlungen"),
    storage: t("Crew-Lager"),
    base: t("Planeten und Basen"),
    ship: t("Schiffe der Crew"),
    research: t("Forschung"),
    staff: t("Personal"),
    project: t("Projekte"),
    trade: t("Handel"),
    production: t("Förderung"),
  };
  const { assets } = data;
  return (
    <article className="market-station">
      <h2>{t("Vermögen und laufende Kosten")}</h2>
      <p>
        {t("Crew-Kasse")}: <strong>{money(data.treasuryMinorUnits)}</strong>
        <br />
        {t("Laufende Kosten")}: {money(hourlyMinorUnits)} {t("pro Stunde")}
        {hoursLeft !== null ? (
          <>
            <br />
            {t("Das Geld reicht noch für etwa")}{" "}
            {hoursLeft < 48
              ? `${hoursLeft} ${t("Stunden")}`
              : `${Math.floor(hoursLeft / 24)} ${t("Tage")}`}
          </>
        ) : null}
      </p>
      {hoursLeft !== null && hoursLeft < warningHours ? (
        <p className="form-error" role="alert">
          {t("Die Crew-Kasse ist bald leer. Ohne Geld ruhen Personal und Förderung.")}
        </p>
      ) : null}
      <p>
        {[
          `${t("Planeten")}: ${assets.planets}`,
          `${t("Basen")}: ${assets.bases}`,
          `${t("Schiffe")}: ${assets.ships}`,
          `${t("Angestellte")}: ${assets.staff}`,
          `${t("Forschungsstufen")}: ${assets.research}`,
          `${t("Laufende Vorhaben")}: ${assets.runningResearch + assets.projects}`,
          `${t("Waren im Crew-Lager")}: ${assets.storedItems}`,
        ].join(" · ")}
      </p>
      {details ? (
        <details>
          <summary>{t("Wirtschaftsbericht der letzten 7 Tage")}</summary>
          <ul>
            {details.report.kinds.map((entry) => (
              <li key={entry.kind}>
                <span>{kinds[entry.kind] ?? entry.kind}</span>
                <span>
                  +{money(entry.incomeMinorUnits)} / −{money(entry.expensesMinorUnits)}
                </span>
              </li>
            ))}
            <li>
              <strong>{t("Gesamt")}</strong>
              <span>
                +{money(details.report.current.incomeMinorUnits)} / −
                {money(details.report.current.expensesMinorUnits)}
              </span>
            </li>
            <li>
              <span>{t("7 Tage davor")}</span>
              <span>
                +{money(details.report.previous.incomeMinorUnits)} / −
                {money(details.report.previous.expensesMinorUnits)}
              </span>
            </li>
          </ul>
          <p>
            {t("Gehälter")}: {money(details.wagesMinorUnits)} · {t("Förderanlagen")}:{" "}
            {money(details.extractorsMinorUnits)} {t("pro Stunde")}
          </p>
        </details>
      ) : null}
    </article>
  );
}

function Research({ data, now, run }: Section) {
  const t = useTranslation();
  const money = useMoney(data);
  const labels = useDevelopmentLabels();
  const mayStart = data.rights.includes("research");
  const lab = data.labs
    .filter((entry) => entry.free > 0)
    .sort((left, right) => left.durationFactor - right.durationFactor)[0];
  const branches = {
    production: t("Produktion"),
    resources: t("Rohstoffe"),
    organization: t("Organisation"),
  };
  const rules = useGameRules();
  const shortages = {
    money: t("In der Crew-Kasse fehlt Geld."),
    budget: t("Das übersteigt dein Forschungsbudget."),
    materials: t("Im Crew-Lager fehlen Materialien."),
  };
  return (
    <article className="market-station">
      <h2>{t("Forschung")}</h2>
      <p>
        {fillIn(
          t(
            "Ergebnisse gehören der Crew und nützen allen Mitgliedern. Jede Stufe bringt {percent} %, eine letzte Stufe gibt es nicht.",
          ),
          { percent: percentOf(rules?.technologyBonus) },
        )}{" "}
        {fillIn(
          t(
            "Je {every} Stufen bringt Bautechnik mehr Module je Crew-Basis (+{modules}) und Geologie mehr Bauplätze im Orbit (+{sites}).",
          ),
          {
            every: rules?.milestones.every,
            modules: rules?.milestones.baseModules,
            sites: rules?.milestones.orbitalSites,
          },
        )}
      </p>
      <p>
        {data.labs.length === 0
          ? t("Forschung braucht ein Labor in einer Basis der Crew.")
          : lab
            ? `${t("Freies Labor")}: ${lab.name}`
            : t("Alle Labore sind belegt.")}
        {mayStart && data.researchBudgetMinorUnits !== null
          ? ` · ${t("Dein Budget heute")}: ${money(data.researchBudgetMinorUnits)}`
          : ""}
      </p>
      <ul>
        {data.technologies.map((entry) => {
          const { name, effect } = labels.technologies[entry.id];
          const shortage = shortageOf(
            entry.next,
            data.treasuryMinorUnits,
            data.researchBudgetMinorUnits,
          );
          return (
            <li key={entry.id}>
              <div>
                <strong>
                  {name} · {t("Stufe")} {entry.level}
                </strong>
                <span>
                  {branches[entry.branch]}: {effect}
                </span>
                {entry.running ? (
                  <span role="status">
                    {t("Stufe")} {entry.level + 1}: {t("noch")}{" "}
                    {formatDuration((Date.parse(entry.running.finishesAt) - now) / 1_000)}
                  </span>
                ) : entry.missing.length ? (
                  <small>
                    {t("Voraussetzung")}:{" "}
                    {entry.requires
                      .filter((required) => entry.missing.includes(required.id))
                      .map(
                        (required) => `${labels.technologies[required.id].name} ${required.level}`,
                      )
                      .join(", ")}
                  </small>
                ) : (
                  <CostText cost={entry.next} factor={lab?.durationFactor ?? 1} data={data} />
                )}
                {mayStart && lab && !entry.running && !entry.missing.length && shortage ? (
                  <small>{shortages[shortage]}</small>
                ) : null}
              </div>
              {mayStart && lab && !entry.running && !entry.missing.length ? (
                <button
                  type="button"
                  disabled={shortage !== null}
                  onClick={() =>
                    void run(
                      "research",
                      { technology: entry.id, baseId: lab.baseId },
                      t("Forschung begonnen."),
                    )
                  }
                >
                  {t("Erforschen")}: {t("Stufe")} {entry.level + 1}
                </button>
              ) : null}
            </li>
          );
        })}
      </ul>
    </article>
  );
}

function Staff({ data, now, run }: Section) {
  const t = useTranslation();
  const money = useMoney(data);
  const labels = useDevelopmentLabels();
  const rules = useGameRules();
  const percent = percentOf(rules?.staffBonus);
  const [dismissing, setDismissing] = useState<string | null>(null);
  const { staff } = data;
  const roles: Record<StaffRole, { name: string; effect: string }> = {
    engineer: {
      name: t("Techniker"),
      effect: fillIn(t("beschleunigt Fabriken und Projekte um {percent} %"), { percent }),
    },
    scientist: {
      name: t("Forscher"),
      effect: fillIn(t("beschleunigt Forschung in einer Basis um {percent} %"), { percent }),
    },
    mechanic: { name: t("Bordmechaniker"), effect: t("macht Reparaturen eines Schiffs billiger") },
  };
  const places = [
    ...staff.places,
    ...data.projects
      .filter((project) => project.finishesAt === null)
      .map((project) => ({
        type: "project" as const,
        id: project.id,
        name: `${labels.projects[project.kind].name} ${project.level}`,
      })),
  ];
  const placeName = (place: { type: PlaceType; id: string }) =>
    place.type === "project"
      ? data.projects
          .filter((project) => project.id === place.id)
          .map((project) => `${labels.projects[project.kind].name} ${project.level}`)[0]
      : staff.places.find((entry) => entry.id === place.id)?.name;
  return (
    <article className="market-station">
      <h2>
        {t("Personal")} ({staff.people.length} / {staff.limit})
      </h2>
      <p>
        {fillIn(
          t(
            "Gehälter zahlt die Crew-Kasse jede Stunde von selbst. An einem Ort zählen bis zu {count} Angestellte eines Berufs.",
          ),
          { count: rules?.maxStaffPerPlace },
        )}
        {staff.people.length && !staff.resting
          ? ` ${t("Nächste Zahlung in")} ${formatDuration((Date.parse(staff.nextPaymentAt) - now) / 1_000)}.`
          : ""}
      </p>
      {staff.resting ? (
        <p className="form-error" role="alert">
          {t("Das Personal ruht, bis die Crew-Kasse das nächste Gehalt zahlen kann.")}
        </p>
      ) : null}
      {staff.people.length ? (
        <ul>
          {staff.people.map((person) => {
            const allowed = staff.roles.find((entry) => entry.role === person.role)!.workplaces;
            return (
              <li key={person.id}>
                <div>
                  <strong>{person.name}</strong>
                  <span>{roles[person.role].name}</span>
                  <small>
                    {person.place
                      ? (placeName(person.place) ?? person.placeName)
                      : t("Ohne Einsatzort")}
                  </small>
                </div>
                <div className="base-claims">
                  {data.rights.includes("staff_assign") ? (
                    <select
                      aria-label={`${t("Einsatzort von")} ${person.name}`}
                      value={person.place ? `${person.place.type}:${person.place.id}` : ""}
                      onChange={(event) => {
                        const [type, ...rest] = event.target.value.split(":");
                        void run(
                          "assign",
                          {
                            id: person.id,
                            placeType: type || null,
                            ...(type ? { placeId: rest.join(":") } : {}),
                          },
                          t("Änderung gespeichert."),
                        );
                      }}
                    >
                      <option value="">{t("Ohne Einsatzort")}</option>
                      {places
                        .filter(
                          (place) => allowed.includes(place.type) || place.id === person.place?.id,
                        )
                        .map((place) => (
                          <option key={place.id} value={`${place.type}:${place.id}`}>
                            {place.name}
                          </option>
                        ))}
                    </select>
                  ) : null}
                  {data.rights.includes("staff_dismiss") ? (
                    dismissing === person.id ? (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            void run("dismiss", { id: person.id }, t("Vertrag beendet.")).then(() =>
                              setDismissing(null),
                            )
                          }
                        >
                          {t("Entlassung bestätigen")}
                        </button>
                        <button type="button" onClick={() => setDismissing(null)}>
                          {t("Abbrechen")}
                        </button>
                      </>
                    ) : (
                      <button type="button" onClick={() => setDismissing(person.id)}>
                        {t("Entlassen")}
                      </button>
                    )
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t("Die Crew hat noch kein Personal.")}</p>
      )}
      {data.rights.includes("staff_hire") && staff.people.length < staff.limit ? (
        <>
          <h3>{t("Einstellen")}</h3>
          <ul>
            {staff.roles.map((entry) => (
              <li key={entry.role}>
                <div>
                  <strong>{roles[entry.role].name}</strong>
                  <span>{roles[entry.role].effect}</span>
                  <small>
                    {t("Gehalt")}: {money(entry.hourlyMinorUnits)} {t("pro Stunde")}
                  </small>
                </div>
                <button
                  type="button"
                  disabled={BigInt(data.treasuryMinorUnits) < BigInt(entry.hireMinorUnits)}
                  onClick={() => void run("hire", { role: entry.role }, t("Eingestellt."))}
                >
                  {t("Einstellen")} ({money(entry.hireMinorUnits)})
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </article>
  );
}

function Task({
  project,
  task,
  data,
  run,
}: {
  project: Development["projects"][number];
  task: Development["projects"][number]["tasks"][number];
  data: Development;
  run: Run;
}) {
  const t = useTranslation();
  const money = useMoney(data);
  const { account } = useAuth();
  const [source, setSource] = useState("");
  const [requested, setRequested] = useState<number | null>(null);
  const own = data.containers
    .map((container) => ({
      id: container.id,
      name: container.name ?? t("Persönliches Inventar"),
      available: container.stacks
        .filter((stack) => stack.itemId === task.itemId)
        .reduce((sum, stack) => sum + stack.quantity, 0),
    }))
    .filter((entry) => entry.available > 0);
  const mayDeliver = task.assignee === null || task.assignee.id === account?.id;
  const sources = [
    ...(mayDeliver ? own : []),
    ...(data.rights.includes("storage_goods") && task.inStorage > 0
      ? [{ id: "crew", name: t("Crew-Lager"), available: task.inStorage }]
      : []),
  ];
  const selected = sources.find((entry) => entry.id === source) ?? sources[0];
  const most = selected ? deliverable(task, selected.available) : 0;
  const quantity = Math.min(Math.max(1, requested ?? most), Math.max(1, most));
  const open = task.required - task.delivered;
  const target = { projectId: project.id, itemId: task.itemId };
  return (
    <li>
      <div>
        <strong>
          {t(task.name)}: {task.delivered} / {task.required}
        </strong>
        <progress max={task.required} value={task.delivered} aria-label={t(task.name)} />
        <small>
          {open === 0
            ? t("Vollständig geliefert")
            : `${t("Aus der Crew-Kasse je Stück")}: ${money(task.priceMinorUnits)}`}
        </small>
        {open > 0 && data.rights.includes("projects_tasks") ? (
          <label>
            {t("Zuständig")}{" "}
            <select
              value={task.assignee?.id ?? ""}
              onChange={(event) =>
                void run(
                  "task",
                  { ...target, assigneeId: event.target.value || null },
                  t("Änderung gespeichert."),
                )
              }
            >
              <option value="">{t("Alle Mitglieder")}</option>
              {data.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </label>
        ) : open > 0 && task.assignee ? (
          <small>
            {t("Zuständig")}: {task.assignee.name}
          </small>
        ) : null}
        {open > 0 && selected ? (
          <form
            className="crew-form"
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                "deliver",
                {
                  ...target,
                  quantity,
                  containerId: selected.id === "crew" ? null : selected.id,
                },
                t("Geliefert."),
              ).then((done) => done && setRequested(null));
            }}
          >
            <label>
              {t("Aus")}
              <select value={selected.id} onChange={(event) => setSource(event.target.value)}>
                {sources.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.name} ({entry.available})
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Menge")}
              <input
                type="number"
                min={1}
                max={most}
                value={quantity}
                onChange={(event) => setRequested(event.target.valueAsNumber || 1)}
              />
            </label>
            <button type="submit">{t("Liefern")}</button>
          </form>
        ) : null}
      </div>
    </li>
  );
}

function Projects({ data, now, run }: Section) {
  const t = useTranslation();
  const labels = useDevelopmentLabels();
  const [cancelling, setCancelling] = useState<string | null>(null);
  const mayStart = data.rights.includes("projects_start");
  return (
    <article className="market-station">
      <h2>{t("Projekte")}</h2>
      <p>
        {t(
          "Mitglieder liefern die Materialien und erhalten dafür Geld aus der Crew-Kasse. Mit der letzten Lieferung beginnt der Bau.",
        )}
      </p>
      {data.projects.map((project) => (
        <section key={project.id}>
          <h3>
            {labels.projects[project.kind].name} · {t("Stufe")} {project.level}
          </h3>
          <p>
            {t("Verantwortlich")}: {project.manager?.name ?? t("die ganze Crew")}
            {project.finishesAt
              ? ` · ${t("im Bau, noch")} ${formatDuration((Date.parse(project.finishesAt) - now) / 1_000)}`
              : ""}
          </p>
          {project.finishesAt ? null : (
            <ul>
              {project.tasks.map((task) => (
                <Task key={task.itemId} project={project} task={task} data={data} run={run} />
              ))}
            </ul>
          )}
          {!mayStart ? null : cancelling === project.id ? (
            <div className="base-claims">
              <button
                type="button"
                onClick={() =>
                  void run("cancel-project", { id: project.id }, t("Projekt abgebrochen.")).then(
                    () => setCancelling(null),
                  )
                }
              >
                {t("Abbruch bestätigen")}
              </button>
              <button type="button" onClick={() => setCancelling(null)}>
                {t("Zurück")}
              </button>
              <small>
                {t(
                  "Die Kasse erhält den noch nicht verbauten Anteil, Materialien zum Schrottwert.",
                )}
              </small>
            </div>
          ) : (
            <button type="button" onClick={() => setCancelling(project.id)}>
              {t("Projekt abbrechen")}
            </button>
          )}
        </section>
      ))}
      <h3>{t("Einrichtungen")}</h3>
      <ul>
        {data.facilities.map((entry) => (
          <li key={entry.kind}>
            <div>
              <strong>
                {labels.projects[entry.kind].name} · {t("Stufe")} {entry.level}
              </strong>
              <span>{labels.projects[entry.kind].effect}</span>
              {entry.running ? null : <CostText cost={entry.next} data={data} />}
            </div>
            {mayStart && !entry.running ? (
              <button
                type="button"
                disabled={BigInt(data.treasuryMinorUnits) < BigInt(entry.next.creditsMinorUnits)}
                onClick={() => void run("project", { kind: entry.kind }, t("Projekt gestartet."))}
              >
                {t("Projekt starten")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </article>
  );
}

export function CrewDevelopmentPage() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Development>("/api/crew/development");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  // A failed order is repeated with the same id, so it cannot be booked twice.
  const attempt = useRef<{ signature: string; id: string } | null>(null);
  useLiveReload(["crew"], reload, refreshMs);
  useEffect(() => {
    if (data) setOffset(Date.parse(data.serverTime) - Date.now());
  }, [data]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1_000);
    return () => window.clearInterval(timer);
  }, []);

  const run: Run = async (action, body, success) => {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    const signature = JSON.stringify([action, body]);
    if (attempt.current?.signature !== signature) {
      attempt.current = { signature, id: crypto.randomUUID() };
    }
    try {
      await apiRequest("/api/crew/development/" + action, {
        method: "POST",
        csrfToken,
        body: { id: attempt.current.id, ...body },
      });
      attempt.current = null;
      setFeedback(success);
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      busy.current = false;
      await reload();
    }
  };
  const section = data ? { data, now: now + offset, run } : null;

  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("CREW")}</div>
        <h1>{t("Forschung, Personal und Projekte")}</h1>
        <p>
          <Link to="/crew">{t("Zurück zur Crew")}</Link>
        </p>
      </header>
      <div className="crew-feedback">
        {error || actionError ? (
          <p className="form-error" role="alert">
            {actionError || error?.message}
          </p>
        ) : null}
        {feedback ? <p role="status">{feedback}</p> : null}
      </div>
      {!data && !error ? <p role="status">{t("Daten werden geladen …")}</p> : null}
      {section ? (
        <div className="social-layout">
          <div>
            <Finances {...section} />
            <Research {...section} />
          </div>
          <div>
            <Projects {...section} />
            <Staff {...section} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

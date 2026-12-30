import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { useCrewLabels } from "./CrewPage.js";
import { toLocalInput } from "./crewPlanModel.js";

type Person = { id: string; name: string };
type Task = {
  id: string;
  title: string;
  note: string;
  dueAt: string | null;
  status: "offered" | "open" | "done" | "declined";
  creator: Person;
  assignee: Person;
};
type CrewEvent = {
  id: string;
  title: string;
  note: string;
  startsAt: string;
  attending: string[];
  declined: string[];
  ownAnswer: boolean | null;
};
type Poll = {
  id: string;
  creatorName: string;
  question: string;
  options: string[];
  voters: string[];
  majority: "relative" | "absolute" | "two_thirds";
  secret: boolean;
  endsAt: string;
  closed: boolean;
  winner: number | null;
  votes: number;
  eligible: number;
  tally: number[] | null;
  mayVote: boolean;
  ownChoice: number | null;
};
type Planning = {
  serverTime: string;
  crewName: string;
  isLeader: boolean;
  mayPlan: boolean;
  mayPoll: boolean;
  deputyRights: string[];
  members: Person[];
  positions: Array<{ id: string; kind: "rank" | "role"; name: string }>;
  tasks: Task[];
  events: CrewEvent[];
  automatic: Array<{ id: string; kind: string; subject: string; at: string }>;
  polls: Poll[];
  deputies: Array<{ playerId: string; playerName: string; rights: string[]; endsAt: string }>;
};
type Run = (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;

const refreshMs = 30_000;
const hourMs = 3_600_000;
const inFuture = (hours: number) => toLocalInput(new Date(Date.now() + hours * hourMs));

function useWhen() {
  const { language } = usePreferences();
  return (value: string) =>
    new Date(value).toLocaleString(language, { dateStyle: "medium", timeStyle: "short" });
}

/** A new entry keeps its id until the server has confirmed it, so a retry creates nothing twice. */
function useEntryId() {
  const id = useRef(crypto.randomUUID());
  return { current: () => id.current, renew: () => (id.current = crypto.randomUUID()) };
}

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <article className="market-station">
      <h2>{title}</h2>
      {children}
    </article>
  );
}

function Tasks({ data, selfId, run }: { data: Planning; selfId: string; run: Run }) {
  const t = useTranslation();
  const when = useWhen();
  const entry = useEntryId();
  const [title, setTitle] = useState("");
  const [note, setNote] = useState("");
  const [assignee, setAssignee] = useState(selfId);
  const [due, setDue] = useState("");
  const states = {
    offered: t("wartet auf Zustimmung"),
    open: t("offen"),
    done: t("erledigt"),
    declined: t("abgelehnt"),
  };
  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await run(
      "task",
      {
        id: entry.current(),
        title,
        note,
        assigneeId: assignee,
        dueAt: due ? new Date(due).toISOString() : null,
      },
      t("Aufgabe gespeichert."),
    );
    if (!saved) return;
    entry.renew();
    setTitle("");
    setNote("");
    setDue("");
  }
  const status = (task: Task, next: string, label: string) => (
    <button
      type="button"
      onClick={() => void run("task-status", { id: task.id, status: next }, t("Gespeichert."))}
    >
      {label}
    </button>
  );
  return (
    <Card title={t("Aufgaben")}>
      <p>{t("Aufgaben sehen nur du und das Mitglied, das sie erledigt.")}</p>
      {data.tasks.length ? (
        <ul>
          {data.tasks.map((task) => {
            const mine = task.assignee.id === selfId;
            return (
              <li key={task.id}>
                <div>
                  <strong>{task.title}</strong>
                  {task.note ? <span className="crew-text">{task.note}</span> : null}
                  <small>
                    {states[task.status]}
                    {mine && task.creator.id !== selfId
                      ? ` · ${t("von")} ${task.creator.name}`
                      : ""}
                    {!mine ? ` · ${t("für")} ${task.assignee.name}` : ""}
                    {task.dueAt ? ` · ${t("fällig")} ${when(task.dueAt)}` : ""}
                  </small>
                </div>
                <div className="base-claims">
                  {mine && task.status === "offered" ? (
                    <>
                      {status(task, "open", t("Annehmen"))}
                      {status(task, "declined", t("Ablehnen"))}
                    </>
                  ) : null}
                  {mine && task.status === "open" ? status(task, "done", t("Erledigt")) : null}
                  {mine && task.status === "done" ? status(task, "open", t("Wieder öffnen")) : null}
                  {task.status !== "offered" || !mine ? (
                    <button
                      type="button"
                      onClick={() => void run("remove-task", { id: task.id }, t("Entfernt."))}
                    >
                      {t("Entfernen")}
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t("Keine Aufgaben vorhanden.")}</p>
      )}
      <details>
        <summary>{t("Neue Aufgabe")}</summary>
        <form className="plan-form" onSubmit={(event) => void submit(event)}>
          <label>
            {t("Titel")}
            <input
              value={title}
              maxLength={120}
              required
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label>
            {t("Notiz")}
            <textarea
              value={note}
              maxLength={500}
              rows={2}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          <label>
            {t("Für")}
            <select value={assignee} onChange={(event) => setAssignee(event.target.value)}>
              {data.members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.id === selfId ? t("Mich selbst") : member.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("Erinnerung am (freiwillig)")}
            <input
              type="datetime-local"
              value={due}
              onChange={(event) => setDue(event.target.value)}
            />
          </label>
          <button type="submit" disabled={!title.trim()}>
            {t("Speichern")}
          </button>
        </form>
      </details>
    </Card>
  );
}

function EventForm({ event, run }: { event: CrewEvent | null; run: Run }) {
  const t = useTranslation();
  const entry = useEntryId();
  const [title, setTitle] = useState(event?.title ?? "");
  const [note, setNote] = useState(event?.note ?? "");
  const [startsAt, setStartsAt] = useState(
    event ? toLocalInput(new Date(event.startsAt)) : inFuture(24),
  );
  async function submit(submitted: FormEvent) {
    submitted.preventDefault();
    const saved = await run(
      "event",
      {
        id: event?.id ?? entry.current(),
        title,
        note,
        startsAt: new Date(startsAt).toISOString(),
      },
      t("Termin gespeichert."),
    );
    if (!saved || event) return;
    entry.renew();
    setTitle("");
    setNote("");
  }
  return (
    <details>
      <summary>{event ? t("Bearbeiten") : t("Neuer Termin")}</summary>
      <form className="plan-form" onSubmit={(submitted) => void submit(submitted)}>
        <label>
          {t("Titel")}
          <input
            value={title}
            maxLength={120}
            required
            onChange={(change) => setTitle(change.target.value)}
          />
        </label>
        <label>
          {t("Notiz")}
          <textarea
            value={note}
            maxLength={500}
            rows={2}
            onChange={(change) => setNote(change.target.value)}
          />
        </label>
        <label>
          {t("Beginn")}
          <input
            type="datetime-local"
            value={startsAt}
            required
            onChange={(change) => setStartsAt(change.target.value)}
          />
        </label>
        <button type="submit" disabled={!title.trim() || !startsAt}>
          {t("Speichern")}
        </button>
        {event ? (
          <button
            type="button"
            onClick={() => void run("remove-event", { id: event.id }, t("Termin abgesagt."))}
          >
            {t("Termin absagen")}
          </button>
        ) : null}
      </form>
    </details>
  );
}

function Calendar({ data, run }: { data: Planning; run: Run }) {
  const t = useTranslation();
  const when = useWhen();
  const kinds: Record<string, string> = {
    claim: t("Planet beansprucht"),
    construction: t("Bau beendet"),
    production: t("Herstellung beendet"),
  };
  const now = Date.parse(data.serverTime);
  const upcoming = data.events.filter((event) => Date.parse(event.startsAt) > now);
  const past = data.events.filter((event) => Date.parse(event.startsAt) <= now).reverse();
  return (
    <Card title={t("Kalender")}>
      <p>{t("Eine Stunde vorher erinnert dich das Spiel, außer du hast abgesagt.")}</p>
      {upcoming.length ? (
        <ul>
          {upcoming.map((event) => (
            <li key={event.id}>
              <div>
                <strong>{event.title}</strong>
                <span>{when(event.startsAt)}</span>
                {event.note ? <span className="crew-text">{event.note}</span> : null}
                {event.attending.length ? (
                  <small>
                    {t("Zugesagt")}: {event.attending.join(", ")}
                  </small>
                ) : null}
                {event.declined.length ? (
                  <small>
                    {t("Abgesagt")}: {event.declined.join(", ")}
                  </small>
                ) : null}
                {data.mayPlan ? (
                  <EventForm key={event.title + event.startsAt} event={event} run={run} />
                ) : null}
              </div>
              <div className="base-claims">
                {([true, false] as const).map((attending) => (
                  <button
                    key={String(attending)}
                    type="button"
                    aria-pressed={event.ownAnswer === attending}
                    onClick={() =>
                      void run("answer", { id: event.id, attending }, t("Antwort gespeichert."))
                    }
                  >
                    {attending ? t("Zusagen") : t("Absagen")}
                  </button>
                ))}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("Keine Termine geplant.")}</p>
      )}
      {data.automatic.length ? (
        <>
          <h3>{t("Aus den Basen der Crew")}</h3>
          <ul>
            {data.automatic.map((entry) => (
              <li key={entry.id}>
                <div>
                  <strong>
                    {kinds[entry.kind] ?? entry.kind}: {entry.subject}
                  </strong>
                  <span>{when(entry.at)}</span>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {data.mayPlan ? <EventForm event={null} run={run} /> : null}
      {past.length ? (
        <details>
          <summary>{t("Vergangene Termine")}</summary>
          <ul>
            {past.map((event) => (
              <li key={event.id}>
                <span>{event.title}</span>
                <small>{when(event.startsAt)}</small>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </Card>
  );
}

function PollView({ poll, run }: { poll: Poll; run: Run }) {
  const t = useTranslation();
  const when = useWhen();
  const majorities = {
    relative: t("Meiste Stimmen"),
    absolute: t("Mehrheit aller Wahlberechtigten"),
    two_thirds: t("Zwei Drittel der Stimmen"),
  };
  return (
    <li className="plan-poll">
      <strong>{poll.question}</strong>
      <small>
        {majorities[poll.majority]} · {poll.secret ? t("geheim") : t("Zwischenstand sichtbar")} ·{" "}
        {poll.voters.length ? poll.voters.join(", ") : t("alle Mitglieder")}
      </small>
      <div className="plan-options" role="group" aria-label={poll.question}>
        {poll.options.map((option, index) => (
          <button
            key={option}
            type="button"
            disabled={!poll.mayVote}
            aria-pressed={poll.ownChoice === index}
            onClick={() =>
              void run("vote", { id: poll.id, choice: index }, t("Stimme gespeichert."))
            }
          >
            {option}
            {poll.tally ? ` (${poll.tally[index]})` : ""}
          </button>
        ))}
      </div>
      {poll.closed ? (
        <span>
          {t("Ergebnis")}:{" "}
          {poll.winner === null ? t("keine Entscheidung") : poll.options[poll.winner]}
        </span>
      ) : null}
      <small>
        {poll.votes} / {poll.eligible} {t("Stimmen")} · {poll.closed ? t("beendet") : t("endet")}{" "}
        {when(poll.endsAt)}
      </small>
    </li>
  );
}

function Polls({ data, run }: { data: Planning; run: Run }) {
  const t = useTranslation();
  const entry = useEntryId();
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState("");
  const [positionIds, setPositionIds] = useState<string[]>([]);
  const [majority, setMajority] = useState<Poll["majority"]>("relative");
  const [secret, setSecret] = useState(false);
  const [endsAt, setEndsAt] = useState(() => inFuture(48));
  const list = options
    .split("\n")
    .map((option) => option.trim())
    .filter(Boolean);
  async function submit(event: FormEvent) {
    event.preventDefault();
    const saved = await run(
      "poll",
      {
        id: entry.current(),
        question,
        options: list,
        positionIds,
        majority,
        secret,
        endsAt: new Date(endsAt).toISOString(),
      },
      t("Abstimmung gestartet."),
    );
    if (!saved) return;
    entry.renew();
    setQuestion("");
    setOptions("");
  }
  return (
    <Card title={t("Abstimmungen")}>
      <p>{t("Ergebnisse halten die Meinung der Crew fest. Umsetzen müsst ihr sie selbst.")}</p>
      {data.polls.length ? (
        <ul>
          {data.polls.map((poll) => (
            <PollView key={poll.id} poll={poll} run={run} />
          ))}
        </ul>
      ) : (
        <p>{t("Keine Abstimmungen vorhanden.")}</p>
      )}
      {data.mayPoll ? (
        <details>
          <summary>{t("Neue Abstimmung")}</summary>
          <form className="plan-form" onSubmit={(event) => void submit(event)}>
            <label>
              {t("Frage")}
              <input
                value={question}
                maxLength={200}
                required
                onChange={(event) => setQuestion(event.target.value)}
              />
            </label>
            <label>
              {t("Antworten, eine je Zeile (2 bis 6)")}
              <textarea
                value={options}
                rows={3}
                onChange={(event) => setOptions(event.target.value)}
              />
            </label>
            <label>
              {t("Entscheidung durch")}
              <select
                value={majority}
                onChange={(event) => setMajority(event.target.value as Poll["majority"])}
              >
                <option value="relative">{t("Meiste Stimmen")}</option>
                <option value="absolute">{t("Mehrheit aller Wahlberechtigten")}</option>
                <option value="two_thirds">{t("Zwei Drittel der Stimmen")}</option>
              </select>
            </label>
            <fieldset>
              <legend>{t("Wer darf abstimmen? Ohne Auswahl alle.")}</legend>
              {data.positions.map((position) => (
                <label key={position.id} className="crew-check">
                  <input
                    type="checkbox"
                    checked={positionIds.includes(position.id)}
                    onChange={() =>
                      setPositionIds(
                        positionIds.includes(position.id)
                          ? positionIds.filter((id) => id !== position.id)
                          : [...positionIds, position.id],
                      )
                    }
                  />
                  {position.name}
                </label>
              ))}
            </fieldset>
            <label className="crew-check">
              <input type="checkbox" checked={secret} onChange={() => setSecret(!secret)} />
              {t("Zwischenstand bis zum Ende verbergen")}
            </label>
            <label>
              {t("Ende")}
              <input
                type="datetime-local"
                value={endsAt}
                required
                onChange={(event) => setEndsAt(event.target.value)}
              />
            </label>
            <button type="submit" disabled={!question.trim() || list.length < 2 || !endsAt}>
              {t("Abstimmung starten")}
            </button>
          </form>
        </details>
      ) : null}
    </Card>
  );
}

function Deputies({ data, selfId, run }: { data: Planning; selfId: string; run: Run }) {
  const t = useTranslation();
  const when = useWhen();
  const labels = useCrewLabels();
  const others = data.members.filter((member) => member.id !== selfId);
  const [playerId, setPlayerId] = useState("");
  const [rights, setRights] = useState<string[]>([]);
  const [endsAt, setEndsAt] = useState(() => inFuture(7 * 24));
  const target = others.find((member) => member.id === playerId) ?? others[0];
  if (!data.isLeader && data.deputies.length === 0) return null;
  return (
    <Card title={t("Vorübergehende Stellvertretung")}>
      {data.deputies.length ? (
        <ul>
          {data.deputies.map((deputy) => (
            <li key={deputy.playerId}>
              <div>
                <strong>{deputy.playerName}</strong>
                <span>
                  {deputy.rights.map((right) => labels.rights[right] ?? right).join(", ")}
                </span>
                <small>
                  {t("bis")} {when(deputy.endsAt)}
                </small>
              </div>
              {data.isLeader || deputy.playerId === selfId ? (
                <button
                  type="button"
                  onClick={() =>
                    void run(
                      "dismiss-deputy",
                      { playerId: deputy.playerId },
                      t("Stellvertretung beendet."),
                    )
                  }
                >
                  {t("Beenden")}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("Zurzeit vertritt dich niemand.")}</p>
      )}
      {data.isLeader && target ? (
        <details>
          <summary>{t("Stellvertretung einsetzen")}</summary>
          <form
            className="plan-form"
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                "deputy",
                { playerId: target.id, rights, endsAt: new Date(endsAt).toISOString() },
                t("Stellvertretung eingesetzt."),
              );
            }}
          >
            <label>
              {t("Mitglied")}
              <select value={target.id} onChange={(event) => setPlayerId(event.target.value)}>
                {others.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.name}
                  </option>
                ))}
              </select>
            </label>
            <fieldset>
              <legend>{t("Zusätzliche Rechte")}</legend>
              {data.deputyRights.map((right) => (
                <label key={right} className="crew-check">
                  <input
                    type="checkbox"
                    checked={rights.includes(right)}
                    onChange={() =>
                      setRights(
                        rights.includes(right)
                          ? rights.filter((entry) => entry !== right)
                          : [...rights, right],
                      )
                    }
                  />
                  {labels.rights[right] ?? right}
                </label>
              ))}
            </fieldset>
            <label>
              {t("Ende (höchstens 30 Tage)")}
              <input
                type="datetime-local"
                value={endsAt}
                required
                onChange={(event) => setEndsAt(event.target.value)}
              />
            </label>
            <button type="submit" disabled={!rights.length || !endsAt}>
              {t("Einsetzen")}
            </button>
          </form>
        </details>
      ) : null}
    </Card>
  );
}

export function CrewPlanPage() {
  const t = useTranslation();
  const { account, csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Planning>("/api/crew/planning");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const busy = useRef(false);
  useLiveReload(["crew"], reload, refreshMs);
  const run: Run = async (action, body, success) => {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/crew/planning/" + action, { method: "POST", csrfToken, body });
      setFeedback(success);
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      await reload();
      busy.current = false;
    }
  };
  const selfId = account?.id ?? "";
  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("CREW")}</div>
        <h1>{t("Planung der Crew")}</h1>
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
      {!data && !error ? <p role="status">{t("Planung wird geladen …")}</p> : null}
      {data ? (
        <div className="social-layout">
          <div>
            <Calendar data={data} run={run} />
            <Polls data={data} run={run} />
          </div>
          <div>
            <Tasks data={data} selfId={selfId} run={run} />
            <Deputies data={data} selfId={selfId} run={run} />
          </div>
        </div>
      ) : null}
    </section>
  );
}

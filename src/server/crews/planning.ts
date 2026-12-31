import type { Sql, TransactionSql } from "postgres";
import { randomUUID } from "node:crypto";
import { AppError } from "../errors.js";
import { crewRights, type CrewActor, type CrewRight, type CrewService } from "./service.js";
import { eachDue } from "../dueWork.js";

const dayMs = 24 * 60 * 60_000;

/** Provisional values (roadmap section 23). All tuning of tasks, dates and polls belongs here. */
export const planningConfig = {
  /** Members are reminded this long before a date. */
  reminderMs: 60 * 60_000,
  /** Finished tasks, past dates and closed polls disappear after this time. */
  keepMs: 30 * dayMs,
  maxAheadMs: 366 * dayMs,
  minPollMs: 5 * 60_000,
  maxPollMs: 30 * dayMs,
  maxDeputyMs: 30 * dayMs,
  /** For each creator. */
  maxTasks: 50,
  maxEvents: 50,
  maxOpenPolls: 10,
  sweepMs: 15_000,
} as const;

/** Money and the succession stay with permanent ranks and roles. */
export const deputyRights: readonly CrewRight[] = crewRights.filter(
  (right) => right !== "treasury_withdraw" && right !== "research" && right !== "deputy",
);

export const majorities = ["relative", "absolute", "two_thirds"] as const;
export type Majority = (typeof majorities)[number];

/**
 * Index of the winning option, or null without a decision. "absolute" counts everybody who may
 * vote, "two_thirds" only the votes. A tie never decides anything.
 */
export function pollWinner(
  tally: readonly number[],
  eligible: number,
  majority: Majority,
): number | null {
  const votes = tally.reduce((sum, count) => sum + count, 0);
  const best = Math.max(...tally);
  if (best === 0 || tally.filter((count) => count === best).length > 1) return null;
  if (majority === "absolute" && best * 2 <= eligible) return null;
  if (majority === "two_thirds" && best * 3 < votes * 2) return null;
  return tally.indexOf(best);
}

interface TaskRow {
  id: string;
  creator_id: string;
  creator_name: string;
  assignee_id: string;
  assignee_name: string;
  title: string;
  note: string;
  due_at: Date | string | null;
  status: "offered" | "open" | "done" | "declined";
}
interface EventRow {
  id: string;
  title: string;
  note: string;
  starts_at: Date | string;
}
interface PollRow {
  id: string;
  crew_id: string;
  creator_name: string;
  question: string;
  options: string[];
  position_ids: string[];
  majority: Majority;
  secret: boolean;
  ends_at: Date | string;
  tally: number[] | null;
  eligible: number | null;
  winner: number | null;
}

export interface PollInput {
  readonly id: string;
  readonly question: string;
  readonly options: readonly string[];
  readonly positionIds: readonly string[];
  readonly majority: string;
  readonly secret: boolean;
  readonly endsAt: string;
}

/** Tasks, calendar, polls and temporary deputies of a crew. Polls only record an opinion. */
export class CrewPlanningService {
  constructor(
    private readonly sql: Sql,
    private readonly crews: CrewService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    await this.settle();
    return this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const now = this.now().toISOString();
      const members = await this.members(tx, crewId);
      const positions = await tx<Array<{ id: string; kind: "role" | "rank"; name: string }>>`
        SELECT id, kind, name FROM crew_positions WHERE crew_id = ${crewId}::uuid
        ORDER BY kind, sort_order, id`;
      const tasks = await tx<TaskRow[]>`SELECT task.*, creator.player_name AS creator_name,
          assignee.player_name AS assignee_name
        FROM crew_tasks task JOIN accounts creator ON creator.id = task.creator_id
        JOIN accounts assignee ON assignee.id = task.assignee_id
        WHERE task.crew_id = ${crewId}::uuid
          AND (task.creator_id = ${playerId}::uuid OR task.assignee_id = ${playerId}::uuid)
        ORDER BY task.status IN ('done', 'declined'), task.due_at NULLS LAST, task.changed_at,
          task.id`;
      const events = await tx<EventRow[]>`SELECT * FROM crew_events
        WHERE crew_id = ${crewId}::uuid ORDER BY starts_at, id`;
      const answers = await tx<
        Array<{ event_id: string; player_id: string; attending: boolean }>
      >`SELECT event_id, player_id, attending FROM crew_event_answers
        WHERE crew_id = ${crewId}::uuid`;
      // Work at the crew's own places is known to the game, so nobody has to enter it.
      const automatic = await tx<
        Array<{ id: string; kind: string; subject: string; at: Date | string }>
      >`SELECT claim.attempt_id::text AS id, 'claim' AS kind, claim.location->>'name' AS subject,
            claim.completes_at AS at
          FROM planet_claims claim WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId}
            AND claim.status = 'reserved'
        UNION ALL SELECT module.id::text, 'construction', base.name, module.finishes_at
          FROM base_modules module JOIN bases base ON base.id = module.base_id
          JOIN planet_claims claim ON claim.planet_id = base.planet_id
          WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId} AND NOT module.completed
        UNION ALL SELECT job.id::text, 'production', base.name, job.finishes_at
          FROM base_jobs job JOIN bases base ON base.id = job.base_id
          JOIN planet_claims claim ON claim.planet_id = base.planet_id
          WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId}
            AND job.delivered < job.quantity AND job.finishes_at > ${now}
        ORDER BY at, id`;
      const polls = await tx<PollRow[]>`SELECT * FROM crew_polls WHERE crew_id = ${crewId}::uuid
        ORDER BY tally IS NOT NULL, ends_at DESC, id`;
      const votes = await tx<Array<{ poll_id: string; player_id: string; choice: number }>>`
        SELECT poll_id, player_id, choice FROM crew_votes WHERE crew_id = ${crewId}::uuid`;
      const deputies = await tx<
        Array<{ player_id: string; rights: string[]; ends_at: Date | string }>
      >`SELECT player_id, rights, ends_at FROM crew_deputies
        WHERE crew_id = ${crewId}::uuid AND ends_at > ${now} ORDER BY ends_at, player_id`;
      const nameOf = (id: string) => members.find((member) => member.id === id)?.name ?? "";
      return {
        serverTime: now,
        crewName: actor.crew.name,
        isLeader: actor.leader,
        mayPlan: actor.rights.has("calendar"),
        mayPoll: actor.rights.has("polls"),
        deputyRights,
        members: members.map(({ id, name }) => ({ id, name })),
        positions: positions.map((position) => ({ ...position })),
        tasks: tasks.map((task) => ({
          id: task.id,
          title: task.title,
          note: task.note,
          dueAt: task.due_at ? iso(task.due_at) : null,
          status: task.status,
          creator: { id: task.creator_id, name: task.creator_name },
          assignee: { id: task.assignee_id, name: task.assignee_name },
        })),
        events: events.map((event) => {
          const given = answers.filter((answer) => answer.event_id === event.id);
          const names = (attending: boolean) =>
            given
              .filter((answer) => answer.attending === attending)
              .map((answer) => nameOf(answer.player_id))
              .sort((left, right) => left.localeCompare(right));
          return {
            id: event.id,
            title: event.title,
            note: event.note,
            startsAt: iso(event.starts_at),
            attending: names(true),
            declined: names(false),
            ownAnswer: given.find((answer) => answer.player_id === playerId)?.attending ?? null,
          };
        }),
        automatic: automatic.map(({ id, kind, subject, at }) => ({
          id,
          kind,
          subject,
          at: iso(at),
        })),
        polls: polls.map((poll) => {
          const cast = votes.filter((vote) => vote.poll_id === poll.id);
          const closed = poll.tally !== null;
          return {
            id: poll.id,
            creatorName: poll.creator_name,
            question: poll.question,
            options: poll.options,
            voters: positions
              .filter((position) => poll.position_ids.includes(position.id))
              .map((position) => position.name),
            majority: poll.majority,
            secret: poll.secret,
            endsAt: iso(poll.ends_at),
            closed,
            winner: poll.winner,
            votes: closed ? poll.tally!.reduce((sum, count) => sum + count, 0) : cast.length,
            eligible: closed ? poll.eligible! : eligibleOf(poll, members).length,
            // A secret poll shows nothing but the turnout until it ends.
            tally: poll.tally ?? (poll.secret ? null : tallyOf(poll, cast)),
            mayVote: !closed && eligibleOf(poll, members).some((entry) => entry.id === playerId),
            ownChoice: cast.find((vote) => vote.player_id === playerId)?.choice ?? null,
          };
        }),
        deputies: deputies.map((deputy) => ({
          playerId: deputy.player_id,
          playerName: nameOf(deputy.player_id),
          rights: deputy.rights,
          endsAt: iso(deputy.ends_at),
        })),
      };
    });
  }

  /** A task for somebody else only starts with that member's consent. */
  async createTask(
    playerId: string,
    input: {
      readonly id: string;
      readonly assigneeId: string;
      readonly title: string;
      readonly note: string;
      readonly dueAt: string | null;
    },
  ): Promise<void> {
    const title = text(input.title, "title", 1, 120);
    const note = text(input.note, "note", 0, 500);
    const dueAt = input.dueAt === null ? null : this.future(input.dueAt, 0, "dueAt");
    await this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      if (await this.known(tx, "crew_tasks", input.id, crewId)) return;
      const members = await this.members(tx, crewId);
      if (!members.some((member) => member.id === input.assigneeId)) {
        throw new AppError("Crew member not found", 404, "MEMBER_NOT_FOUND");
      }
      const [open] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM crew_tasks WHERE crew_id = ${crewId}::uuid AND creator_id = ${playerId}::uuid`;
      if (open!.count >= planningConfig.maxTasks) throw limit();
      const own = input.assigneeId === playerId;
      await tx`INSERT INTO crew_tasks
        (id, crew_id, creator_id, assignee_id, title, note, due_at, status, changed_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${playerId}::uuid, ${input.assigneeId}::uuid,
          ${title}, ${note}, ${dueAt}, ${own ? "open" : "offered"}, ${this.now().toISOString()})`;
      if (!own) {
        await this.notify(tx, "crew.task.offered", [input.assigneeId], actor.crew.name, title);
      }
    });
  }

  /** Only the assignee accepts, declines, finishes or reopens a task. */
  async setTaskStatus(playerId: string, taskId: string, status: string): Promise<void> {
    if (status !== "open" && status !== "done" && status !== "declined") throw invalid("status");
    await this.crews.act(playerId, async (tx, actor) => {
      const [task] = await tx<Array<{ status: TaskRow["status"]; assignee_id: string }>>`
        SELECT status, assignee_id FROM crew_tasks
        WHERE id = ${taskId}::uuid AND crew_id = ${actor.crew.id}::uuid
          AND assignee_id = ${playerId}::uuid FOR UPDATE`;
      if (!task) throw taskNotFound();
      if (task.status === status) return;
      const allowed = {
        offered: ["open", "declined"],
        open: ["done"],
        done: ["open"],
        declined: [],
      };
      if (!(allowed[task.status] as string[]).includes(status)) {
        throw new AppError("The task cannot change like this", 409, "TASK_STATE");
      }
      await tx`UPDATE crew_tasks SET status = ${status}, changed_at = ${this.now().toISOString()}
        WHERE id = ${taskId}::uuid`;
    });
  }

  /** The creator can always take a task back, the assignee can drop it. */
  async removeTask(playerId: string, taskId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      await tx`DELETE FROM crew_tasks WHERE id = ${taskId}::uuid
        AND crew_id = ${actor.crew.id}::uuid
        AND (creator_id = ${playerId}::uuid OR assignee_id = ${playerId}::uuid)`;
    });
  }

  /** Creates a date or changes the one with this id. A new time asks for a new reminder. */
  async saveEvent(
    playerId: string,
    input: {
      readonly id: string;
      readonly title: string;
      readonly note: string;
      readonly startsAt: string;
    },
  ): Promise<void> {
    const title = text(input.title, "title", 1, 120);
    const note = text(input.note, "note", 0, 500);
    const startsAt = this.future(input.startsAt, 0, "startsAt");
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "calendar");
      const crewId = actor.crew.id;
      if (await this.known(tx, "crew_events", input.id, crewId)) {
        await tx`UPDATE crew_events SET title = ${title}, note = ${note}, starts_at = ${startsAt},
            reminded = reminded AND starts_at = ${startsAt}
          WHERE id = ${input.id}::uuid`;
        return;
      }
      const [events] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM crew_events WHERE crew_id = ${crewId}::uuid
          AND starts_at > ${this.now().toISOString()}`;
      if (events!.count >= planningConfig.maxEvents) throw limit();
      await tx`INSERT INTO crew_events (id, crew_id, title, note, starts_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${title}, ${note}, ${startsAt})`;
      await this.crews.log(tx, crewId, "decision", "event.created", actor.name, title);
    });
  }

  async removeEvent(playerId: string, eventId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "calendar");
      const [removed] = await tx<Array<{ title: string }>>`DELETE FROM crew_events
        WHERE id = ${eventId}::uuid AND crew_id = ${actor.crew.id}::uuid RETURNING title`;
      if (!removed) return;
      await this.crews.log(
        tx,
        actor.crew.id,
        "decision",
        "event.removed",
        actor.name,
        removed.title,
      );
    });
  }

  async answerEvent(playerId: string, eventId: string, attending: boolean): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      const [event] = await tx`SELECT 1 FROM crew_events
        WHERE id = ${eventId}::uuid AND crew_id = ${actor.crew.id}::uuid
          AND starts_at > ${this.now().toISOString()}`;
      if (!event) throw new AppError("Date not found", 404, "EVENT_NOT_FOUND");
      await tx`INSERT INTO crew_event_answers (event_id, crew_id, player_id, attending)
        VALUES (${eventId}::uuid, ${actor.crew.id}::uuid, ${playerId}::uuid, ${attending})
        ON CONFLICT (event_id, player_id) DO UPDATE SET attending = EXCLUDED.attending`;
    });
  }

  async createPoll(playerId: string, input: PollInput): Promise<void> {
    const question = text(input.question, "question", 1, 200);
    const options = input.options.map((option) => text(option, "options", 1, 80));
    if (options.length < 2 || options.length > 6 || new Set(options).size !== options.length) {
      throw invalid("options");
    }
    if (!(majorities as readonly string[]).includes(input.majority)) throw invalid("majority");
    const endsAt = this.future(input.endsAt, planningConfig.minPollMs, "endsAt");
    if (Date.parse(endsAt) - this.now().getTime() > planningConfig.maxPollMs) {
      throw invalid("endsAt");
    }
    const positionIds = [...new Set(input.positionIds)];
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "polls");
      const crewId = actor.crew.id;
      if (await this.known(tx, "crew_polls", input.id, crewId)) return;
      const found = await tx`SELECT 1 FROM crew_positions
        WHERE crew_id = ${crewId}::uuid AND id = ANY(${positionIds}::uuid[])`;
      if (found.length !== positionIds.length) {
        throw new AppError("Rank or role not found", 404, "POSITION_NOT_FOUND");
      }
      const [open] = await tx<Array<{ count: number }>>`SELECT count(*)::int AS count
        FROM crew_polls WHERE crew_id = ${crewId}::uuid AND tally IS NULL`;
      if (open!.count >= planningConfig.maxOpenPolls) throw limit();
      const voters = eligibleOf({ position_ids: positionIds }, await this.members(tx, crewId));
      if (voters.length === 0) throw new AppError("Nobody could vote", 409, "NO_VOTERS");
      await tx`INSERT INTO crew_polls
        (id, crew_id, creator_name, question, options, position_ids, majority, secret, ends_at)
        VALUES (${input.id}::uuid, ${crewId}::uuid, ${actor.name}, ${question},
          ${options}::text[], ${positionIds}::uuid[], ${input.majority}, ${input.secret},
          ${endsAt})`;
      await this.crews.log(tx, crewId, "decision", "poll.opened", actor.name, question);
      await this.notify(
        tx,
        "crew.poll",
        voters.map((voter) => voter.id).filter((id) => id !== playerId),
        actor.crew.name,
        question,
      );
    });
  }

  /** A vote can be changed until the poll ends. */
  async vote(playerId: string, pollId: string, choice: number): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      const [poll] = await tx<PollRow[]>`SELECT * FROM crew_polls
        WHERE id = ${pollId}::uuid AND crew_id = ${actor.crew.id}::uuid`;
      if (!poll) throw new AppError("Poll not found", 404, "POLL_NOT_FOUND");
      if (poll.tally || new Date(poll.ends_at) <= this.now()) {
        throw new AppError("This poll has ended", 409, "POLL_CLOSED");
      }
      if (!Number.isInteger(choice) || choice < 0 || choice >= poll.options.length) {
        throw invalid("choice");
      }
      const voters = eligibleOf(poll, await this.members(tx, actor.crew.id));
      if (!voters.some((voter) => voter.id === playerId)) throw forbidden();
      await tx`INSERT INTO crew_votes (poll_id, crew_id, player_id, choice)
        VALUES (${pollId}::uuid, ${actor.crew.id}::uuid, ${playerId}::uuid, ${choice})
        ON CONFLICT (poll_id, player_id) DO UPDATE SET choice = EXCLUDED.choice`;
    });
  }

  /** Extended rights for a limited time. A second call replaces the first. */
  async appointDeputy(
    playerId: string,
    targetId: string,
    rightsInput: readonly string[],
    endsAtInput: string,
  ): Promise<void> {
    const rights = [...new Set(rightsInput)];
    if (!rights.length || rights.some((right) => !deputyRights.includes(right as CrewRight))) {
      throw invalid("rights");
    }
    const endsAt = this.future(endsAtInput, 0, "endsAt");
    if (Date.parse(endsAt) - this.now().getTime() > planningConfig.maxDeputyMs) {
      throw invalid("endsAt");
    }
    await this.crews.act(playerId, async (tx, actor) => {
      if (!actor.leader) throw forbidden();
      const crewId = actor.crew.id;
      const target = (await this.members(tx, crewId)).find((member) => member.id === targetId);
      if (!target || targetId === playerId) {
        throw new AppError("Crew member not found", 404, "MEMBER_NOT_FOUND");
      }
      await tx`INSERT INTO crew_deputies (player_id, crew_id, rights, ends_at)
        VALUES (${targetId}::uuid, ${crewId}::uuid, ${rights}::text[], ${endsAt})
        ON CONFLICT (player_id) DO UPDATE
          SET rights = EXCLUDED.rights, ends_at = EXCLUDED.ends_at`;
      await this.crews.log(tx, crewId, "decision", "deputy.appointed", actor.name, target.name);
      await this.notify(tx, "crew.deputy", [targetId], actor.crew.name, "");
    });
  }

  async dismissDeputy(playerId: string, targetId: string): Promise<void> {
    await this.crews.act(playerId, async (tx, actor) => {
      if (!actor.leader && targetId !== playerId) throw forbidden();
      const crewId = actor.crew.id;
      const removed = await tx`DELETE FROM crew_deputies
        WHERE crew_id = ${crewId}::uuid AND player_id = ${targetId}::uuid RETURNING player_id`;
      if (!removed.length) return;
      const target = (await this.members(tx, crewId)).find((member) => member.id === targetId);
      const name = target?.name ?? "";
      await this.crews.log(tx, crewId, "decision", "deputy.dismissed", actor.name, name);
    });
  }

  /** Reminders and the end of polls. Safe to run in several processes. */
  async settle(): Promise<void> {
    const now = this.now();
    const soon = new Date(now.getTime() + planningConfig.reminderMs).toISOString();
    await this.sql.begin(async (tx) => {
      const events = await tx<Array<EventRow & { crew_id: string }>>`UPDATE crew_events
        SET reminded = true WHERE NOT reminded AND starts_at <= ${soon} RETURNING *`;
      for (const event of events) {
        if (new Date(event.starts_at) <= now) continue;
        const receivers = await tx<Array<{ player_id: string; name: string }>>`
          SELECT member.player_id, crew.name FROM crew_members member
          JOIN crews crew ON crew.id = member.crew_id
          WHERE member.crew_id = ${event.crew_id}::uuid AND NOT EXISTS (
            SELECT 1 FROM crew_event_answers answer WHERE answer.event_id = ${event.id}::uuid
              AND answer.player_id = member.player_id AND NOT answer.attending)
          ORDER BY member.player_id`;
        for (const receiver of receivers) {
          await this.notify(tx, "crew.event", [receiver.player_id], receiver.name, event.title);
        }
      }
      const tasks = await tx<Array<{ assignee_id: string; title: string; name: string }>>`
        UPDATE crew_tasks task SET reminded = true FROM crews crew
        WHERE crew.id = task.crew_id AND task.status = 'open' AND NOT task.reminded
          AND task.due_at <= ${now.toISOString()}
        RETURNING task.assignee_id, task.title, crew.name`;
      for (const task of tasks) {
        await this.notify(tx, "crew.task.due", [task.assignee_id], task.name, task.title);
      }
    });
    const due = await this.sql<Array<{ id: string; crew_id: string }>>`SELECT id, crew_id
      FROM crew_polls WHERE tally IS NULL AND ends_at <= ${now.toISOString()}
      ORDER BY ends_at, id`;
    await eachDue(
      this.sql,
      "crew-poll",
      due,
      (poll) => poll.id,
      (poll) => this.closePoll(poll.id, poll.crew_id),
    );
  }

  async sweep(): Promise<void> {
    const limit = new Date(this.now().getTime() - planningConfig.keepMs).toISOString();
    await this.sql`DELETE FROM crew_tasks
      WHERE status IN ('done', 'declined') AND changed_at <= ${limit}`;
    await this.sql`DELETE FROM crew_events WHERE starts_at <= ${limit}`;
    await this.sql`DELETE FROM crew_polls WHERE tally IS NOT NULL AND ends_at <= ${limit}`;
    await this.sql`DELETE FROM crew_deputies WHERE ends_at <= ${this.now().toISOString()}`;
  }

  private async closePoll(pollId: string, crewId: string): Promise<void> {
    await this.sql.begin(async (tx) => {
      // Votes and changes of members lock the same row.
      await tx`SELECT 1 FROM crews WHERE id = ${crewId}::uuid FOR UPDATE`;
      const [poll] = await tx<PollRow[]>`SELECT * FROM crew_polls
        WHERE id = ${pollId}::uuid AND tally IS NULL`;
      if (!poll) return;
      const voters = eligibleOf(poll, await this.members(tx, crewId));
      const cast = await tx<Array<{ player_id: string; choice: number }>>`
        SELECT player_id, choice FROM crew_votes WHERE poll_id = ${pollId}::uuid`;
      // Whoever lost the rank or role in the meantime does not count any more.
      const valid = cast.filter((vote) => voters.some((voter) => voter.id === vote.player_id));
      const tally = tallyOf(poll, valid);
      const winner = pollWinner(tally, voters.length, poll.majority);
      await tx`UPDATE crew_polls SET tally = ${tally}::int[], eligible = ${voters.length},
        winner = ${winner} WHERE id = ${pollId}::uuid`;
      const result = winner === null ? "" : ` (${poll.options[winner]})`;
      await this.crews.log(
        tx,
        crewId,
        "decision",
        winner === null ? "poll.undecided" : "poll.decided",
        poll.creator_name,
        poll.question + result,
      );
    });
  }

  /** True if the id already belongs to a row of this crew, so a repetition creates nothing. */
  private async known(
    tx: TransactionSql,
    table: "crew_tasks" | "crew_events" | "crew_polls",
    id: string,
    crewId: string,
  ): Promise<boolean> {
    const [row] = await tx<Array<{ crew_id: string }>>`SELECT crew_id FROM ${tx(table)}
      WHERE id = ${id}::uuid`;
    if (row && row.crew_id !== crewId) {
      throw new AppError("This id is already in use", 409, "IDEMPOTENCY_CONFLICT");
    }
    return row !== undefined;
  }

  private async members(tx: TransactionSql, crewId: string) {
    return tx<Array<{ id: string; name: string; positions: string[] }>>`
      SELECT member.player_id AS id, account.player_name AS name,
        ARRAY(SELECT member.rank_id::text UNION ALL SELECT role.role_id::text
          FROM crew_member_roles role WHERE role.player_id = member.player_id) AS positions
      FROM crew_members member JOIN accounts account ON account.id = member.player_id
      WHERE member.crew_id = ${crewId}::uuid ORDER BY lower(account.player_name)`;
  }

  private async notify(
    tx: TransactionSql,
    type: "crew.task.offered" | "crew.task.due" | "crew.event" | "crew.poll" | "crew.deputy",
    playerIds: readonly string[],
    crewName: string,
    subject: string,
  ): Promise<void> {
    for (const playerId of playerIds) {
      await tx`INSERT INTO world_events
        (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
        VALUES ('player', ${playerId}, ${type},
          ${JSON.stringify({ crewName, subject })}::text::jsonb,
          ${type + ":" + randomUUID()}, ${this.now().toISOString()})`;
    }
  }

  private future(value: string, minimumMs: number, name: string): string {
    const time = Date.parse(value);
    const ahead = time - this.now().getTime();
    if (!Number.isFinite(time) || ahead <= minimumMs || ahead > planningConfig.maxAheadMs) {
      throw invalid(name);
    }
    return new Date(time).toISOString();
  }
}

const iso = (value: Date | string) => new Date(value).toISOString();

const eligibleOf = <T extends { readonly positions: readonly string[] }>(
  poll: Pick<PollRow, "position_ids">,
  members: readonly T[],
): T[] =>
  members.filter(
    (member) =>
      poll.position_ids.length === 0 ||
      member.positions.some((position) => poll.position_ids.includes(position)),
  );

const tallyOf = (poll: Pick<PollRow, "options">, votes: ReadonlyArray<{ choice: number }>) =>
  poll.options.map((_, index) => votes.filter((vote) => vote.choice === index).length);

function assertRight(actor: CrewActor, right: CrewRight): void {
  if (!actor.rights.has(right)) throw forbidden();
}

function text(value: string, name: string, min: number, max: number): string {
  const result = value.trim();
  if (result.length < min || result.length > max) throw invalid(name);
  return result;
}

const invalid = (name: string) => new AppError(`Invalid ${name}`, 400, "VALIDATION_FAILED");
const forbidden = () => new AppError("Your crew rights do not allow this", 403, "CREW_FORBIDDEN");
const taskNotFound = () => new AppError("Task not found", 404, "TASK_NOT_FOUND");
const limit = () => new AppError("The crew has too many entries", 409, "PLANNING_LIMIT");

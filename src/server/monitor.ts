import type { ServerResponse } from "node:http";
import { describeError, log } from "./logger.js";

const keptErrors = 50;

export interface JobStatus {
  readonly name: string;
  intervalMs: number;
  runs: number;
  failures: number;
  running: number;
  lastStartedAt: string | null;
  lastDurationMs: number | null;
  lastFailedAt: string | null;
}

export interface RecordedError {
  readonly at: string;
  readonly source: string;
  readonly details: Readonly<Record<string, unknown>>;
}

/** What has happened since the start of this process. Nothing here refers to a player. */
export class ServerMonitor {
  private readonly startedAt = Date.now();
  private readonly jobs = new Map<string, JobStatus>();
  private readonly errors: RecordedError[] = [];
  private readonly requests = { total: 0, rejected: 0, failed: 0, totalMs: 0, slowestMs: 0 };

  jobScheduled(name: string, intervalMs: number): void {
    const known = this.jobs.get(name);
    if (known) {
      known.intervalMs = intervalMs;
      return;
    }
    this.jobs.set(name, {
      name,
      intervalMs,
      runs: 0,
      failures: 0,
      running: 0,
      lastStartedAt: null,
      lastDurationMs: null,
      lastFailedAt: null,
    });
  }

  /** The result has to be called at the end, with an error if there was one. */
  jobStarted(name: string): (error?: unknown) => void {
    const job = this.jobs.get(name);
    if (!job) throw new Error("Unknown job " + name);
    const started = Date.now();
    job.running += 1;
    job.lastStartedAt = new Date(started).toISOString();
    return (error) => {
      job.running -= 1;
      job.runs += 1;
      job.lastDurationMs = Date.now() - started;
      if (error === undefined) return;
      job.failures += 1;
      job.lastFailedAt = new Date().toISOString();
      this.failed("job", error, { job: name });
    };
  }

  failed(source: string, error: unknown, context: Record<string, unknown> = {}): void {
    const details = { ...context, ...describeError(error) };
    log("error", "Unexpected error", { source, ...details });
    this.errors.unshift({ at: new Date().toISOString(), source, details });
    this.errors.length = Math.min(this.errors.length, keptErrors);
  }

  requestStarted(response: ServerResponse): void {
    const started = performance.now();
    response.once("finish", () => {
      const duration = performance.now() - started;
      this.requests.total += 1;
      if (response.statusCode >= 500) this.requests.failed += 1;
      else if (response.statusCode >= 400) this.requests.rejected += 1;
      this.requests.totalMs += duration;
      this.requests.slowestMs = Math.max(this.requests.slowestMs, duration);
    });
  }

  snapshot() {
    const { total, rejected, failed, totalMs, slowestMs } = this.requests;
    return {
      startedAt: new Date(this.startedAt).toISOString(),
      memoryMegabytes: Math.round(process.memoryUsage().rss / 1_048_576),
      requests: {
        total,
        rejected,
        failed,
        averageMs: total === 0 ? 0 : Math.round(totalMs / total),
        slowestMs: Math.round(slowestMs),
      },
      jobs: [...this.jobs.values()].map((job) => ({ ...job })),
      errors: [...this.errors],
    };
  }
}

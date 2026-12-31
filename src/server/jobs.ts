import type { ServerMonitor } from "./monitor.js";

export interface BackgroundJob {
  name: string;
  run(signal: AbortSignal): Promise<void>;
}

export interface JobOptions {
  concurrency?: number;
  retries?: number;
  retryDelayMs?: number;
}

export class JobRunner {
  private readonly controller = new AbortController();
  private readonly active = new Set<Promise<void>>();
  private closed = false;
  private readonly options: Required<JobOptions>;

  constructor(options: JobOptions = {}) {
    this.options = {
      concurrency: options.concurrency ?? 2,
      retries: options.retries ?? 2,
      retryDelayMs: options.retryDelayMs ?? 250,
    };
    if (
      !Number.isSafeInteger(this.options.concurrency) ||
      this.options.concurrency < 1 ||
      !Number.isSafeInteger(this.options.retries) ||
      this.options.retries < 0 ||
      !Number.isSafeInteger(this.options.retryDelayMs) ||
      this.options.retryDelayMs < 0
    ) {
      throw new Error("Invalid job runner options");
    }
  }

  async run(job: BackgroundJob): Promise<void> {
    if (this.closed) throw new Error("Job runner is closed");
    while (this.active.size >= this.options.concurrency) {
      await Promise.race([...this.active].map((task) => task.catch(() => undefined)));
      if (this.closed) throw new Error("Job runner is closed");
    }

    const task = this.execute(job).finally(() => this.active.delete(task));
    this.active.add(task);
    await task;
  }

  private async execute(job: BackgroundJob): Promise<void> {
    for (let attempt = 0; ; attempt += 1) {
      if (this.controller.signal.aborted) {
        throw new Error("Job runner is shutting down");
      }
      try {
        await job.run(this.controller.signal);
        return;
      } catch (error) {
        if (this.controller.signal.aborted || attempt >= this.options.retries) {
          throw error;
        }
        await new Promise((resolve) =>
          setTimeout(resolve, this.options.retryDelayMs * (attempt + 1)),
        );
      }
    }
  }

  async close(timeoutMs: number): Promise<void> {
    this.closed = true;
    this.controller.abort();
    if (this.active.size === 0) return;

    let timeout: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        Promise.allSettled([...this.active]),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, timeoutMs);
        }),
      ]);
    } finally {
      if (timeout) clearTimeout(timeout);
    }
  }
}

interface Timer {
  readonly timer: NodeJS.Timeout;
  readonly intervalMs: number;
  readonly interval: () => number;
  readonly runner: JobRunner;
}

export class Scheduler {
  private readonly timers = new Map<BackgroundJob, Timer>();

  constructor(private readonly monitor: ServerMonitor) {}

  /** The interval is read again by `refresh`, because administrators can change it. */
  schedule(interval: () => number, job: BackgroundJob, runner: JobRunner): void {
    const intervalMs = interval();
    if (!Number.isSafeInteger(intervalMs) || intervalMs <= 0 || intervalMs > 2_147_483_647) {
      throw new Error("intervalMs must be a positive integer");
    }
    const timer = setInterval(() => {
      const finish = this.monitor.jobStarted(job.name);
      void runner.run(job).then(
        () => finish(),
        (error: unknown) => finish(error),
      );
    }, intervalMs);
    this.monitor.jobScheduled(job.name, intervalMs);
    timer.unref();
    this.timers.set(job, { timer, intervalMs, interval, runner });
  }

  /** Restarts the timers whose interval has changed. */
  refresh(): void {
    for (const [job, { timer, intervalMs, interval, runner }] of [...this.timers]) {
      if (interval() === intervalMs) continue;
      clearInterval(timer);
      this.schedule(interval, job, runner);
    }
  }

  close(): void {
    for (const { timer } of this.timers.values()) clearInterval(timer);
    this.timers.clear();
  }
}

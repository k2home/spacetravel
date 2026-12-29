import { createServer, type Server, type ServerResponse } from "node:http";
import { errorResponse } from "./errors.js";
import { ModuleRegistry } from "./modules.js";
import { JobRunner, Scheduler } from "./jobs.js";
import type { ServerConfig } from "./config.js";
export interface Application { server: Server; modules: ModuleRegistry; jobs: JobRunner; scheduler: Scheduler; listen(): Promise<void>; close(): Promise<void>; }
function send(res: ServerResponse, status: number, body: unknown): void { res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" }); res.end(JSON.stringify(body)); }
export function createApplication(config: ServerConfig): Application {
  const modules = new ModuleRegistry();
  const jobs = new JobRunner({ concurrency: config.jobConcurrency, retries: 2, retryDelayMs: 250 });
  const scheduler = new Scheduler();
  let ready = false;
  const server = createServer((req, res) => {
    try {
      if (req.method === "GET" && req.url === "/health") { send(res, 200, { status: "ok" }); return; }
      if (req.method === "GET" && req.url === "/ready") { send(res, ready ? 200 : 503, { status: ready ? "ready" : "not_ready" }); return; }
      send(res, 404, { error: { code: "NOT_FOUND", message: "Route not found" } });
    } catch (error) { const result = errorResponse(error); send(res, result.statusCode, result.body); }
  });
  return { server, modules, jobs, scheduler,
    async listen() {
      await modules.start();
      await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(config.port, config.host, () => { server.off("error", reject); ready = true; resolve(); });
      });
    },
    async close() {
      ready = false; scheduler.close();
      await jobs.close(config.shutdownTimeoutMs);
      await new Promise<void>((resolve, reject) => {
        if (!server.listening) { resolve(); return; }
        server.close(error => error ? reject(error) : resolve());
      });
      await modules.close();
    },
  };
}

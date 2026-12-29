import type { HttpContext, Middleware } from "./security.js";
import { compose } from "./security.js";
import { AppError } from "./errors.js";

export type RouteHandler = (context: HttpContext) => Promise<void> | void;

interface Route {
  readonly method: string;
  readonly path: string;
  readonly middleware: Middleware;
  readonly handler: RouteHandler;
}

export class HttpRouter {
  private readonly routes = new Map<string, Route>();

  add(
    method: string,
    path: string,
    handler: RouteHandler,
    middleware: readonly Middleware[] = [],
  ): void {
    const normalizedMethod = method.toUpperCase();
    if (!/^[A-Z]+$/.test(normalizedMethod)) {
      throw new Error("Invalid HTTP method");
    }
    if (!path.startsWith("/") || path.includes("?") || path.includes("#")) {
      throw new Error("Route path must be an absolute pathname");
    }
    const key = normalizedMethod + " " + path;
    if (this.routes.has(key)) {
      throw new Error("Route already registered: " + key);
    }
    this.routes.set(key, {
      method: normalizedMethod,
      path,
      middleware: compose(middleware),
      handler,
    });
  }

  async handle(context: HttpContext): Promise<void> {
    const requestUrl = new URL(context.request.url ?? "/", "http://localhost");
    const key = (context.request.method ?? "GET").toUpperCase() + " " + requestUrl.pathname;
    const route = this.routes.get(key);
    if (!route) {
      throw new AppError("Route not found", 404, "NOT_FOUND");
    }
    await route.middleware(context, () => Promise.resolve(route.handler(context)));
  }
}

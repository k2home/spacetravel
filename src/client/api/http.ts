export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export type RequestOptions = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  body?: unknown;
  csrfToken?: string | null;
  signal?: AbortSignal;
};

type CommandListener = (path: string, accepted: boolean) => void;
const commandListeners = new Set<CommandListener>();

/** Reports every finished request that was meant to change something. */
export function onCommand(listener: CommandListener): () => void {
  commandListeners.add(listener);
  return () => void commandListeners.delete(listener);
}

export async function apiRequest<T>(
  path: string,
  options: RequestOptions = {},
  fetcher: typeof fetch = fetch,
): Promise<T> {
  const report = (accepted: boolean) => {
    if ((options.method ?? "GET") === "GET") return;
    for (const listener of commandListeners) listener(path, accepted);
  };
  try {
    const result = await request<T>(path, options, fetcher);
    report(true);
    return result;
  } catch (cause) {
    if (!options.signal?.aborted) report(false);
    throw cause;
  }
}

async function request<T>(
  path: string,
  options: RequestOptions,
  fetcher: typeof fetch,
): Promise<T> {
  const headers = new Headers({ Accept: "application/json" });
  if (options.body !== undefined) headers.set("Content-Type", "application/json");
  if (options.csrfToken) headers.set("X-CSRF-Token", options.csrfToken);
  let response: Response;
  try {
    response = await fetcher(path, {
      method: options.method ?? "GET",
      headers,
      credentials: "same-origin",
      cache: "no-store",
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      ...(options.signal ? { signal: options.signal } : {}),
    });
  } catch (cause) {
    if (options.signal?.aborted) throw cause;
    throw new ApiError(
      "Der Server ist derzeit nicht erreichbar. Bitte Verbindung prüfen und erneut versuchen.",
      0,
      "NETWORK_ERROR",
    );
  }
  const contentType = response.headers.get("content-type") ?? "";
  const payload: unknown = contentType.includes("application/json")
    ? await response.json().catch(() => null)
    : null;
  if (!response.ok) {
    const record =
      typeof payload === "object" && payload !== null ? (payload as Record<string, unknown>) : {};
    const nested =
      typeof record.error === "object" && record.error !== null
        ? (record.error as Record<string, unknown>)
        : record;
    throw new ApiError(
      typeof nested.message === "string"
        ? nested.message
        : "Die Anfrage konnte nicht ausgeführt werden.",
      response.status,
      typeof nested.code === "string" ? nested.code : undefined,
    );
  }
  return payload as T;
}

/** Only transient transport/server failures should offer an immediate retry. */
export function isRetryableApiError(error: Error): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status === 0 || error.status === 408 || error.status === 429 || error.status >= 500;
}

type LogLevel = "info" | "warn" | "error";

export function log(level: LogLevel, message: string, context: Record<string, unknown> = {}): void {
  const entry = {
    ...context,
    timestamp: new Date().toISOString(),
    level,
    message,
  };
  const output = JSON.stringify(entry) + "\n";
  if (level === "error") {
    process.stderr.write(output);
  } else {
    process.stdout.write(output);
  }
}

/**
 * What helps to find an unexpected error. The message is left out, because it can quote input of
 * a player or values from the database.
 */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { error: typeof error };
  const details = error as Error & Record<string, unknown>;
  const { code } = details;
  const constraint = details.constraint_name ?? details.constraint;
  const places = (error.stack ?? "")
    .split("\n")
    .filter((line) => /^\s+at /.test(line))
    .slice(0, 8)
    .map((line) => line.trim());
  return {
    error: error.name,
    ...(typeof code === "string" ? { code } : {}),
    ...(typeof constraint === "string" ? { constraint } : {}),
    places,
  };
}

/** Path of a request without the query and without ids that point to a player. */
export function anonymousPath(url: string | undefined): string {
  return (url ?? "/")
    .split("?")[0]!
    .replace(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/gi, ":id")
    .slice(0, 200);
}

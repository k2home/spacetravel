type LogLevel = "info" | "warn" | "error";

export function log(
  level: LogLevel,
  message: string,
  context: Record<string, unknown> = {},
): void {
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

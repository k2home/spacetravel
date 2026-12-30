export function getSafeReturnTo(state: unknown): string | null {
  if (!state || typeof state !== "object" || !("from" in state)) return null;
  const from = (state as { from?: unknown }).from;
  if (typeof from !== "string" || !from.startsWith("/") || from.startsWith("//")) return null;
  if (from.includes("\\") || /[\u0000-\u001f]/.test(from)) return null;
  return from;
}

export type Language = "de" | "en";
export type Preferences = {
  language: Language;
  fontScale: number;
  soundEnabled: boolean;
  soundVolume: number;
};
export const defaultPreferences: Preferences = {
  language: "de",
  fontScale: 1,
  soundEnabled: true,
  soundVolume: 55,
};
export function normalizePreferences(value: unknown): Preferences {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return defaultPreferences;
  const input = value as Record<string, unknown>;
  return {
    language: input.language === "en" ? "en" : "de",
    fontScale:
      typeof input.fontScale === "number" && Number.isFinite(input.fontScale)
        ? Math.min(1.3, Math.max(0.85, Math.round(input.fontScale * 20) / 20))
        : defaultPreferences.fontScale,
    soundEnabled:
      typeof input.soundEnabled === "boolean"
        ? input.soundEnabled
        : defaultPreferences.soundEnabled,
    soundVolume:
      typeof input.soundVolume === "number" && Number.isFinite(input.soundVolume)
        ? Math.min(100, Math.max(0, Math.round(input.soundVolume)))
        : defaultPreferences.soundVolume,
  };
}

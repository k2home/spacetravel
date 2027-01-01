export type Language = "de" | "en";
export type Preferences = {
  language: Language;
  fontScale: number;
  soundEnabled: boolean;
  musicVolume: number;
  effectsVolume: number;
  ambienceVolume: number;
  /** Moving pictures, such as the planets of the system view. */
  motion: boolean;
};
export const volumeNames = ["musicVolume", "effectsVolume", "ambienceVolume"] as const;
export type VolumeName = (typeof volumeNames)[number];
export const defaultPreferences: Preferences = {
  language: "de",
  fontScale: 1,
  soundEnabled: true,
  musicVolume: 45,
  effectsVolume: 55,
  ambienceVolume: 45,
  motion: true,
};
export function normalizePreferences(value: unknown): Preferences {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return defaultPreferences;
  const input = value as Record<string, unknown>;
  // Earlier versions stored one volume for everything.
  const volume = (name: VolumeName) => {
    const stored = input[name] ?? input.soundVolume;
    return typeof stored === "number" && Number.isFinite(stored)
      ? Math.min(100, Math.max(0, Math.round(stored)))
      : defaultPreferences[name];
  };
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
    musicVolume: volume("musicVolume"),
    effectsVolume: volume("effectsVolume"),
    ambienceVolume: volume("ambienceVolume"),
    motion: typeof input.motion === "boolean" ? input.motion : defaultPreferences.motion,
  };
}

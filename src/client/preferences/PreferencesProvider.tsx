import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { defaultPreferences, normalizePreferences, type Language, type Preferences } from "./model.js";

type PreferencesContextValue = Preferences & {
  setLanguage(value: Language): void;
  setFontScale(value: number): void;
  setSoundEnabled(value: boolean): void;
  setSoundVolume(value: number): void;
  playTestSound(): void;
};
const PreferencesContext = createContext<PreferencesContextValue | null>(null);
const storageKey = "spacetravel.preferences.v1";
function readPreferences(): Preferences {
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw ? normalizePreferences(JSON.parse(raw) as unknown) : defaultPreferences;
  } catch {
    return defaultPreferences;
  }
}
export function PreferencesProvider({ children }: { children: ReactNode }) {
  const [preferences, setPreferences] = useState<Preferences>(readPreferences);
  useEffect(() => {
    document.documentElement.style.zoom = String(preferences.fontScale);
    try { window.localStorage.setItem(storageKey, JSON.stringify(preferences)); } catch { /* Preferences remain usable for this session. */ }
  }, [preferences]);
  const setLanguage = useCallback((language: Language) => setPreferences(value => ({...value,language})),[]);
  const setFontScale = useCallback((fontScale: number) => setPreferences(value => ({...value,fontScale:normalizePreferences({...value,fontScale}).fontScale})),[]);
  const setSoundEnabled = useCallback((soundEnabled: boolean) => setPreferences(value => ({...value,soundEnabled})),[]);
  const setSoundVolume = useCallback((soundVolume: number) => setPreferences(value => ({...value,soundVolume:normalizePreferences({...value,soundVolume}).soundVolume})),[]);
  const playTestSound = useCallback(() => {
    if (!preferences.soundEnabled || preferences.soundVolume === 0 || typeof window.AudioContext === "undefined") return;
    const context = new window.AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = (preferences.soundVolume / 100) * 0.07;
    oscillator.frequency.value = 660;
    oscillator.type = "sine";
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.onended = () => { void context.close(); };
    oscillator.start();
    oscillator.stop(context.currentTime + 0.14);
  },[preferences.soundEnabled,preferences.soundVolume]);
  const value = useMemo(() => ({...preferences,setLanguage,setFontScale,setSoundEnabled,setSoundVolume,playTestSound}),[preferences,setLanguage,setFontScale,setSoundEnabled,setSoundVolume,playTestSound]);
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("usePreferences must be used within PreferencesProvider");
  return value;
}
const messages = {
  de: {
    "nav.overview":"Übersicht","nav.galaxy":"Sternenkarte","nav.ships":"Schiffe","nav.inventory":"Inventar","nav.market":"Handel","nav.missions":"Missionen","nav.crew":"Crew","nav.stations":"Stationen","nav.settings":"Einstellungen",
    "shell.context":"PERSÖNLICHES KOMMANDOZENTRUM","shell.login":"Anmeldung","shell.checking":"Sitzung wird geprüft","shell.signedIn":"Angemeldet","shell.signedOut":"Nicht angemeldet","shell.navCaption":"KOMMANDOBEREICHE","settings.link":"Einstellungen",
    "settings.eyebrow":"PERSÖNLICHE EINSTELLUNGEN","settings.title":"Einstellungen","settings.description":"Passe Sprache, Lesbarkeit und grundlegende Soundsteuerung an.",
    "settings.language":"Sprache","settings.german":"Deutsch","settings.english":"Englisch","settings.font":"Schriftgröße","settings.sound":"Audio","settings.soundEnabled":"Oberflächenklänge aktivieren","settings.volume":"Lautstärke","settings.test":"Testton abspielen","settings.note":"Einstellungen werden lokal in diesem Browser gespeichert. Zugangsdaten und Sitzungstokens werden hier nicht gespeichert."
  },
  en: {
    "nav.overview":"Overview","nav.galaxy":"Star map","nav.ships":"Ships","nav.inventory":"Inventory","nav.market":"Trade","nav.missions":"Missions","nav.crew":"Crew","nav.stations":"Stations","nav.settings":"Settings",
    "shell.context":"PERSONAL COMMAND CENTER","shell.login":"Sign in","shell.checking":"Checking session","shell.signedIn":"Signed in","shell.signedOut":"Signed out","shell.navCaption":"COMMAND AREAS","settings.link":"Settings",
    "settings.eyebrow":"PERSONAL PREFERENCES","settings.title":"Settings","settings.description":"Adjust language, readability and basic sound controls.",
    "settings.language":"Language","settings.german":"German","settings.english":"English","settings.font":"Font size","settings.sound":"Audio","settings.soundEnabled":"Enable interface sounds","settings.volume":"Volume","settings.test":"Play test tone","settings.note":"Preferences are stored locally in this browser. Credentials and session tokens are never stored here."
  }
} as const;
export function useTranslation() {
  const {language}=usePreferences();
  return useCallback((key:keyof typeof messages.de) => messages[language][key] ?? messages.de[key], [language]);
}

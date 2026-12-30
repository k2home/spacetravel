import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import {
  defaultPreferences,
  normalizePreferences,
  type Language,
  type Preferences,
} from "./model.js";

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
    document.documentElement.lang = preferences.language;
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(preferences));
    } catch {
      /* Preferences remain usable for this session. */
    }
  }, [preferences]);
  const setLanguage = useCallback(
    (language: Language) => setPreferences((value) => ({ ...value, language })),
    [],
  );
  const setFontScale = useCallback(
    (fontScale: number) =>
      setPreferences((value) => ({
        ...value,
        fontScale: normalizePreferences({ ...value, fontScale }).fontScale,
      })),
    [],
  );
  const setSoundEnabled = useCallback(
    (soundEnabled: boolean) => setPreferences((value) => ({ ...value, soundEnabled })),
    [],
  );
  const setSoundVolume = useCallback(
    (soundVolume: number) =>
      setPreferences((value) => ({
        ...value,
        soundVolume: normalizePreferences({ ...value, soundVolume }).soundVolume,
      })),
    [],
  );
  const playTestSound = useCallback(() => {
    if (
      !preferences.soundEnabled ||
      preferences.soundVolume === 0 ||
      typeof window.AudioContext === "undefined"
    )
      return;
    const context = new window.AudioContext();
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = (preferences.soundVolume / 100) * 0.07;
    oscillator.frequency.value = 660;
    oscillator.type = "sine";
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.onended = () => {
      void context.close();
    };
    oscillator.start();
    oscillator.stop(context.currentTime + 0.14);
  }, [preferences.soundEnabled, preferences.soundVolume]);
  const value = useMemo(
    () => ({
      ...preferences,
      setLanguage,
      setFontScale,
      setSoundEnabled,
      setSoundVolume,
      playTestSound,
    }),
    [preferences, setLanguage, setFontScale, setSoundEnabled, setSoundVolume, playTestSound],
  );
  return <PreferencesContext.Provider value={value}>{children}</PreferencesContext.Provider>;
}
export function usePreferences() {
  const value = useContext(PreferencesContext);
  if (!value) throw new Error("usePreferences must be used within PreferencesProvider");
  return value;
}
const messages = {
  de: {
    "nav.overview": "Übersicht",
    "nav.galaxy": "Sternenkarte",
    "nav.ships": "Schiffe",
    "nav.inventory": "Inventar",
    "nav.market": "Handel",
    "nav.missions": "Missionen",
    "nav.crew": "Crew",
    "nav.stations": "Stationen",
    "nav.settings": "Einstellungen",
    "shell.context": "PERSÖNLICHES KOMMANDOZENTRUM",
    "shell.login": "Anmeldung",
    "shell.checking": "Sitzung wird geprüft",
    "shell.signedIn": "Angemeldet",
    "shell.signedOut": "Nicht angemeldet",
    "shell.navCaption": "KOMMANDOBEREICHE",
    "settings.link": "Einstellungen",
    "settings.eyebrow": "PERSÖNLICHE EINSTELLUNGEN",
    "settings.title": "Einstellungen",
    "settings.description": "Passe Sprache, Lesbarkeit und grundlegende Soundsteuerung an.",
    "settings.language": "Sprache",
    "settings.german": "Deutsch",
    "settings.english": "Englisch",
    "settings.font": "Schriftgröße",
    "settings.sound": "Audio",
    "settings.soundEnabled": "Oberflächenklänge aktivieren",
    "settings.volume": "Lautstärke",
    "settings.test": "Testton abspielen",
    "settings.note":
      "Einstellungen werden lokal in diesem Browser gespeichert. Zugangsdaten und Sitzungstokens werden hier nicht gespeichert.",
  },
  en: {
    "nav.overview": "Overview",
    "nav.galaxy": "Star map",
    "nav.ships": "Ships",
    "nav.inventory": "Inventory",
    "nav.market": "Trade",
    "nav.missions": "Missions",
    "nav.crew": "Crew",
    "nav.stations": "Stations",
    "nav.settings": "Settings",
    "shell.context": "PERSONAL COMMAND CENTER",
    "shell.login": "Sign in",
    "shell.checking": "Checking session",
    "shell.signedIn": "Signed in",
    "shell.signedOut": "Signed out",
    "shell.navCaption": "COMMAND AREAS",
    "settings.link": "Settings",
    "settings.eyebrow": "PERSONAL PREFERENCES",
    "settings.title": "Settings",
    "settings.description": "Adjust language, readability and basic sound controls.",
    "settings.language": "Language",
    "settings.german": "German",
    "settings.english": "English",
    "settings.font": "Font size",
    "settings.sound": "Audio",
    "settings.soundEnabled": "Enable interface sounds",
    "settings.volume": "Volume",
    "settings.test": "Play test tone",
    "settings.note":
      "Preferences are stored locally in this browser. Credentials and session tokens are never stored here.",
  },
} as const;
const englishOverrides: Record<string, string> = {
  SPIELBEREICH: "GAME AREA",
  "WILLKOMMEN AN BORD": "WELCOME ABOARD",
  "Dein Platz im Universum.": "Your place in the universe.",
  "Von hier aus erreichst du die zentralen Bereiche deiner Reise. Spielstände und Aktionen werden erst nach Anbindung der jeweiligen serverseitigen APIs angezeigt.":
    "From here you can reach the central areas of your journey. Game state and actions will appear once the corresponding server APIs are connected.",
  "Zur Sternenkarte": "Open star map",
  SCHNELLZUGRIFF: "QUICK ACCESS",
  Kommandobereiche: "Command areas",
  "Client-Grundstruktur": "Client foundation",
  "Galaxie erkunden": "Explore the galaxy",
  "Sternensysteme und Reiseziele entdecken.": "Discover star systems and destinations.",
  "Schiffe verwalten": "Manage ships",
  "Flotte, Ausrüstung und Betriebszustand überblicken.":
    "Review your fleet, equipment and operating condition.",
  "Fracht organisieren": "Organize cargo",
  "Inventar und verfügbare Lager verwalten.": "Manage inventory and available storage.",
  "Märkte aufrufen": "Open markets",
  "Regionale Handelsmöglichkeiten untersuchen.": "Explore regional trading opportunities.",
  "Die Oberfläche ist vorbereitet. Verbindliche Spielinformationen, Ressourcen und Aktionen werden ausschließlich vom Server geliefert und bestätigt.":
    "The interface is ready. Authoritative game information, resources and actions are provided and confirmed exclusively by the server.",
  "Dieser Bereich wird in einem eigenen Arbeitspaket umgesetzt. Es werden hier noch keine simulierten Spielzustände oder Aktionen angeboten.":
    "This area is being implemented in a separate work package. No simulated game states or actions are shown here.",
  "SICHERER ZUGANG": "SECURE ACCESS",
  Anmeldung: "Sign in",
  "Melde dich mit deinem SpaceTravel-Konto an.": "Sign in with your SpaceTravel account.",
  "E-Mail-Adresse": "Email address",
  Passwort: "Password",
  "Authenticator-Code (falls aktiviert)": "Authenticator code (if enabled)",
  "Anmeldung läuft …": "Signing in …",
  Anmelden: "Sign in",
  "Passwort vergessen?": "Forgot password?",
  "Zur Übersicht": "Back to overview",
  "KONTO ERSTELLEN": "CREATE ACCOUNT",
  "Einladung annehmen": "Accept invitation",
  "Der Einladungslink enthält keinen Token. Bitte öffne den vollständigen Link aus deiner Einladungs-E-Mail.":
    "The invitation link has no token. Open the complete link from your invitation email.",
  Spielername: "Player name",
  "Passwort (12–128 Zeichen)": "Password (12–128 characters)",
  "Konto wird erstellt …": "Creating account …",
  "Konto erstellen": "Create account",
  "Zur Anmeldung": "Back to sign in",
  "KONTO-WIEDERHERSTELLUNG": "ACCOUNT RECOVERY",
  "Passwort zurücksetzen": "Reset password",
  "Die Antwort verrät aus Sicherheitsgründen nicht, ob ein Konto existiert.":
    "For security, the response does not reveal whether an account exists.",
  "Wird gesendet …": "Sending …",
  "Reset-Link anfordern": "Request reset link",
  "Neues Passwort festlegen": "Set a new password",
  "Der Reset-Link enthält keinen Token oder ist unvollständig.":
    "The reset link has no token or is incomplete.",
  "Wird gespeichert …": "Saving …",
  "Passwort ändern": "Change password",
  "Dein Passwort wurde geändert. Alle bestehenden Sitzungen wurden aus Sicherheitsgründen widerrufen.":
    "Your password was changed. All existing sessions were revoked for security.",
  "PERSÖNLICHES KONTO": "PERSONAL ACCOUNT",
  Kontostatus: "Account status",
  Rollen: "Roles",
  "Zwei-Faktor-Authentifizierung": "Two-factor authentication",
  Aktiviert: "Enabled",
  "Nicht aktiviert": "Not enabled",
  "Deine Sitzung wurde über das sichere HttpOnly-Cookie wiederhergestellt. Der CSRF-Token wird bewusst nicht dauerhaft gespeichert. Für schreibende Kontoaktionen musst du dich erneut anmelden.":
    "Your session was restored using the secure HttpOnly cookie. The CSRF token is intentionally not stored persistently. Sign in again to perform account changes.",
  Abmelden: "Sign out",
  SICHERHEIT: "SECURITY",
  "Aktive Sitzungen": "Active sessions",
  Aktualisieren: "Refresh",
  "Sitzungen werden geladen …": "Loading sessions …",
  "Keine aktiven Sitzungen gefunden.": "No active sessions found.",
  "Erstellt: ": "Created: ",
  "Zuletzt aktiv: ": "Last active: ",
  "Läuft ab: ": "Expires: ",
  Widerrufen: "Revoke",
  ADMINISTRATION: "ADMINISTRATION",
  "Spieler einladen": "Invite player",
  Rolle: "Role",
  Spieler: "Player",
  Moderator: "Moderator",
  Administrator: "Administrator",
  "Einladung versenden": "Send invitation",
  "Sitzung nicht verfügbar": "Session unavailable",
  "Bitte melde dich erneut an.": "Please sign in again.",
  "Sitzung wird geprüft": "Checking session",
  "Bitte erneut anmelden, um Sitzungen zu widerrufen.": "Please sign in again to revoke sessions.",
  "Sitzung widerrufen.": "Session revoked.",
  "Einladung wurde zur Zustellung übergeben.": "Invitation queued for delivery.",
  Sternenkarte: "Star map",
  "GALAKTISCHE NAVIGATION": "GALACTIC NAVIGATION",
  "Prozedural generierte Sternensysteme – reproduzierbar aus der serverseitigen Generatorversion.":
    "Procedurally generated star systems, reproducible from the server-side generator version.",
  "Galaktischer Kern": "Galactic core",
  Spiralarm: "Spiral arm",
  Sternhaufen: "Star cluster",
  "Dünn besiedelt": "Sparse region",
  "Sektor anzeigen": "Show sector",
  "Lädt …": "Loading …",
  "Die Weltvorschau ist auf diesem Server nicht verfügbar.":
    "The world preview is unavailable on this server.",
  "Sektor konnte nicht geladen werden.": "Could not load sector.",
  "Sektorkoordinaten müssen ganze Zahlen zwischen −1.000.000 und 1.000.000 sein.":
    "Sector coordinates must be whole numbers between −1,000,000 and 1,000,000.",
  "Dieses System war bereits entdeckt.": "This system was already discovered.",
  "System erfolgreich entdeckt.": "System discovered successfully.",
  "Entdeckung fehlgeschlagen.": "Discovery failed.",
  "Interaktive Sternenkarte": "Interactive star map",
  Herauszoomen: "Zoom out",
  Hineinzoomen: "Zoom in",
  Zentrieren: "Center",
  "Sternensysteme; mit Maus oder Finger verschieben": "Star systems; pan with mouse or touch",
  "Roter Zwerg": "Red dwarf",
  "Gelber Stern": "Yellow star",
  "Blauer Stern": "Blue star",
  Riese: "Giant",
  Neutronenstern: "Neutron star",
  Entdeckt: "Discovered",
  Systemdetails: "System details",
  "Details schließen": "Close details",
  Planeten: "Planets",
  "Orte und Besonderheiten": "Locations and features",
  "Noch keine öffentliche Entdeckung registriert.": "No public discovery has been recorded yet.",
  "Entdeckung wird bestätigt …": "Confirming discovery …",
  "Bereits entdeckt": "Already discovered",
  "System entdecken": "Discover system",
  "Anmelden, um zu entdecken": "Sign in to discover",
  Erstentdeckung: "First discovery",
  "von ": "by ",
  Verbindung: "Connection",
  "Nicht angemeldet": "Signed out",
  Angemeldet: "Signed in",
  "Verbindungsstatus wird vorbereitet": "Preparing connection status",
  NAVIGATION: "NAVIGATION",
  "Zum Inhalt springen": "Skip to content",
  Hauptnavigation: "Main navigation",
  "Anfrage fehlgeschlagen.": "Request failed.",
  "Passwort konnte nicht geändert werden.": "Could not change password.",
  "Registrierung fehlgeschlagen.": "Registration failed.",

  "Ansicht nicht gefunden": "View not found",
  "Dieser Bereich ist nicht vorhanden oder wurde verschoben.":
    "This area does not exist or has been moved.",
  "E-Mail-Adresse, Passwort oder Bestätigungscode sind nicht korrekt.":
    "The email address, password or verification code is incorrect.",
  "Anmeldung fehlgeschlagen.": "Sign-in failed.",
  "Kontositzung wird geprüft …": "Checking account session …",
  "Neues Passwort (12–128 Zeichen)": "New password (12–128 characters)",
  "Falls ein aktives Konto zu dieser Adresse existiert, wurde ein Link zum Zurücksetzen versendet. Prüfe dein Postfach.":
    "If an active account exists for this address, a reset link has been sent. Check your inbox.",
  "Sitzungen konnten nicht geladen werden.": "Could not load sessions.",
  "Sitzung konnte nicht widerrufen werden.": "Could not revoke session.",
  "Einladung konnte nicht erstellt werden.": "Could not create invitation.",
  "Abmeldung fehlgeschlagen.": "Sign-out failed.",

  "Die Galaxie und ihre Sternensysteme werden hier erkundbar.":
    "Explore the galaxy and its star systems here.",
  "Schiffe und Flotten": "Ships and fleets",
  "Inventar und Lager": "Inventory and storage",
  "Handel und Märkte": "Trade and markets",
  "Missionen und Ereignisse": "Missions and events",
  "Crew und Kommunikation": "Crew and communication",
  "Stationen und Basen": "Stations and bases",

  "Schiffsstatus, Ausrüstung und Flottenverwaltung.":
    "Ship status, equipment and fleet management.",
  "Gegenstände, Fracht und verfügbare Lagerkapazitäten.":
    "Items, cargo and available storage capacity.",
  "Regionale Angebote und Handelsaktivitäten.": "Regional offers and trading activity.",
  "Aufträge, Fraktionen und wichtige Ereignisse.": "Missions, factions and important events.",
  "Crew-Verwaltung und soziale Funktionen.": "Crew management and social features.",
  "Eigene Standorte und ihre Verwaltung.": "Your locations and their management.",
  "Von hier aus erreichst du die zentralen Bereiche deiner Reise. Spielstände und Aktionen werden erst nach Anbindung der autoritativen Server-APIs angezeigt.":
    "From here you can reach the central areas of your journey. Game state and actions appear once the authoritative server APIs are connected.",
  active: "Active",
  suspended: "Suspended",
  disabled: "Disabled",
  player: "Player",
  moderator: "Moderator",
  admin: "Administrator",
  "red-dwarf": "Red dwarf",
  yellow: "Yellow star",
  blue: "Blue star",
  giant: "Giant",
  neutron: "Neutron star",
  rocky: "Rocky planet",
  "gas-giant": "Gas giant",
  ice: "Ice planet",
  ocean: "Ocean planet",
  "orbital-site": "Orbital site",
  settlement: "Settlement",
  anomaly: "Anomaly",
  wreck: "Wreck",
  "Entdeckt am ": "Discovered on ",
  " · Erstentdeckung": " · First discovery",
  SYSTEMDETAILS: "SYSTEM DETAILS",
  Orte: "Locations",
  Höhenlage: "Vertical coordinate",
  "Sternensysteme werden generiert …": "Generating star systems …",
  "Sektor X": "Sector X",
  "Sektor Y": "Sector Y",
  "Sektor Z": "Sector Z",
  "Sektor ": "Sector ",
  " Systeme": " systems",
  "Generator v": "Generator v",
  "Leuchtkraft ": "Luminosity ",
  "Orbit ": "Orbit ",
  "Bitte erneut anmelden, um eine Entdeckung zu registrieren.":
    "Sign in again to register a discovery.",
};
const germanOverrides: Record<string, string> = {
  active: "Aktiv",
  suspended: "Gesperrt",
  disabled: "Deaktiviert",
  player: "Spieler",
  moderator: "Moderator",
  admin: "Administrator",
  "red-dwarf": "Roter Zwerg",
  yellow: "Gelber Stern",
  blue: "Blauer Stern",
  giant: "Riesenstern",
  neutron: "Neutronenstern",
  rocky: "Gesteinsplanet",
  "gas-giant": "Gasriese",
  ice: "Eisplanet",
  ocean: "Ozeanplanet",
  "orbital-site": "Orbitale Einrichtung",
  settlement: "Siedlung",
  anomaly: "Anomalie",
  wreck: "Wrack",
};
export function useTranslation() {
  const { language } = usePreferences();
  return useCallback(
    (key: string) => {
      const translated = messages[language][key as keyof typeof messages.de];
      if (translated) return translated;
      return language === "en" ? (englishOverrides[key] ?? key) : (germanOverrides[key] ?? key);
    },
    [language],
  );
}

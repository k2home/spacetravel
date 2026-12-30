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
    "nav.social": "Chat",
    "nav.crew": "Crew",
    "nav.stations": "Stationen",
    "nav.settings": "Einstellungen",
    "shell.context": "PERSÖNLICHES KOMMANDOZENTRUM",
    "shell.login": "Anmeldung",
    "shell.checking": "Sitzung wird geprüft",
    "shell.signedIn": "Angemeldet",
    "shell.signedOut": "Nicht angemeldet",
    "shell.sessionUnavailable": "Sitzung nicht verfügbar",
    "shell.sessionRetry":
      "Der Sitzungsstatus konnte nicht geladen werden. Bitte versuche es erneut.",
    "shell.retry": "Erneut versuchen",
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
    "LAGER UND FRACHT": "LAGER UND FRACHT",
    Darstellung: "Darstellung",
    Liste: "Liste",
    Raster: "Raster",
    "Belegte Frachtkapazität": "Belegte Frachtkapazität",
    SCHIFFSLAGER: "SCHIFFSLAGER",
    "Schiff öffnen": "Schiff öffnen",
    Frachtkapazität: "Frachtkapazität",
  },
  en: {
    "nav.overview": "Overview",
    "nav.galaxy": "Star map",
    "nav.ships": "Ships",
    "nav.inventory": "Inventory",
    "nav.market": "Trade",
    "nav.missions": "Missions",
    "nav.social": "Chat",
    "nav.crew": "Crew",
    "nav.stations": "Stations",
    "nav.settings": "Settings",
    "shell.context": "PERSONAL COMMAND CENTER",
    "shell.login": "Sign in",
    "shell.checking": "Checking session",
    "shell.signedIn": "Signed in",
    "shell.signedOut": "Signed out",
    "shell.sessionUnavailable": "Session unavailable",
    "shell.sessionRetry": "The session status could not be loaded. Please try again.",
    "shell.retry": "Try again",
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
    "LAGER UND FRACHT": "CARGO AND STORAGE",
    Darstellung: "Layout",
    Liste: "List",
    Raster: "Grid",
    "Belegte Frachtkapazität": "Used cargo capacity",
    SCHIFFSLAGER: "SHIP HOLD",
    "Schiff öffnen": "Open ship",
    Frachtkapazität: "Cargo capacity",
  },
} as const;
const englishOverrides: Record<string, string> = {
  "Neues Schiff kaufen": "Buy a new ship",
  "Schiff kaufen": "Buy ship",
  "Zum Kaufen muss eines deiner Schiffe an einer Handelsstation liegen.":
    "One of your ships must be docked at a trading station to buy.",
  "Zum Kaufen muss dieses Schiff an einer Handelsstation liegen.":
    "This ship must be docked at a trading station to buy.",
  Kostenlos: "Free",
  Preis: "Price",
  "Gekaufte und ausgebaute Module liegen im Frachtraum des Schiffs. Grundausstattung ist kostenlos und wird nicht eingelagert.":
    "Purchased and removed modules are kept in the ship's hold. Basic equipment is free and is not stored.",
  Ionenantrieb: "Ion drive",
  Fusionsantrieb: "Fusion drive",
  Kompaktreaktor: "Compact reactor",
  Schildverstärker: "Shield booster",
  Frachtraumerweiterung: "Cargo expander",
  "Station zahlt je Einheit": "Station pays per unit",
  "Die Station kauft diese Ware nicht an.": "The station does not buy this item.",
  "Ware wurde verkauft.": "Goods sold.",
  Verkaufen: "Sell",
  "Eigener Preis je Einheit": "Your price per unit",
  "Angebot wurde eingestellt.": "Offer listed.",
  "Spielern anbieten": "Offer to players",
  "je Einheit": "per unit",
  Anbieter: "Seller",
  Du: "You",
  "Ware wurde gekauft.": "Goods purchased.",
  Kaufen: "Buy",
  HANDEL: "TRADE",
  "Handeln kannst du an Stationen, an denen eines deiner Schiffe liegt.":
    "You can trade at stations where one of your ships is docked.",
  Guthaben: "Balance",
  "Keines deiner Schiffe liegt gerade an einer Handelsstation.":
    "None of your ships is docked at a trading station.",
  "Deine Waren an dieser Station": "Your goods at this station",
  "Du hast hier keine Waren an Bord.": "You have no goods on board here.",
  "Rohstoffe abbauen": "Mine resources",
  "Angebote von Spielern": "Offers from players",
  "Zurzeit gibt es hier keine Angebote.": "There are currently no offers here.",
  "Deine offenen Angebote": "Your open offers",
  "Angebot wurde zurückgezogen.": "Offer withdrawn.",
  Zurückziehen: "Withdraw",
  "Zurückziehen nur vor Ort": "Withdraw on site only",
  "Du hast keine offenen Angebote.": "You have no open offers.",
  "Markt wird geladen …": "Loading market …",
  Bergbaulaser: "Mining laser",
  Gassammler: "Gas collector",
  "Abbau beendet.": "Mining stopped.",
  "Der Frachtraum ist voll.": "The cargo hold is full.",
  "Das Vorkommen ist erschöpft und regeneriert sich mit der Zeit.":
    "The deposit is depleted and regenerates over time.",
  "Das nötige Abbaumodul ist nicht mehr eingebaut.":
    "The required mining module is no longer installed.",
  "Vorkommen werden geladen …": "Loading deposits …",
  Rohstoffabbau: "Mining",
  "Abbau läuft": "Mining in progress",
  "Letzter Abbau": "Last operation",
  Einheiten: "units",
  "Abbau beenden": "Stop mining",
  "Während einer Reise ist kein Abbau möglich.": "Mining is not possible during a journey.",
  "Vorkommen bei": "Deposits at",
  "Hier gibt es keine abbaubaren Vorkommen.": "There are no mineable deposits here.",
  "Anderes System suchen": "Find another system",
  "pro Stunde": "per hour",
  Abbauen: "Mine",
  Einbauen: "Install",
  Abbau: "Mining",
  "Bergbaulaser und Gassammler gehören zur Grundausstattung und belegen denselben Modulplatz.":
    "Mining laser and gas collector are basic equipment and share the same module slot.",
  Eisenerz: "Iron ore",
  Titanerz: "Titanium ore",
  Wassereis: "Water ice",
  Resonanzkristall: "Resonance crystal",
  "Reise planen": "Plan journey",
  Schiff: "Ship",
  Unterwegs: "In transit",
  "Dieses Schiff befindet sich in diesem System.": "This ship is in this system.",
  "Route wird berechnet …": "Calculating route …",
  Entfernung: "Distance",
  LE: "LU",
  Geschwindigkeit: "Speed",
  "reicht nicht": "not enough",
  "Reise starten": "Start journey",
  "Kurs ändern": "Change course",
  "Verkauftes Schiff": "Sold ship",
  "Schiff verkaufen": "Sell ship",
  "Verkauf bestätigen": "Confirm sale",
  "Das Schiff wird mit seinen eingebauten Modulen verkauft. Das lässt sich nicht rückgängig machen.":
    "The ship is sold together with its installed modules. This cannot be undone.",
  "Zum Verkaufen muss dieses Schiff an einer Handelsstation liegen.":
    "To sell this ship, it must be docked at a trading station.",
  Käufer: "Buyer",
  Aus: "From",
  Ware: "Item",
  Liefern: "Deliver",
  "Ware wurde geliefert und bezahlt.": "The goods were delivered and paid for.",
  "Du hast diese Ware hier nicht an Bord.": "You do not have this item on board here.",
  "Kaufgesuch einstellen": "Place buy offer",
  "Kaufgesuch wurde eingestellt.": "The buy offer was placed.",
  "Der Gesamtbetrag wird reserviert, bis geliefert oder zurückgezogen wird.":
    "The total is reserved until delivery or withdrawal.",
  "Kaufgesuche von Spielern": "Buy offers from players",
  "Zurzeit sucht hier niemand Ware.": "Nobody is looking for goods here at the moment.",
  "Deine Kaufgesuche": "Your buy offers",
  "Noch gesucht": "Still wanted",
  "Zur Abholung bereit": "Ready for collection",
  "Ware wurde abgeholt.": "The goods were collected.",
  Abholen: "Collect",
  "Abholen nur vor Ort": "Collect on site only",
  "Kaufgesuch wurde zurückgezogen.": "The buy offer was withdrawn.",
  "Kurs geändert": "course changed",
  "Umkehren nach": "Turn back to",
  "Umkehren fehlgeschlagen.": "Turning back failed.",
  "freiem Raum": "open space",
  "Dieses Schiff ist unterwegs. Eine neue Reise beginnt an seiner aktuellen Position, unverbrauchter Treibstoff bleibt erhalten.":
    "This ship is travelling. A new journey starts at its current position and unused fuel is kept.",
  "Reise konnte nicht gestartet werden.": "The journey could not be started.",
  "Auftanken fehlgeschlagen.": "Refuelling failed.",
  "Schiffe und Reisen": "Ships and journeys",
  "Unterwegs von": "Travelling from",
  nach: "to",
  Reisefortschritt: "Journey progress",
  "Ankunft in": "Arrival in",
  Standort: "Location",
  "Ziel auf Karte zeigen": "Show destination on map",
  "Auf Karte zeigen": "Show on map",
  Auftanken: "Refuel",
  Reiseprotokoll: "Journey log",
  "Noch keine Reise abgeschlossen.": "No journey completed yet.",
  "Verwalte Gegenstände in deinem persönlichen Inventar und in den Frachträumen deiner Schiffe.":
    "Manage items in your personal inventory and in the cargo holds of your ships.",
  "Inventar wird geladen …": "Loading inventory …",
  "Gegenstände filtern": "Filter items",
  Suche: "Search",
  Kategorie: "Category",
  "Alle Kategorien": "All categories",
  Sortierung: "Sort by",
  Name: "Name",
  Menge: "Quantity",
  Gewicht: "Weight",
  Volumen: "Volume",
  Rohstoff: "Resource",
  Material: "Material",
  Bauteil: "Component",
  Ausrüstungsgegenstand: "Equipment item",
  Verbrauchsgut: "Consumable",
  Handelsware: "Commodity",
  "PERSÖNLICHES LAGER": "PERSONAL STORAGE",
  "Persönliches Inventar": "Personal inventory",
  "Dieses Lager ist leer.": "This storage is empty.",
  "Kein Gegenstand entspricht dem Filter.": "No item matches the filter.",
  Aktionen: "Actions",
  Ziel: "Destination",
  Verschieben: "Move",
  "Stapel teilen": "Split stack",
  "Der Stapel enthält nur eine Einheit und kann nicht geteilt werden.":
    "The stack holds a single unit and cannot be split.",
  "Im Ziel ist nicht genug Platz. Passende Menge:":
    "The destination does not have enough space. Quantity that fits:",
  "Passende Menge übernehmen": "Use quantity that fits",
  "Gegenstände wurden verschoben.": "Items were moved.",
  "Stapel wurde geteilt.": "The stack was split.",
  Lagerbestand: "Stored items",
  "Verwalte Schiffe, Ausrüstung und gemeinsame Flotten.":
    "Manage ships, equipment and shared fleets.",
  Schilde: "Shields",
  Treibstoff: "Fuel",
  Energie: "Energy",
  Schiffsklassen: "Ship classes",
  Wertevergleich: "Stat comparison",
  Kritisch: "Critical",
  Beschädigt: "Damaged",
  Einsatzbereit: "Operational",
  speed: "Speed",
  fuelEfficiency: "Fuel efficiency",
  energy: "Energy",
  shield: "Shields",
  cargo: "Cargo capacity",
  Schiffe: "Ships",
  Flotten: "Fleets",
  Schiffsverwaltung: "Ship management",
  Verwaltungsbereich: "Management area",
  "Eigene Schiffe": "Your ships",
  "Eigene Flotten": "Your fleets",
  "Noch keine Schiffe vorhanden.": "No ships available yet.",
  "Weiteres Schiff hinzufügen": "Add another ship",
  Schiffsname: "Ship name",
  Schiffsklasse: "Ship class",
  "Schiff erstellen": "Create ship",
  "Bis zu 20 eigene Schiffe.": "Up to 20 owned ships.",
  "Noch keine Flotten vorhanden.": "No fleets available yet.",
  "Neue Flotte erstellen": "Create a fleet",
  Flottenname: "Fleet name",
  "Flotte erstellen": "Create fleet",
  Führung: "Leader",
  "Nicht festgelegt": "Not assigned",
  Flottenzusammensetzung: "Fleet composition",
  Führungsschiff: "Flagship",
  SCHIFFSDETAILS: "SHIP DETAILS",
  Schiffdetailverwaltung: "Ship details",
  Schiffdetails: "Ship details",
  Ausrüstung: "Equipment",
  Ladung: "Cargo",
  Hülle: "Hull",
  Schiffsschadensübersicht: "Ship damage overview",
  "Schiff benötigt Aufmerksamkeit": "Ship needs attention",
  "Beschädigte Schiffssysteme sollten vor dem nächsten Einsatz geprüft werden.":
    "Damaged ship systems should be checked before the next deployment.",
  "Ausrüstung prüfen": "Inspect equipment",
  Aktivität: "Activity",
  "Keine laufende Aktivität": "No active task",
  "Modulplätze des Schiffs": "Ship module slots",
  "Freier Modulplatz": "Empty module slot",
  Belegt: "Occupied",
  Frei: "Free",
  Ausbauen: "Remove",
  "Verfügbare Module": "Available modules",
  Kompatibel: "Compatible",
  "Nicht kompatibel": "Incompatible",
  Slot: "Slot",
  Kompatibilität: "Compatibility",
  "Einbau bestätigen": "Confirm installation",
  Abbrechen: "Cancel",
  "Einheiten belegt": "units used",
  "Ladungsbewegungen und Lagertransfers werden im Inventarbereich verwaltet.":
    "Cargo transfers and storage movements are managed in the inventory area.",
  "Wähle ein Schiff aus, um seine Details zu öffnen.": "Select a ship to open its details.",
  "Änderung wurde gespeichert.": "Changes saved.",
  "Aktion konnte nicht ausgeführt werden.": "The action could not be completed.",
  "Schematische Referenzen der verfügbaren Rumpfklassen.":
    "Schematic references for the available hull classes.",
  "Die 2.5D-Grafik ergänzt die interaktive Modulplatzübersicht als räumliche Layoutreferenz.":
    "The 2.5D graphic complements the interactive module slot overview as a spatial layout reference.",
  KOMMANDOZENTRALE: "COMMAND CENTER",
  "Benachrichtigungen konnten nicht aktualisiert werden.": "Notifications could not be updated.",
  "Herstellung beendet": "Crafting finished",
  "Rezepte werden geladen …": "Loading recipes …",
  Herstellung: "Crafting",
  Herstellen: "Craft",
  "In Arbeit": "In progress",
  "Zuletzt hergestellt": "Last crafted",
  "Fertig in": "Finished in",
  "Fertig. Der Frachtraum hat nicht genug Platz für alles.":
    "Finished. The hold does not have enough room for everything.",
  Station: "Station",
  Werkstatt: "Workshop",
  Bordwerkstatt: "Onboard workshop",
  Metallplatte: "Metal plate",
  Titanlegierung: "Titanium alloy",
  Schaltkreis: "Circuit",
  Durchläufe: "Runs",
  Dauer: "Duration",
  "Bis zur Fertigstellung bleibt das Schiff an der Station.":
    "The ship stays at the station until the job is finished.",
  "An Bord dauert es länger, dafür kann das Schiff weiterreisen.":
    "Crafting aboard takes longer, but the ship can keep travelling.",
  "Zum Herstellen muss das Schiff an einer Station mit Werkstatt liegen oder eine Bordwerkstatt besitzen.":
    "To craft, the ship must be docked at a station with a workshop or have an onboard workshop.",
  "Materialien und fertige Waren liegen im Frachtraum dieses Schiffs.":
    "Materials and finished goods are kept in this ship's hold.",
  System: "System",
  "Schiff angekommen": "Ship arrived",
  "Abbau beendet": "Mining finished",
  Region: "Region",
  Benachrichtigungen: "Notifications",
  "Ungelesene Ereignisse: ": "Unread events: ",
  "Du bist auf dem neuesten Stand.": "You are all caught up.",
  "Benachrichtigungen werden geladen …": "Loading notifications …",
  "Noch keine Ereignisse vorhanden.": "No events yet.",
  "Alle als gelesen markieren": "Mark all as read",
  "Sitzung bitte erneut laden.": "Please refresh your session.",
  Neu: "New",
  "Auf Sternenkarte anzeigen": "Show on star map",
  "Alle Ereignisse anzeigen": "View all events",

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
  "Anmelden, um zu entdecken": "Sign in to discover",
  Erstentdeckung: "First discovery",
  "von ": "by ",
  Verbindung: "Connection",
  "Nicht angemeldet": "Signed out",
  Angemeldet: "Signed in",
  "Verbindungsstatus wird vorbereitet": "Preparing connection status",
  NAVIGATION: "NAVIGATION",
  "Zum Inhalt springen": "Skip to content",
  "Sitzungsstatus konnte nicht geladen werden.": "Could not load session status.",
  Einstellungen: "Settings",
  "Bitte erneut anmelden, um die Sitzung sicher zu beenden.":
    "Sign in again to end the session securely.",
  "EXPLORATION NETWORK": "EXPLORATION NETWORK",

  EINFÜHRUNG: "INTRODUCTION",
  Schritt: "Step",
  "Einführung überspringen": "Skip introduction",
  Zurück: "Back",
  Weiter: "Next",
  "Einführung abschließen": "Finish introduction",
  "Alle Themen im Nachschlagewerk öffnen": "Open all topics in the codex",
  "Die Einführung ist optional und kann jederzeit übersprungen werden. Sie verändert keinen Spielinhalt und keinen Spielfortschritt.":
    "The introduction is optional and can be skipped at any time. It does not change game content or game progress.",
  "WISSEN UND SPIELHILFE": "KNOWLEDGE AND HELP",
  "GALAKTISCHE EREIGNISSE": "GALACTIC EVENTS",
  SYSTEMNAVIGATION: "SYSTEM NAVIGATION",
  "Grafische Systemübersicht": "Graphical system overview",
  "ORBITALE SYSTEMANSICHT": "ORBITAL SYSTEM VIEW",
  "Schematische Systemansicht mit Zentralstern und Planetenorbits":
    "Schematic system view with central star and planetary orbits",
  Zentralstern: "Central star",
  Orbit: "Orbit",
  "Die Darstellung zeigt alle bekannten Planetenorbits in schematischen Abständen. Sie ist nicht maßstabsgetreu.":
    "The visualization shows all known planetary orbits at schematic distances. It is not to scale.",
  "Systemparameter fehlen.": "System parameters are missing.",
  "Systemdaten werden geladen …": "Loading system data …",
  "Systemansicht konnte nicht geladen werden.": "Could not load system view.",
  Systembereiche: "System sections",
  Übersicht: "Overview",
  ZENTRALSTERN: "CENTRAL STAR",
  SYSTEMDATEN: "SYSTEM DATA",
  "System-ID": "System ID",
  "Lokale Koordinaten": "Local coordinates",
  "Systemansicht öffnen": "Open system view",

  Ereignisübersicht: "Event overview",
  "Wichtige Entdeckungen in der Galaxie, mit betroffenen Sternensystemen und Sektorkoordinaten.":
    "Important discoveries in the galaxy, with affected star systems and sector coordinates.",
  "Ereignisse konnten nicht geladen werden.": "Could not load events.",
  "Aktualisierung läuft …": "Refreshing …",
  "Derzeit werden Systementdeckungen angezeigt. Weitere Ereignistypen werden mit den jeweiligen Spielsystemen angebunden.":
    "System discoveries are currently shown. Additional event types will be connected with their corresponding game systems.",
  "Ereignisse werden geladen …": "Loading events …",
  "Erneut versuchen": "Try again",
  "Noch keine Entdeckungsereignisse vorhanden.": "There are no discovery events yet.",
  "System entdeckt": "System discovered",
  Entdecker: "Discovered by",
  Unbekannt: "Unknown",
  "Sternenkarte öffnen": "Open star map",

  "Nach Themen suchen": "Search topics",
  "Begriff oder Thema eingeben": "Enter a term or topic",
  "Keine passenden Themen gefunden.": "No matching topics found.",

  Nachschlagewerk: "Codex",
  "Grundlagen, Abläufe und Sicherheitsregeln der Spielsysteme an einem Ort.":
    "Core concepts, workflows and security rules for game systems in one place.",
  SPIELWISSEN: "GAME KNOWLEDGE",
  "Bereich öffnen": "Open section",
  "PERSÖNLICHER FORTSCHRITT": "PERSONAL PROGRESS",
  "Empfohlene nächste Schritte": "Recommended next steps",
  "Eine persönliche Checkliste für deinen Einstieg. Du kannst jeden Punkt selbst abhaken; sie verändert keinen serverseitigen Spielfortschritt.":
    "A personal checklist for getting started. You can check off each item yourself; it does not change server-side game progress.",
  "Schritte erledigt": "Steps completed",
  Öffnen: "Open",
  "Checkliste zurücksetzen": "Reset checklist",
  "ERSTE SCHRITTE": "GETTING STARTED",
  "Einführung erneut öffnen": "Reopen introduction",
  "Deine Einführung": "Your introduction",
  "Lerne die wichtigsten Spielbereiche kennen. Die Einführung ist freiwillig und jederzeit überspringbar.":
    "Learn about the main game areas. The introduction is optional and can be skipped at any time.",
  "Einführung öffnen": "Open introduction",
  "Einführung starten": "Start introduction",
  Überspringen: "Skip",
  "Weitere Hilfen": "More help",
  "Nachschlagewerk öffnen": "Open codex",
  "Persönliche Aufgabenliste": "Personal task list",
  "Schiffe, Module und Ausrüstung": "Ships, modules and equipment",
  "Dein Schiff ist die Grundlage für Erkundung, Transport und Einsätze.":
    "Your ship is the foundation for exploration, transport and operations.",
  "Die Schiffsübersicht soll Zustand, Schäden, Ressourcen und laufende Aktivitäten zusammenführen.":
    "The ship overview will bring together condition, damage, resources and ongoing activities.",
  "Module belegen kompatible Slots. Vor dem Einbau oder Austausch werden Kompatibilität und Wertevergleich angezeigt.":
    "Modules occupy compatible slots. Compatibility and a before-and-after comparison are shown before installation or replacement.",
  "Schiffsstatus und Ausrüstung werden vom Server bestätigt; die Oberfläche ist keine Autorität für Schiffswerte.":
    "Ship status and equipment are confirmed by the server; the interface is not authoritative for ship values.",
  "Reisen und Sternenkarte": "Travel and star map",
  "Erkunde Sektoren, wähle Sternensysteme und plane deine nächsten Ziele.":
    "Explore sectors, select star systems and plan your next destinations.",
  "Sektoren und Sternensysteme werden prozedural und reproduzierbar aus Generatorversion und Seed erzeugt.":
    "Sectors and star systems are generated procedurally and reproducibly from the generator version and seed.",
  "Die Sternenkarte zeigt die Systempositionen; die Detailansicht enthält Stern, Planeten und generierte Orte.":
    "The star map shows system positions; the detail view contains the star, planets and generated locations.",
  "Schicke ein Schiff in ein System und scanne es dort. Ein Tiefenscanner findet auch Anomalien und Rohstoffvorkommen; Funde und Daten bringen Belohnungen.":
    "Send a ship to a system and scan it there. A deep scanner also finds anomalies and resource deposits; finds and data bring rewards.",
  "Ressourcenabbau und Crafting": "Resource extraction and crafting",
  "Rohstoffe bilden die Grundlage für Herstellung, Reparatur und Ausbau.":
    "Raw materials are the basis for manufacturing, repairs and upgrades.",
  "Abbau, Verarbeitung und Herstellung sind getrennte Spielabläufe mit eigenen Kosten und Ergebnissen.":
    "Extraction, processing and manufacturing are separate gameplay workflows with their own costs and outcomes.",
  "Ressourcenbestände und Herstellungsergebnisse werden ausschließlich serverseitig berechnet.":
    "Resource balances and manufacturing results are calculated exclusively on the server.",
  "Die entsprechenden Spielaktionen sind noch nicht in der Clientoberfläche freigeschaltet.":
    "The corresponding gameplay actions are not yet enabled in the client interface.",
  "Handel und Wirtschaft": "Trade and economy",
  "Vergleiche regionale Angebote und bestätige Handelsmengen und Preise bewusst.":
    "Compare regional offers and deliberately confirm trade quantities and prices.",
  "Handelsangebote sollen nach Kategorie, Preis, Menge und Gegenstandsart filterbar sein.":
    "Trade offers can be filtered by category, price, quantity and item type.",
  "Ein Handel wird in einer separaten Maske mit Menge und Preis bestätigt.":
    "A trade is confirmed in a separate dialog with quantity and price.",
  "Marktpreise, verfügbare Mengen und Transaktionen bleiben serverautoritativ.":
    "Market prices, available quantities and transactions remain server-authoritative.",
  "Missionen und Fraktionen": "Missions and factions",
  "Aufträge und Fraktionen strukturieren Ziele und Beziehungen in der Galaxie.":
    "Missions and factions structure objectives and relationships in the galaxy.",
  "Missionen besitzen Anforderungen, Ziele, Status und Belohnungen.":
    "Missions have requirements, objectives, status and rewards.",
  "Fraktionsbeziehungen können Zugänge, Angebote und Ereignisse beeinflussen.":
    "Faction relationships can influence access, offers and events.",
  "Crews und soziale Funktionen": "Crews and social features",
  "Crewmitglieder und Kommunikation unterstützen gemeinsame Vorhaben.":
    "Crew members and communication support shared ventures.",
  "Crewverwaltung soll Rollen, Fähigkeiten, Status und Aktivitäten übersichtlich darstellen.":
    "Crew management will clearly display roles, skills, status and activities.",
  "Nachrichten und Chat werden als getrennte Kommunikationsbereiche geführt.":
    "Messages and chat are maintained as separate communication areas.",
  "Private Kommunikation und Berechtigungen müssen serverseitig abgesichert werden.":
    "Private communication and permissions must be secured server-side.",
  "Basenbau und Besitz": "Base building and ownership",
  "Eigene Standorte erweitern Lagerung, Produktion und langfristige Präsenz.":
    "Owned locations expand storage, production and long-term presence.",
  "Stationen und Basen erhalten eigene Verwaltungsansichten und Kapazitätsanzeigen.":
    "Stations and bases receive dedicated management views and capacity displays.",
  "Besitz, Bauzustand und verfügbare Einrichtungen werden vom Server bestätigt.":
    "Ownership, construction state and available facilities are confirmed by the server.",
  "Standort- und Bauaktionen werden erst mit den zugehörigen Spielsystemen aktiviert.":
    "Location and construction actions will be enabled once the corresponding game systems are available.",
  "Automatisierung und selbstständige Schiffe": "Automation and autonomous ships",
  "Automatisierte Abläufe sollen wiederkehrende Aufgaben übernehmen.":
    "Automated workflows will take over repetitive tasks.",
  "Automatisierungen benötigen klar definierte Bedingungen, Grenzen und Abbruchmöglichkeiten.":
    "Automations need clearly defined conditions, limits and cancellation options.",
  "Selbstständige Schiffe führen nur serverseitig bestätigte Aufträge aus.":
    "Autonomous ships execute only server-confirmed orders.",
  "Status und Ergebnisse müssen auch nach einer Wiederverbindung nachvollziehbar sein.":
    "Status and results must remain traceable after reconnecting.",
  "Konto und Sicherheit": "Account and security",
  "Schütze deinen Zugang und überprüfe aktive Sitzungen.":
    "Protect your access and review active sessions.",
  "Anmeldung unterstützt einen zusätzlichen Authenticator-Code, wenn Zwei-Faktor-Authentifizierung aktiviert ist.":
    "Sign-in supports an additional authenticator code when two-factor authentication is enabled.",
  "Die Kontoseite listet aktive Sitzungen und erlaubt ihren Widerruf.":
    "The account page lists active sessions and allows them to be revoked.",
  "Der CSRF-Token bleibt nur im Arbeitsspeicher. Nach einem Neuladen ist für schreibende Kontoaktionen eine erneute Anmeldung erforderlich.":
    "The CSRF token remains in memory only. After a reload, sign in again to perform account changes.",
  "Einen Sektor erkunden": "Explore a sector",
  "Öffne die Sternenkarte, lade einen Sektor und wähle ein Sternensystem aus.":
    "Open the star map, load a sector and select a star system.",
  "Eine Entdeckung registrieren": "Register a discovery",
  "Melde dich an und registriere die Entdeckung eines noch nicht entdeckten Systems.":
    "Sign in and register the discovery of a system that has not yet been discovered.",
  "Aktive Sitzungen prüfen": "Review active sessions",
  "Kontrolliere die Sitzungen deines Kontos und widerrufe nicht mehr benötigte Zugänge.":
    "Review your account sessions and revoke access you no longer need.",
  "Einstellungen anpassen": "Adjust settings",
  "Wähle Sprache, Schriftgröße und Audioeinstellungen.":
    "Choose your language, font size and audio settings.",
  "Nachschlagewerk lesen": "Read the codex",
  "Sieh dir die Grundlagen der wichtigsten Spielsysteme an.":
    "Review the basics of the main game systems.",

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
  FLOTTENKOMMANDO: "FLEET COMMAND",
  "2D-SCHIFFSDARSTELLUNG": "2D SHIP VISUALIZATION",
  "Top-Down-Schemata": "Top-down schematics",
  "Die folgenden Vektorgrafiken sind Designreferenzen für die spätere Schiffsverwaltung. Sie stellen keine vorhandenen Spielerschiffe dar.":
    "The following vector graphics are design references for the future ship management view. They do not represent existing player ships.",
  "SCHEMATISCHE REFERENZ": "SCHEMATIC REFERENCE",
  Aufklärer: "Scout",
  Kurier: "Courier",
  Fregatte: "Frigate",
  "Kompakte Silhouette für Erkundungs- und Aufklärungsaufgaben.":
    "Compact silhouette for exploration and reconnaissance missions.",
  "Ausgewogene Silhouette für Transport und Versorgung.":
    "Balanced silhouette for transport and supply.",
  "Verstärkte Silhouette für Begleitschutz und längere Einsätze.":
    "Reinforced silhouette for escort and extended operations.",
  "Schematische Draufsicht: ": "Schematic top-down view: ",
  "Schiffsdaten, Besitz, Ressourcen, Schäden und Flottenaktionen werden erst angezeigt, wenn die autoritativen Schiffs- und Persistenzdienste angebunden sind.":
    "Ship data, ownership, resources, damage and fleet actions will appear once the authoritative ship and persistence services are connected.",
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
  "PLANETARE ERKUNDUNG": "PLANETARY EXPLORATION",
  "Planetenparameter fehlen.": "Planet parameters are missing.",
  "Planetenoberfläche konnte nicht geladen werden.": "Could not load planetary surface.",
  "Oberflächendaten werden generiert …": "Generating surface data …",
  Planetenoberfläche: "Planet surface",
  Geländefelder: "terrain cells",
  "Zur Systemansicht": "Back to system view",
  LANDESTELLEN: "LANDING SITES",
  "Generierte Landestellen": "Generated landing sites",
  "Dieser Planet besitzt keine stabile Oberfläche für eine Landung.":
    "This planet has no stable surface for landing.",
  Landestelle: "Landing site",
  Gelände: "Terrain",
  "Ausgewählte Landestelle": "Selected landing site",
  "2D-Renderer wird vorbereitet oder ist nicht verfügbar. Landestellen und Geländedaten bleiben unten zugänglich.":
    "The 2D renderer is starting or is unavailable. Landing sites and terrain data remain accessible below.",
  "Die Geländeansicht ist prozedural und reproduzierbar. Landestellen sind derzeit reine Erkundungsmarkierungen; Landung, Bau, Besitz und Einrichtungen werden erst mit den zugehörigen serverseitigen Spielsystemen aktiviert.":
    "The terrain view is procedural and reproducible. Landing sites are currently exploration markers only; landing, construction, ownership and facilities will be enabled with their corresponding server-side game systems.",
  "Oberfläche ansehen": "View surface",
  Fels: "Rock",
  Staub: "Dust",
  Krater: "Crater",
  Eis: "Ice",
  Schnee: "Snow",
  Wasser: "Water",
  Sand: "Sand",
  Vegetation: "Vegetation",
  Wolken: "Clouds",

  rock: "Rock",
  dust: "Dust",
  crater: "Crater",
  snow: "Snow",
  water: "Water",
  sand: "Sand",
  vegetation: "Vegetation",
  cloud: "Cloud",
  "Bitte erneut anmelden, um ein Serverupdate zu starten.":
    "Please sign in again to start a server update.",
  "Update konnte nicht gestartet werden.": "Could not start the update.",
  "Update-Status konnte nicht geladen werden.": "Could not load update status.",
  SERVERADMINISTRATION: "SERVER ADMINISTRATION",
  "Server aktualisieren": "Update server",
  "Das Update lädt den neuesten Stand des installierten GitHub-Branches. Vor dem Update wird automatisch ein PostgreSQL-Backup erstellt.":
    "The update pulls the latest state of the installed GitHub branch. A PostgreSQL backup is created automatically before the update.",
  "Wird gestartet …": "Starting …",
  "Update starten": "Start update",
  "Status aktualisieren": "Refresh status",
  Status: "Status",
  "2.5D-SCHIFFSAUSBAU": "2.5D SHIP UPGRADES",
  "Perspektivisches Moduldeck": "Perspective module deck",
  "Diese 2.5D-Grafik ist eine Layoutreferenz für spätere Upgrade-Menüs. Sie zeigt keine installierten Module oder verfügbaren Ausbaustufen.":
    "This 2.5D graphic is a layout reference for future upgrade menus. It does not show installed modules or available upgrade levels.",
  "Perspektivische 2.5D-Ansicht eines schematischen Schiffsdecks":
    "Perspective 2.5D view of a schematic ship deck",
  Antrieb: "Drive",
  Reaktor: "Reactor",
  Fracht: "Cargo",
  Utility: "Utility",
  "Schiffsname wurde gespeichert.": "Ship name saved.",
  "Schiffsname konnte nicht gespeichert werden.": "Could not save ship name.",
  "PERSÖNLICHER SCHIFFSBESTAND": "PERSONAL SHIP INVENTORY",
  "Dein Schiff": "Your ship",
  "Schiffsdaten werden geladen …": "Loading ship data …",
  Frachtraum: "Cargo hold",
  "Namen speichern": "Save name",
  "Bitte erneut anmelden, um Änderungen sicher zu speichern.":
    "Please sign in again to save changes securely.",
  "Die folgenden Vektorgrafiken sind Designreferenzen für weitere Schiffsklassen. Das persönliche Startschiff oben wird bereits serverseitig verwaltet.":
    "The following vector graphics are design references for additional ship classes. Your personal starter ship above is already managed by the server.",
  "Das Startschiff und sein Name sind persistent und serverautoritativ. Reparaturen, Ausrüstung, weitere Schiffe und Flottenaktionen werden in den folgenden Arbeitspaketen ergänzt.":
    "Your starter ship and its name are persistent and server-authoritative. Repairs, equipment, additional ships and fleet actions will be added in subsequent work packages.",
  "Deine Entdeckungen werden mit deinem serverseitigen Konto-Fortschritt abgeglichen. Weitere persönliche Ziele kannst du selbst abhaken.":
    "Your discoveries are synchronized with your server-side account progress. You can check off other personal goals yourself.",
  "Aufträge nimmst du an einer Station an, an der eines deiner Schiffe liegt. Die Belohnung erhältst du am Ziel.":
    "You accept missions at a station where one of your ships is docked. You receive the reward at the target.",
  MISSIONEN: "MISSIONS",
  Missionen: "Missions",
  "Stationen vergeben Aufträge an Schiffe vor Ort. Die Angebote wechseln regelmäßig.":
    "Stations offer missions to ships that are docked there. The offers change regularly.",
  "Deine Missionen": "Your missions",
  "Du hast noch keine Mission angenommen.": "You have not accepted a mission yet.",
  Angebote: "Offers",
  "Alle Angebote dieser Station sind vergeben.": "You have taken all offers of this station.",
  "Neue Angebote ab": "New offers from",
  "Rohstoffe liefern": "Deliver resources",
  "Fracht transportieren": "Transport cargo",
  "System erkunden": "Explore a system",
  Belohnung: "Reward",
  Annehmen: "Accept",
  Abschließen: "Complete",
  "Mission abbrechen": "Cancel mission",
  Abgeschlossen: "Completed",
  Abgebrochen: "Cancelled",
  Lichteinheiten: "light units",
  "Mission angenommen.": "Mission accepted.",
  "Mission abgeschlossen. Die Belohnung ist gutgeschrieben.":
    "Mission completed. The reward has been credited.",
  "Mission abgebrochen.": "Mission cancelled.",
  "Bring die Ware im Frachtraum eines Schiffs zum Ziel.":
    "Bring the goods to the target in a ship's hold.",
  "Reise nach der Annahme mit einem Schiff zum Ziel.":
    "Travel to the target with a ship after accepting.",
  "Bereit zum Abschließen.": "Ready to complete.",
  "Abbrechen entfernt die Missionsfracht und kostet Ruf. Das Angebot kommt nicht zurück.":
    "Cancelling removes the mission cargo and costs reputation. The offer does not come back.",
  Frachtcontainer: "Cargo container",
  "Missionen werden geladen …": "Loading missions …",
  Fraktion: "Faction",
  "Fraktionen und Ruf": "Factions and reputation",
  FRAKTIONEN: "FACTIONS",
  "Nur bei gutem Ruf": "Only with a good reputation",
  "Missionen und Verkäufe an Stationen verbessern deinen Ruf bei der Fraktion, der das System gehört.":
    "Missions and sales to stations improve your reputation with the faction that controls the system.",
  Verbündet: "Allied",
  Befreundet: "Friendly",
  Neutral: "Neutral",
  Unfreundlich: "Unfriendly",
  Feindlich: "Hostile",
  Ruf: "Reputation",
  "Nächste Stufe ab": "Next level from",
  "Stationspreise und Missionslohn": "Station prices and mission rewards",
  "Verbündete Fraktion": "Allied faction",
  Rivale: "Rival",
  "Bekannte Systeme": "Known systems",
  "Keine Systeme in der Nähe deiner Schiffe.": "No systems near your ships.",
  "Fraktionen werden geladen …": "Loading factions …",
  "Zu den Missionen": "To the missions",
  Handelsliga: "Trade League",
  Forschungsunion: "Science Union",
  Bergbaugilde: "Miners' Guild",
  Grenzallianz: "Frontier Alliance",
  "Händler und Reedereien, die offene Handelswege sichern.":
    "Traders and shipping companies that keep trade routes open.",
  "Wissenschaftler, die unbekannte Systeme erforschen.": "Scientists who explore unknown systems.",
  "Bergleute und Hüttenbetriebe mit eigenen Stationen.":
    "Miners and smelters with their own stations.",
  "Siedler, die abgelegene Systeme gemeinsam verwalten.":
    "Settlers who run remote systems together.",
  "Bug beschädigt, Angriff halbiert": "Bow damaged, attack halved",
  "Backbord beschädigt": "Port side damaged",
  "Steuerbord beschädigt": "Starboard side damaged",
  "Antrieb beschädigt, Schiff langsamer": "Drive damaged, ship is slower",
  "Schilde verstärkt": "Shields boosted",
  "Rückzug gelungen": "Retreat succeeded",
  "Rückzug misslungen": "Retreat failed",
  Treffer: "Hit",
  "Waffen der Piraten ausgefallen": "Pirate weapons disabled",
  "Antrieb der Piraten ausgefallen": "Pirate drive disabled",
  "Erlittener Schaden": "Damage taken",
  "Entscheidung nötig": "Decision needed",
  Gewonnen: "Won",
  Entkommen: "Escaped",
  "Fracht abgegeben": "Cargo handed over",
  Besiegt: "Defeated",
  Piratenangriffe: "Pirate attacks",
  Piratenangriff: "Pirate attack",
  "Das Schiff wartet auf deine Entscheidung. Die Reise ruht so lange.":
    "The ship is waiting for your decision. The journey is on hold until then.",
  "Deine Schilde": "Your shields",
  "Deine Hülle": "Your hull",
  "Dein Angriff": "Your attack",
  "Hülle der Piraten": "Pirate hull",
  "Angriff der Piraten": "Pirate attack value",
  "Waffen ausgefallen": "weapons disabled",
  Angreifen: "Attack",
  "Auf Waffen zielen": "Aim at weapons",
  "Auf Antrieb zielen": "Aim at drive",
  "Schilde verstärken": "Boost shields",
  Rückzug: "Retreat",
  "Automatisch kämpfen": "Fight automatically",
  "Gesamte Fracht abgeben": "Hand over all cargo",
  "Frühere Angriffe": "Earlier attacks",
  Beute: "Loot",
  "Fracht verloren, Schiff geborgen": "Cargo lost, ship recovered",
  Gesichert: "Secured",
  "Teilweise gesichert": "Partly secured",
  Gefährlich: "Dangerous",
  "Gefahr am Ziel": "Danger at the destination",
  "Risiko eines Angriffs": "risk of an attack",
  "Von Piraten angehalten": "Stopped by pirates",
  Bewaffnung: "Weapon",
  Reparieren: "Repair",
  "Reparaturen sind an Handelsstationen möglich.": "Repairs are possible at trading stations.",
  "Schäden am Bug halbieren den Angriff, Schäden am Heck bremsen das Schiff.":
    "Damage to the bow halves the attack, damage to the stern slows the ship down.",
  Piratenspäher: "Pirate scout",
  Piratenkorsar: "Pirate corsair",
  Impulslaser: "Pulse laser",
  Ionenkanone: "Ion cannon",
  Railgun: "Railgun",
  attack: "Attack",
  disable: "Disable chance",
  Erkundung: "Exploration",
  Bekannt: "Known",
  "Vollständig erkundet": "Fully explored",
  Unerforscht: "Unexplored",
  "Erkundungsdaten werden geladen …": "Loading exploration data \u2026",
  Tiefenscan: "Deep scan",
  "Einfacher Scan": "Basic scan",
  "Tiefenscan starten": "Start deep scan",
  "System scannen": "Scan system",
  "Zum Scannen und Untersuchen muss eines deiner Schiffe hier sein.":
    "One of your ships must be here to scan and investigate.",
  "Gefundene Orte": "Places found",
  Fund: "Found",
  Untersucht: "Investigated",
  Untersuchen: "Investigate",
  "Unklare Signale": "Unclear signals",
  "Ein Tiefenscanner aus Werft oder Werkstatt zeigt, was dahintersteckt.":
    "A deep scanner from a shipyard or workshop reveals what is behind them.",
  Rohstoffvorkommen: "Resource deposits",
  "Zum Logbuch": "Open logbook",
  "Erkundungsdaten verkauft.": "Exploration data sold.",
  LOGBUCH: "LOGBOOK",
  Logbuch: "Logbook",
  "Hier stehen die Systeme, die du gescannt hast. Stationen kaufen die Daten, solange sie neu für sie sind.":
    "These are the systems you have scanned. Stations buy the data as long as it is new to them.",
  "Logbuch wird geladen …": "Loading logbook \u2026",
  "Zum Verkaufen muss eines deiner Schiffe an einer Station liegen.":
    "One of your ships must be docked at a station to sell.",
  "Du hast noch kein System gescannt.": "You have not scanned a system yet.",
  "Untersuchte Orte": "Places investigated",
  "Wert der Daten": "Value of the data",
  "Daten verkaufen": "Sell data",
  Verkauft: "Sold",
  "Dieses System ist noch nicht erkundet.": "This system has not been explored yet.",
  Tiefenscanner: "Deep scanner",
  "Unbekanntes Artefakt": "Unknown artifact",
  "Gescannte Systeme ansehen und Daten verkaufen.": "View scanned systems and sell data.",
  "Hier findest du Ankünfte, Piratenangriffe, beendeten Abbau und fertige Waren deiner Schiffe, Nachrichten und Freundschaftsanfragen sowie Entdeckungen in der Galaxie.":
    "Here you find arrivals, pirate attacks, finished mining and finished goods of your ships, messages and friend requests as well as discoveries in the galaxy.",
  Freundschaftsanfrage: "Friend request",
  "Freundschaft bestätigt": "Friendship confirmed",
  "Neue private Nachricht": "New private message",
  "Chat und Freunde": "Chat and friends",
  KOMMUNIKATION: "COMMUNICATION",
  "Globaler Chat": "Global chat",
  "Gelesene Nachrichten verschwinden nach einem Tag, ungelesene nach einer Woche.":
    "Read messages disappear after a day, unread ones after a week.",
  "Alle Spieler lesen mit. Nachrichten verschwinden nach einer Stunde.":
    "All players can read this. Messages disappear after an hour.",
  Nachrichten: "Messages",
  Entfernen: "Remove",
  "Noch keine Nachrichten.": "No messages yet.",
  Nachricht: "Message",
  Senden: "Send",
  "Profil gespeichert.": "Profile saved.",
  Schreiben: "Write",
  "Freundschaft anfragen": "Request friendship",
  "Anfrage gesendet.": "Request sent.",
  Blockieren: "Block",
  "Spieler blockiert.": "Player blocked.",
  "Kontakte werden geladen …": "Loading contacts \u2026",
  Unterhaltungen: "Conversations",
  neu: "new",
  Freunde: "Friends",
  "Genauer Spielername": "Exact player name",
  Suchen: "Search",
  "möchte mit dir befreundet sein": "wants to be your friend",
  "Ihr seid jetzt befreundet.": "You are now friends.",
  Ablehnen: "Decline",
  "Anfrage entfernt.": "Request removed.",
  "Status verborgen": "Status hidden",
  Online: "Online",
  Offline: "Offline",
  "Freundschaft beenden": "End friendship",
  "Freundschaft beendet.": "Friendship ended.",
  "Anfrage wartet auf Antwort": "Request is waiting for an answer",
  "Noch keine Freunde. Suche einen Spieler über seinen Namen.":
    "No friends yet. Search for a player by name.",
  "Im selben System": "In the same system",
  Blockiert: "Blocked",
  Freigeben: "Unblock",
  "Blockierung aufgehoben.": "Player unblocked.",
  "Mein Profil": "My profile",
  Avatar: "Avatar",
  "Online-Status verbergen": "Hide online status",
  "Jüngstes Ereignis": "Recent event",
  "Jüngste Ereignisse": "Recent events",
};
const germanOverrides: Record<string, string> = {
  "Deep scanner": "Tiefenscanner",
  "Reveals deposits and anomalies when scanning a system.":
    "Zeigt beim Scannen eines Systems Vorkommen und Anomalien.",
  "Pulse laser": "Impulslaser",
  "Light all-round weapon.": "Leichte Waffe für alle Zwecke.",
  "Ion cannon": "Ionenkanone",
  "Disables enemy weapons and drives more often.":
    "Setzt Waffen und Antriebe der Gegner häufiger außer Kraft.",
  "Heavy weapon for large hulls.": "Schwere Waffe für größere Schiffe.",
  attack: "Angriff",
  disable: "Ausfallchance",
  "Ion drive": "Ionenantrieb",
  "Fusion drive": "Fusionsantrieb",
  "Compact reactor": "Kompaktreaktor",
  "Shield booster": "Schildverstärker",
  "Cargo expander": "Frachtraumerweiterung",
  "Mining laser": "Bergbaulaser",
  Workshop: "Bordwerkstatt",
  "Crafts items aboard the ship.": "Stellt Gegenstände an Bord her.",
  "Gas collector": "Gassammler",
  "Efficient standard propulsion.": "Sparsamer Standardantrieb.",
  "High-output propulsion with greater fuel demand.":
    "Starker Antrieb mit höherem Treibstoffbedarf.",
  "Reliable energy generation.": "Zuverlässige Energieversorgung.",
  "Additional shield capacity.": "Zusätzliche Schildkapazität.",
  "Additional cargo capacity.": "Zusätzlicher Frachtraum.",
  "Extracts ore, ice and crystals. Basic equipment.":
    "Baut Erz, Eis und Kristalle ab. Grundausstattung.",
  "Extracts gases from gas giants and oceans. Basic equipment.":
    "Sammelt Gase von Gasriesen und Ozeanplaneten. Grundausstattung.",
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
  "Jüngstes Ereignis": "Jüngstes Ereignis",
  "Jüngste Ereignisse": "Jüngste Ereignisse",
  settlement: "Siedlung",
  anomaly: "Anomalie",
  wreck: "Wrack",
};
export function translateMessage(language: Language, key: string): string {
  const translated = messages[language][key as keyof typeof messages.de];
  if (translated) return translated;
  return language === "en" ? (englishOverrides[key] ?? key) : (germanOverrides[key] ?? key);
}
export function hasTranslation(language: Language, key: string): boolean {
  const dictionary = messages[language] as Readonly<Record<string, string>>;
  const overrides = language === "en" ? englishOverrides : germanOverrides;
  return (
    Object.prototype.hasOwnProperty.call(dictionary, key) ||
    Object.prototype.hasOwnProperty.call(overrides, key)
  );
}
export function useTranslation() {
  const { language } = usePreferences();
  return useCallback((key: string) => translateMessage(language, key), [language]);
}

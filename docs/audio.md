# Klang

Alle Klänge entstehen im Browser mit der Web Audio API (`src/client/audio/`). Es gibt keine Klangdateien,
also auch keine Ladezeit, keine Lizenzen und keinen Netzwerkzugriff.

- **Musik:** Langsam ineinander übergehende Klangflächen aus vier Akkorden.
- **Umgebung:** Rauschen und tiefes Brummen, je nach Seite für Schiff, Station, Planet oder freien Raum.
- **Effekte:** Kurze Klänge für Klicks, angenommene und abgelehnte Befehle, Start, Handel, Bau, Abbau, Kampf,
  Scan, Nachricht und neue Benachrichtigungen.

`model.ts` ordnet Seiten und Befehle den Klängen zu und kommt ohne Browser aus. `engine.ts` erzeugt sie.
`useGameAudio.ts` verbindet beides mit der Oberfläche. Ein neuer Befehl bekommt automatisch einen
Bestätigungston, einen eigenen erhält er mit einem Eintrag in `model.ts`.

Browser erlauben Ton erst nach der ersten Eingabe. Bis dahin entsteht nichts. Bei ausgeschaltetem Ton oder
verdecktem Fenster ruht die Ausgabe vollständig und braucht keine Rechenzeit. Musik, Effekte und Umgebung haben
eigene Regler, gespeichert im Browser. Kein Ton trägt eine Information, die nicht auch als Text erscheint.

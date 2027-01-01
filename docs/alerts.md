# Benachrichtigungen außerhalb des Spiels

Spieler erfahren auf Wunsch per Browser oder E-Mail, was passiert ist. Grundlage sind dieselben Ereignisse wie in
der Ereignisübersicht. Unter „Einstellungen“ ist jede Art für jeden Weg einzeln wählbar: Gefahr, Reisen und Aufträge,
Arbeit, Handel, Mitspieler, Crew und Erfolge. Am Anfang ist alles aus. Wer Meldungen im Browser einschaltet, bekommt
zunächst Gefahr, Reisen, Arbeit und Mitspieler. Gemeldet wird nur, was nach dem Einschalten geschieht.

## Browser

- Nötig ist eine Adresse mit HTTPS (`PUBLIC_APP_URL`). Auf iPhone und iPad muss das Spiel als App installiert sein.
- Der Server weckt den Browser über dessen Meldungsdienst (Web Push, RFC 8030 und 8292). Die Nachricht ist leer:
  `public/sw.js` fragt danach `GET /api/alerts/waiting` und zeigt das Ergebnis. Google, Mozilla, Apple und Microsoft
  erfahren also nichts über das Spiel.
- Der Server ruft nur die Adressen dieser vier Dienste auf (`src/server/alerts/push.ts`), sonst könnte ein Spieler ihn
  zu beliebigen Zielen schicken.
- Ein angemeldeter Browser gehört zu seiner Sitzung. Nach dem Abmelden oder Sperren kommt nichts mehr.
- Der Schlüssel des Servers entsteht beim ersten Start und steht in `push_keys`. Ginge er verloren, müssten alle Browser
  neu eingeschaltet werden; die Datensicherung enthält ihn.

## E-Mail

- Wer sich ohne Einladung registriert, hat seine Adresse nicht bestätigt. Deshalb schickt das Spiel vorher einen Code mit
  sechs Ziffern. Er gilt 30 Minuten und fünf Versuche, der nächste kommt frühestens nach zehn Minuten.
- Eine E-Mail sammelt alle neuen Ereignisse. Sie kommt erst, wenn ein Ereignis zehn Minuten ungelesen ist, und höchstens
  einmal je Stunde. Was der Spieler inzwischen im Spiel gelesen hat, fehlt darin. Beide Zeiten sind im Adminbereich unter
  „Chat und Gemeinschaft“ einstellbar.
- Scheitert der Versand, bleiben die Ereignisse für den nächsten Versuch stehen.

Nachrichten nennen die Art des Ereignisses und Namen, aber nie den Text privater Nachrichten.

## Installation als App

`public/manifest.webmanifest`, die Symbole und `public/sw.js` machen das Spiel installierbar. Der Service Worker
speichert nichts: Das Spiel kommt immer frisch vom Server, ohne Verbindung erscheint ein kurzer Hinweis.

## HTTP-Schnittstelle

| Methode | Pfad | Zweck |
| --- | --- | --- |
| GET | `/api/alerts` | Auswahl, öffentlicher Schlüssel, Stand der E-Mail-Adresse |
| POST | `/api/alerts` | Auswahl speichern: `language`, `push`, `mail` |
| GET | `/api/alerts/waiting` | Ungelesene Ereignisse der letzten 24 Stunden für den geweckten Browser |
| POST | `/api/alerts/browser` | Diesen Browser an- oder abmelden: `endpoint`, `active` |
| POST | `/api/alerts/code` | Code an die eigene Adresse schicken |
| POST | `/api/alerts/confirm` | Adresse mit dem Code bestätigen |

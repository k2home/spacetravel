# Sicherheit und Datenschutz

## Bedrohungsmodell

| Bereich            | Bedrohung                                               | Schutz                                                                                                                                                                                                |
| ------------------ | ------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Client             | Eingeschleustes HTML oder Skript in Namen und Texten    | React gibt Texte sicher aus, kein rohes HTML; die Content-Security-Policy erlaubt nur eigene Skripte und Verbindungen                                                                                 |
| Client             | Einbettung in fremde Seiten                             | `frame-ancestors 'none'`                                                                                                                                                                              |
| Client             | Manipulierte Werte, Preise oder Zeiten                  | Der Server entscheidet alle Regeln und prüft jede Eingabe                                                                                                                                             |
| API                | Fremde Seiten lösen Aktionen aus                        | CSRF-Token für alle schreibenden Anfragen, Cookies mit `SameSite=Lax`                                                                                                                                 |
| API                | Wiederholte oder gleichzeitige Anfragen                 | Idempotenzschlüssel, Zeilensperren und Prüfungen in der Datenbank                                                                                                                                     |
| API                | Erraten von Passwörtern und Codes, Suche nach Adressen  | Langsames scrypt, enge Limits, einheitliche Antworten, Codes nur einmal gültig                                                                                                                        |
| API                | Massenhaft angelegte Konten | Enges Limit je Adresse, einstellbare Höchstzahl neuer Konten je 24 Stunden, Registrierung abschaltbar |
| API                | SQL-Injection                                           | Nur Anfragen mit Parametern                                                                                                                                                                           |
| API                | Überlastung                                             | Limits je Sitzung und je Adresse, höchstens 16 KB je Anfrage                                                                                                                                          |
| Echtzeitverbindung | Fremde Seite öffnet eine Verbindung                     | Prüfung der Herkunft und der Sitzung, Limit für Verbindungen                                                                                                                                          |
| Echtzeitverbindung | Mithören fremder Inhalte                                | Hinweise nennen nur das Thema, den Inhalt lädt der Client über die geprüfte API; ungültige Sitzungen werden getrennt                                                                                  |
| Adminzugang        | Missbrauch einer Sitzung oder zu weite Rechte           | Einzelrechte je Route, Audit-Protokoll, Begründung für jede Änderung, Zwei-Faktor-Anmeldung empfohlen, niemand ändert das eigene Konto                                                                                                   |
| Adminzugang        | Ausfall des einzigen Administrators                     | Das letzte Administratorkonto kann weder gelöscht noch gesperrt oder herabgestuft werden                                                                                                                                              |
| Betrieb            | Zugriff auf Datenbank, Backups oder Schlüssel           | Nur Hashes von Sitzungen und Links, verschlüsselte TOTP-Geheimnisse, Regeln für Zugänge weiter unten                                                                                                  |
| Betrieb            | Verwundbare Abhängigkeiten                              | Automatische Prüfung bei jeder Änderung                                                                                                                                                               |

Für Anfragen zählt ein enges Limit je Sitzung und ein weites je Netzwerkadresse. So stören sich Spieler
hinter demselben Anschluss oder Reverse Proxy nicht gegenseitig. Der mitgelieferte
Proxy nennt die Adresse jedes Besuchers, und der Server glaubt ihm nur mit `TRUST_PROXY=true`. Ohne diese Einstellung
teilen sich alle Besucher hinter einem Proxy die Limits seiner Adresse. HTTPS und `Strict-Transport-Security` übernimmt
ebenfalls der Proxy (`scripts/spacetravel.caddy`).

## Kontolöschung

Spieler beantragen die Löschung auf der Kontoseite mit Spielername, Passwort und, falls aktiv, einem
Code der Authenticator-App. Danach läuft eine Wartefrist von **14 Tagen**. Bis dahin
funktioniert das Konto normal, und der Antrag lässt sich zurücknehmen. Danach löscht ein
Hintergrundjob:

- E-Mail-Adresse, Name, Passwort, Sitzungen, Rollen, Einladungen an diese Adresse
- Schiffe, Reisen, Waren, Lager, Planeten und Basen, Missionen, Aufträge, Ruf und Vermessungen
- Angebote, Kaufgesuche und Tauschvorschläge
- Freundschaften, Nachrichten und eigene Benachrichtigungen sowie Hinweise bei anderen Spielern

Nichts wird übertragen oder ausgezahlt. Das Geld fließt an die galaktische Kasse zurück, damit die
Geldmenge stimmt. Schiffe der Crew bleiben bei der Crew. Leitet der Spieler eine Crew, übernimmt die
Stellvertretung, sonst das ranghöchste Mitglied **(vorläufig)**. Eine Crew ohne weitere Mitglieder
wird aufgelöst.

Bücher, die vollständig bleiben müssen, behalten nur die zufällige Kennung des Kontos: Geldbuch,
Marktverkäufe, Lagerbewegungen, Audit-Protokoll, Abwicklung aufgelöster Crews und Entdeckungen. Der
Name verschwindet auch aus Crew-Protokoll und Abstimmungen. Hat ein Spieler früher anders geheißen,
können alte Einträge im Crew-Protokoll den früheren Namen noch enthalten. Auch Freitext, den andere
geschrieben haben, bleibt unverändert.

### Wiederherstellung eines Backups

Die Tabelle `account_deletions` enthält nur Kennung und Zeitpunkte und überlebt das Konto. 
`scripts/restore.sh` sichert sie vor der Wiederherstellung und ergänzt sie danach. Wer ein Backup von Hand
einspielt oder die Warnung des Skripts sieht, macht dasselbe, bevor Spieler wieder Zugriff erhalten:

```sh
psql "$DATABASE_URL" -c "\copy account_deletions TO 'deletions.csv' CSV"
# Backup einspielen, dann:
psql "$DATABASE_URL" -c "CREATE TEMP TABLE restored (LIKE account_deletions)" \
  -c "\copy restored FROM 'deletions.csv' CSV" \
  -c "INSERT INTO account_deletions SELECT * FROM restored
      ON CONFLICT (account_id) DO UPDATE SET completed_at = excluded.completed_at"
```

Der Job läuft alle zehn Minuten und löscht zurückgekehrte Konten erneut.

## Aufbewahrung

Alle Fristen sind beschlossen (2026-12-31) und stehen zentral im Code.

| Daten                                                        | Frist                                                   |
| ------------------------------------------------------------ | ------------------------------------------------------- |
| Beendete Sitzungen, benutzte oder abgelaufene Links          | 30 Tage (`src/server/accounts/retention.ts`)            |
| Benachrichtigungen zu Freunden, Nachrichten und Tausch       | 30 Tage                                                 |
| Alle anderen Benachrichtigungen                              | 90 Tage                                                 |
| Für Meldungen angemeldete Browser                            | mit der Sitzung, siehe [alerts.md](alerts.md)           |
| Chatnachrichten                                              | siehe [social.md](social.md)                            |
| Aktionsprotokoll einer Crew                                  | 30 Tage                                                 |
| Erledigte Meldungen über Spieler                             | 365 Tage nach der Entscheidung                          |
| Beantwortete Rückmeldungen zum Spiel                         | 365 Tage nach der Antwort                               |
| Audit-Protokoll, Geldbuch und Marktverkäufe                  | unbegrenzt; bei Fehlanmeldungen nur ein Hash der Adresse |

## Logs

Der Server schreibt JSON-Zeilen. Unerwartete Fehler nennen Art, Fehlercode und Stellen im Code. Die
Fehlermeldung selbst fehlt absichtlich, weil sie Eingaben zitieren kann. Pfade erscheinen ohne
Parameter und ohne Kennungen. Adressen, Namen, Tokens und Inhalte gehören nicht in Logs.

## Schlüssel wechseln

`TOTP_ENCRYPTION_KEY` verschlüsselt die Geheimnisse der Zwei-Faktor-Anmeldung:

1. Backup erstellen.
2. Den bisherigen Schlüssel als `TOTP_ENCRYPTION_KEY_PREVIOUS` und einen neuen als
   `TOTP_ENCRYPTION_KEY` setzen.
3. Server neu starten. Er verschlüsselt alle Geheimnisse neu und meldet die Anzahl. Passt keiner der
   beiden Schlüssel, startet er nicht.
4. `TOTP_ENCRYPTION_KEY_PREVIOUS` entfernen und neu starten. Den alten Schlüssel so lange sicher
   aufbewahren, wie es Backups aus dieser Zeit gibt.

Datenbankpasswort und die Tokens für Mail und Updates werden in der Umgebung ersetzt, danach startet
der Server neu.

## Zugänge für den Betrieb

- Nur benannte Personen erhalten Zugang zum Server, per SSH-Schlüssel und ohne gemeinsames Konto.
- Die Datenbank ist nur auf dem Server selbst erreichbar. Das Spiel läuft unter einem eigenen Benutzer ohne weitere Rechte.
- `.env` und Backups sind nur für den Betriebsbenutzer lesbar (`chmod 600`, Ordner `700`).
- Backups liegen verschlüsselt an einem zweiten Ort. Der Schlüssel dafür liegt nicht daneben.
- Administratoren nutzen die Zwei-Faktor-Anmeldung. Nicht mehr benötigte Rollen werden entzogen.

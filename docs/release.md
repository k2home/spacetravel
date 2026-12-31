# Release und Wartung

## Umgebungen

| Umgebung | Daten | Regeln |
| --- | --- | --- |
| Entwicklung | eigene lokale Datenbank | nie mit Produktionsdaten |
| Automatische Tests | entstehen je Lauf neu (`spacetravel_e2e`, `spacetravel_load`, zufällige Namen) | nie gegen den Server der Produktion |
| Testserver | eigene Installation auf eigenem Rechner, eigene `.env` | anderer `GALAXY_SEED`, eigene Schlüssel und Tokens, eigene Mailzustellung |
| Produktion | Docker-Volume `spacetravel-postgres` | Zugang nur für den Betrieb, siehe [Sicherheit](security.md) |

`NODE_ENV=production` verlangt Startwert, Schlüssel und Mailzustellung und startet ohne sie nicht.

## Vor einem Release

1. Der Pull Request ist geprüft, alle automatischen Prüfungen sind grün.
2. `roadmap.md`, Änderungsprotokoll und Dashboard beschreiben die Änderung.
3. Neue Migrationen ergänzen nur. Entfernen oder Umbenennen geschieht erst im Release danach.
4. Neue Umgebungsvariablen stehen in `.env.example`, `compose.yaml` und README.
5. Bei großen Migrationen: ein Backup der Produktion auf dem Testserver einspielen, dort aktualisieren,
   danach „Daten prüfen“. Der Testserver darf dabei keine Mails verschicken, die Kopie wird danach gelöscht.

## Aktualisieren

Ein Release ist der Stand von `main`. Das Update startet unter Verwaltung, Serverstatus oder mit
`sudo bash scripts/update.sh`. Es sichert die Datenbank, lädt den neuen Stand, baut und prüft den Start.
Migrationen laufen beim Start. Spieler sehen eine kurze Unterbrechung und verbinden sich von selbst neu,
Reisen und andere Abläufe holen die Zeit nach.

Danach prüfen: Anmeldung, Serverstatus ohne neue Fehler, alle Hintergrundaufgaben gelaufen.

## Backups

Der Installer richtet ein Backup alle sechs Stunden ein (`spacetravel-backup.timer`, `scripts/backup.sh`). Es prüft jede Datei, bevor
es sie behält, und löscht diese Backups nach 14 Tagen (`BACKUP_KEEP_DAYS`). Ältere Installationen erhalten es, wenn
`scripts/install.sh` erneut läuft; vorhandene Einstellungen bleiben dabei erhalten. Backups auf demselben Server
schützen nicht vor dessen Ausfall.

| Ziel | Wert | Nachweis |
| --- | --- | --- |
| Höchster Datenverlust (RPO) | 6 Stunden | Backup alle sechs Stunden; `restore.sh` nennt das Alter der Daten |
| Dauer der Wiederherstellung (RTO) | 30 Minuten | `restore.sh` nennt die Dauer; die CI misst sie bei jeder Änderung mit kleiner Datenbank |

Der höchste Datenverlust ist beschlossen (2026-12-31), Dauer und Aufbewahrung gelten vorläufig.

## Zurück zur vorherigen Version

Der Name eines Backups vor dem Update enthält die passende Version: `pre-update-<Zeit>-<Commit>.dump`.

```bash
cd /opt/spacetravel
sudo bash scripts/restore.sh --confirm backups/pre-update-<Zeit>-<Commit>.dump <Commit>
```

Das Skript prüft das Backup, sichert den aktuellen Stand und ersetzt dann Datenbank und Anwendung. Alles,
was Spieler seit dem Backup getan haben, geht dabei verloren. Kontolöschungen seit dem Backup
bleiben wirksam, das Skript wendet sie erneut an ([Sicherheit](security.md)). Vor dem nächsten Update
mit `sudo git checkout main` zurückwechseln. Ohne Commit bleibt die Anwendung, wie sie ist, und nur die Daten
werden ersetzt.

## Regelmäßige Wartung

| Wann | Was |
| --- | --- |
| täglich | Backup verschlüsselt an einen zweiten Ort kopieren |
| wöchentlich | Serverstatus und Meldungen ansehen, Speicherplatz prüfen |
| monatlich | „Daten prüfen“, Betriebssystem und Docker aktualisieren, alte Backups vor Updates löschen |
| vierteljährlich | Backup auf dem Testserver einspielen und anmelden, Dauer notieren, Zugänge und Rollen prüfen |

Die CI spielt bei jedem Pull Request ein Backup in frische Container ein. Das ersetzt nicht die Probe mit
den eigenen Backups.

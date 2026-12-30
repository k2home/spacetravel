# Persistenz und Datenbetrieb (Phase 3)

## Konfiguration und Migrationen

Erforderlich ist DATABASE_URL als PostgreSQL-URL. Die Verbindung wird mit einem begrenzten Pool
geöffnet; Zugangsdaten werden weder geloggt noch in Fehlermeldungen aufgenommen.

```sh
npm ci
npm run db:migrate
npm run db:diagnose
npm run check
```

Migrationen liegen in migrations/ und werden durch Drizzle nachverfolgt. Produktionsmigrationen
sind vor dem Rollout mit einer wiederhergestellten Backup-Kopie zu prüfen.

## Datenmodell und Grenzen

- player_states speichert autoritativen Spielerzustand mit monotoner Version. Schreibvorgänge
  verlangen die erwartete Version (optimistische Nebenläufigkeitskontrolle).
- world_sectors speichert 3D-Koordinaten, Seed, Generatorversion und Zustand. Koordinaten sind
  eindeutig; vorhandene Sektoren werden nicht still überschrieben.
- world_events speichert unveränderliche Ereigniseinträge mit eindeutigem Idempotenzschlüssel.
- entity_ownership erlaubt genau eine aktuelle Eigentumszuordnung pro Entität. Besitzer sind bis
  zur Einführung von Account- und Crew-Domänen polymorphe Referenzen.
- idempotency_records hält Claim, Lease, Fingerprint und Ergebnis prozessübergreifend fest.
- audit_events ist eine Append-only-Historie für administrative und wirtschaftliche Aktionen.

Spieler-, Welt-, Markt-, Inventar-, Crafting- und Besitzänderungen müssen in derselben
Datenbanktransaktion erfolgen, sobald die jeweiligen Domänen eingeführt werden. Externe
Nebenwirkungen benötigen später eine transaktionale Outbox.

## Zeit und Nebenläufigkeit

Alle Zeitpunkte werden als PostgreSQL timestamptz gespeichert. Optimistische Versionen verhindern
verlorene Updates; Primärschlüssel und Unique-Constraints verhindern doppelte Sektoren, Events,
Idempotenzschlüssel und parallelen Besitz. Konflikte werden explizit zurückgewiesen.

## Backup, Restore und Aufbewahrung

Vor Migrationen und Updates ist ein konsistentes PostgreSQL-Backup zu erstellen:

```sh
pg_dump --format=custom --no-owner --file="spacetravel-$(date -u +%Y%m%dT%H%M%SZ).dump" "$DATABASE_URL"
pg_restore --list spacetravel-YYYYMMDDTHHMMSSZ.dump
createdb spacetravel_restore_test
pg_restore --no-owner --dbname="$RESTORE_DATABASE_URL" spacetravel-YYYYMMDDTHHMMSSZ.dump
```

Backups sind verschlüsselt, zugriffsbeschränkt und getrennt vom Produktivsystem aufzubewahren.
Aufbewahrungsfristen müssen Betreiber anhand geltender Pflichten und Wiederherstellungsziele
festlegen. Restore-Tests sind regelmäßig isoliert durchzuführen; pg_dump allein beweist keine
Wiederherstellbarkeit.

### Lösch- und Aufbewahrungskonzept

- **Konten:** Eine bestätigte Löschanforderung startet eine fachlich festgelegte Wartefrist.
  Nach deren Ablauf werden personenbezogene Profil-, Authentifizierungs- und Kontaktdaten
  gelöscht oder irreversibel anonymisiert. Gesetzlich erforderliche Nachweise werden getrennt
  und, soweit zulässig, pseudonymisiert aufbewahrt.
- **Kommunikation:** Inhalte erhalten eine eigene, zweckgebundene Aufbewahrungsfrist und werden
  nach deren Ablauf gelöscht. Für Sicherheits- und Missbrauchsnachweise werden nur erforderliche
  Metadaten getrennt und mit engerem Zugriff aufbewahrt.
- **Backups:** Löschanforderungen müssen als Tombstones nachvollziehbar bleiben und nach einer
  Wiederherstellung erneut angewendet werden, bevor das restaurierte System Nutzerzugriff erhält.
- **Fristen:** Konkrete Zeiträume sind Betreiber-/Produkt- und Datenschutzkonfigurationen. Sie
  müssen vor Aktivierung der Account- und Kommunikationsdomänen freigegeben werden; Phase 3
  setzt bewusst keine unbegründeten Standardfristen im Code fest.

Damit sind Datenminimierung, Löschablauf, getrennte Nachweisaufbewahrung und Backup-Verhalten
definiert. Die spätere Account-/Kommunikationsphase bindet die freigegebenen Fristen technisch ein.

## Diagnose und Integrität

Read-only-Diagnosen:

```sql
SELECT count(*) FROM player_states WHERE version < 1;
SELECT count(*) FROM world_sectors WHERE generator_version < 1 OR seed = '';
SELECT entity_type, entity_id, count(*) FROM entity_ownership
GROUP BY entity_type, entity_id HAVING count(*) > 1;
SELECT idempotency_key, count(*) FROM idempotency_records
GROUP BY idempotency_key HAVING count(*) > 1;
```

Primärschlüssel, Check-Constraints und Unique-Indizes verhindern diese strukturellen Fehler.
Diagnosen müssen vor jeder Reparatur gesichert und ausgewertet werden. Automatische Reparatur
wird nicht angeboten, weil widersprüchliche Spielstände fachlichen Domänenkontext benötigen.

## Prozedurale Welt (Phase 5)

Migration `0002_procedural_galaxy.sql` ergänzt materialisierte Sternensysteme und Erstentdeckungen. Sektoren werden mit Metadaten materialisiert; einzelne Systeme erst bei Entdeckung. `GALAXY_SEED` muss in Produktion dauerhaft und unverändert gesetzt sein. Siehe [Prozedurale Galaxie](procedural-galaxy.md).

## Inventar und Gegenstandskatalog (Phase 6 – Backend-Voraussetzung)

Migration `0004_inventory.sql` ergänzt einen versionierten Gegenstandskatalog und persistente
Inventarbehälter:

- `item_definitions` trennt stabile Gegenstands-IDs von unveränderlichen Definitionversionen.
  Aktive Definitionen sind eindeutig; eine neue Version muss eine höhere Versionsnummer tragen.
  Kategorie, Stapelgrenze, Gewicht und Volumen sind serverseitig definiert.
- `inventory_containers` ordnet einen Behälter genau einem Spieler, Schiff, Crew, einer Station
  oder Basis zu. Gewicht und Volumen werden unabhängig begrenzt; Revisionen steigen bei jeder
  Mutation.
- `inventory_stacks` speichert konkrete Bestände getrennt vom Katalog. Stapel referenzieren
  exakt die verwendete Definitionsversion. Identische Gegenstände mit gleichen Attributen werden
  beim Einlagern bis zur Stapelgrenze zusammengeführt.
- `inventory_access` verwaltet explizite Lese-, Einlagerungs- und Entnahmerechte für Spieler und
  Crews. Eigentümer können Rechte vergeben und entziehen; Kapazitätsänderungen bleiben dem
  Eigentümer vorbehalten.

`InventoryService` führt Erzeugung, Abfrage, Einlagerung, Teilung, Transfer, Verbrauch,
Kapazitätsänderung und Rechteverwaltung serverseitig aus. Transfers sperren beide Behälter in
stabiler ID-Reihenfolge und verschieben Bestände in einer PostgreSQL-Transaktion. Mutationen
verlangen einen Idempotenzschlüssel; Fingerprint, Akteur und Aktion werden innerhalb derselben
Transaktion registriert. Wiederholungen mit identischem Inhalt werden ohne erneute Mutation
bestätigt, Wiederverwendung mit abweichendem Inhalt wird zurückgewiesen. Append-only
`inventory_events` protokolliert Erzeugung, Verbrauch, Teilung und beide Seiten eines Transfers
atomar mit der Bestandsänderung. Übergewicht oder Übervolumen, fehlende Berechtigungen,
ungültige Mengen und konkurrierende/ungültige Bestandsänderungen werden zurückgewiesen. Es gibt
keine Client-gesteuerten Itemwerte oder Preise.

Der Katalog enthält absichtlich noch keine willkürlich erfundenen produktiven Spielgegenstände.
Konkrete Ressourcen und Gegenstände werden als versionierte Definitionen ergänzt, sobald ihre
Spielwerte und Rezepte fachlich festgelegt sind. Stations- und Konten-/Wirtschaftsdomänen folgen
in eigenen Schritten; die Container unterstützen deren spätere Lager bereits.

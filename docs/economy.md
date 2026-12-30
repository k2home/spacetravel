# Währungskonten und Geldbuchungen

## Umfang dieses Arbeitsschritts

Die erste Wirtschaftskomponente stellt ein serverseitiges Währungs- und Kontenfundament bereit.
Währungen werden über einen stabilen Code identifiziert und als galaktisch, regional oder
fraktionsgebunden klassifiziert. Regionale und fraktionsgebundene Währungen benötigen eine
Scope-ID. Die galaktische Hauptwährung ist eindeutig; die Migration erzwingt höchstens eine
Definition dieses Typs.

Konten werden pro Besitzer und Währung eindeutig angelegt. Besitzer können Spieler, Crews,
Fraktionen, NPCs, Systeme oder System-Treasuries sein. Kontostände und Buchungsbeträge werden
ausschließlich als ganzzahlige kleinste Währungseinheiten in PostgreSQL-`bigint` gespeichert.
Die API-Schicht darf diese Werte nicht in JavaScript-`number` umwandeln.

## Buchungen und Konsistenz

Jede Übertragung erzeugt innerhalb einer Datenbanktransaktion zwei unveränderliche
Ledger-Einträge: eine Belastung des Quellkontos und eine gleich hohe Gutschrift des Zielkontos.
Ein verzögerter Datenbank-Constraint-Trigger prüft beim Commit, dass jede Operation je Währung
mindestens zwei Einträge und eine Nettosumme von null besitzt.

Die beteiligten Konten werden in stabiler ID-Reihenfolge gesperrt. So werden parallele Abbuchungen
serialisiert und negative Kontostände verhindert. Idempotenzschlüssel und ein SHA-256-Fingerprint
verhindern doppelte Ausführung und die Wiederverwendung eines Schlüssels für einen anderen
Transfer. Ledger-Einträge sind per Datenbanktrigger gegen Änderung und Löschung geschützt.

## Wechselkurse

Wechselkurse werden als versionierte rationale Zahlen (Zähler/Nenner) mit einem Wirksamkeitsdatum
gespeichert. Dadurch sind Kurse ohne Fließkommafehler reproduzierbar abrufbar. Eine automatische
Umrechnung ist in diesem Schritt ausdrücklich noch nicht enthalten: Rundungsregeln, Gebühren,
Umtauschlimits und die konkrete wirtschaftliche Behandlung werden vor der ersten
Währungsumrechnung festgelegt.

## Bewusste Grenzen

- Es gibt noch keine Startgutschrift, Geldschöpfung oder Treasury-Finanzierung.
- Es gibt noch keine öffentlichen Konto-, Transfer-, Kauf- oder Verkaufsendpunkte.
- Preise, Steuern, Gebühren, Marktbestände, Shops und NPC-Handel sind Folgearbeit.
- Konten werden intern bereitgestellt; Berechtigungen für öffentliche Transfers werden erst mit
  den konkreten Handels- und Eigentumsregeln exponiert.

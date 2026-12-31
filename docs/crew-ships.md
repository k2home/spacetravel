# Schiffe der Crew

Eine Crew besitzt neben den Schiffen ihrer Mitglieder eigene Schiffe. Die Seite „Schiffe der Crew“ (`#/crew/ships`)
zeigt sie allen Mitgliedern. Der Server steckt in `src/server/crews/ships.ts` und `src/server/crews/fleet.ts`.

## Steuerung

Ein freies Schiff übernimmt, wer das Recht `ships_use` hat, und zwar aus jeder Entfernung. Danach verhält es sich
wie ein eigenes Schiff: Reisen, Abbau, Herstellung, Kampf und Fracht funktionieren unverändert. Es hat immer
höchstens eine steuernde Person. Verkaufen oder eingebaute Module entfernen kann sie nicht.

Zurückgeben kann das Schiff die steuernde Person, zurückholen jedes Mitglied mit dem Recht `ships_trade`. Während
Abbau, Herstellung oder einem Piratenangriff geht das nicht.

Endet die Mitgliedschaft, kommt das Schiff sofort zurück. Geht nur das Recht verloren, etwa durch einen neuen Rang
oder das Ende einer Stellvertretung, kommt es binnen Sekunden zurück. Eine laufende Reise geht dabei weiter, Abbau
endet, und fertige Waren oder ein Piratenangriff warten auf die nächste steuernde Person. Fracht bleibt an Bord.

## Geld

Kauf und Reparatur zahlt die Crew-Kasse, ein Verkauf füllt sie. Preise und Verkaufswert sind die der Werft.
Gekaufte Schiffe erscheinen beim gewählten Schiff des Mitglieds, das an einer Handelsstation liegen muss.
Verkauft wird nur ein freies Schiff mit leerem Frachtraum an einer Handelsstation. Kauf und Verkauf brauchen das
Recht `ships_trade`, Reparaturen das Recht `ships_use`. Alles steht im Aktionsprotokoll.

Bei der Auflösung der Crew werden alle Schiffe samt Fracht verkauft, und der Erlös wird verteilt.

## Datenmodell

`crew_ships` nennt Crew und steuernde Person. Ohne Steuerung liegt der Zustand des Schiffs dort, sonst im
Spielerzustand der steuernden Person. Ein Fremdschlüssel verhindert, dass jemand die Crew mit einem Schiff verlässt.

## HTTP-Schnittstelle

`GET /api/crew/ships` liefert den Bestand. Aktionen laufen über `POST /api/crew/ships/<aktion>`: `buy`, `sell`,
`repair`, `take` und `release`. Bezahlte Aktionen tragen einen `idempotencyKey`.

## Vorläufige Annahmen

- Höchstens 20 Schiffe je Crew (`crewShipConfig`).
- Fracht an Bord gehört der Crew, auch wenn ein Mitglied sie abgebaut oder eingeladen hat. Gehandelt wird sie nur
  für die Crew, siehe [Gemeinsamer Handel](crew-trade.md).
- Eine Bergung nach verlorenem Kampf zahlt die steuernde Person.

## Noch nicht enthalten

- Ausbau von Modulen aus Crew-Schiffen.

[Flotten und Einsätze](crew-operations.md) nutzen freie Schiffe gemeinsam. [Handelsrouten](crew-routes.md) laufen ohne steuerndes Mitglied. Betriebskosten, Verlust und gemeinsame Wiederherstellung beschreibt [Betrieb und Verlust von Schiffen](ship-care.md).

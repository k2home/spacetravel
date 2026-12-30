# Forschung, Personal und Projekte für Crews

Crews forschen gemeinsam, beschäftigen NPC-Personal und bauen in Projekten dauerhafte Einrichtungen. Alle Kosten zahlt die Crew-Kasse. Werte und Regeln stehen in `src/server/crews/technology.ts` und sind vorläufig (Roadmap, Abschnitt 23).

## Forschung

- Das Forschungsnetzwerk hat sechs Technologien in den Zweigen Produktion, Rohstoffe und Organisation. Manche setzen Stufen anderer Technologien voraus.
- Stufe n kostet das n-Fache der ersten Stufe an Geld, Material und Zeit. Eine letzte Stufe gibt es nicht, jede Stufe bringt 5 % der Grundwirkung.
- Forschung braucht ein Labor. Das Modul gibt es nur in Basen einer Crew, gebaut wird es mit dem Recht für den Bau von Basen. Jedes Labor bearbeitet eine Forschung und kann solange nicht abgerissen werden.
- Das Material kommt aus dem zentralen Crew-Lager, das Geld aus der Kasse.
- Wer das Recht „Forschung starten“ hat, darf höchstens das Tagesbudget seines Rangs oder seiner Rollen ausgeben. Die Leitung hat keine Grenze. Stellvertretungen auf Zeit erhalten dieses Recht nicht.
- Ergebnisse gehören der Crew. Sie wirken auch für persönliche Vorhaben der Mitglieder, etwa beim Herstellen, Abbauen und Bauen, und enden mit dem Austritt.
- Die Dauer wird beim Start festgelegt. Personal und Stufen, die später dazukommen, ändern laufende Aufträge nicht.

| Technologie | Wirkung | Voraussetzung |
| --- | --- | --- |
| Werkstoffkunde | Herstellen geht überall schneller | keine |
| Geologie | Förderanlagen liefern mehr | keine |
| Automatisierung | Fabriken arbeiten schneller | Werkstoffkunde 2 |
| Bautechnik | Basen und Module sind schneller fertig | Werkstoffkunde 1, Geologie 1 |
| Abbautechnik | Schiffe bauen mehr ab | Geologie 2 |
| Verwaltungslehre | Gehälter sinken | Automatisierung 1 |

## Personal

- Techniker beschleunigen Fabriken einer Basis oder ein Projekt, Forscher die Labore einer Basis, Bordmechaniker machen Reparaturen eines Crew-Schiffs aus der Kasse billiger.
- Einstellen, entlassen und einteilen sind drei getrennte Rechte. Angestellte bleiben bei der Crew, wenn Mitglieder gehen.
- Je Ort zählen höchstens drei Angestellte eines Berufs, je Crew sind zunächst zehn möglich.
- Gehälter werden stündlich abgebucht, auch wenn niemand online ist. Reicht das Geld nicht, ruht das ganze Personal. Schulden entstehen nicht, und mit der nächsten bezahlten Stunde geht die Arbeit weiter.

## Projekte

- Ein Projekt baut eine Einrichtung oder ihre nächste Stufe: Raumdock (5 Schiffe mehr), Akademie (5 Angestellte mehr), Zentraldepot (40 Lagereinheiten mehr) oder Forschungsinstitut (10 % schnellere Forschung).
- Der Start kostet Geld aus der Kasse. Danach liefern Mitglieder das Material aus eigenen Laderäumen und erhalten dafür den üblichen Preis aus der Kasse. Wer Waren auslagern darf, kann auch aus dem Crew-Lager liefern.
- Mit dem Recht für Projektaufgaben lässt sich jede Lieferung einem Mitglied zuteilen. Ohne Zuteilung dürfen alle liefern.
- Mit der letzten Lieferung beginnt der Bau. Verlässt die verantwortliche Person die Crew, läuft das Projekt weiter und gehört der ganzen Crew. Ihre Lieferungen stehen wieder allen offen.
- Ein Abbruch erstattet den noch nicht verbauten Anteil: das Geld voll, Material zum Schrottwert. Dasselbe gilt für Forschung und Projekte bei der Auflösung der Crew.

## Finanzen

- Alle Mitglieder sehen Kontostand, laufende Kosten je Stunde, die verbleibende Zeit und eine Übersicht des gemeinsamen Vermögens.
- Mit dem Recht für das Kassenbuch kommen die Aufteilung der Kosten und ein automatischer Wirtschaftsbericht über sieben Tage hinzu, verglichen mit den sieben Tagen davor.
- Alle werden benachrichtigt, wenn die Kasse keinen Tag mehr reicht, das Personal ruht oder eine einzelne Ausgabe mindestens 1.000 Credits und die Hälfte der Kasse beträgt.

## Technik

- `CrewDevelopmentService` (`src/server/crews/development.ts`) führt alle Aktionen mit gesperrter Crew-Zeile aus. `settle()` läuft alle 15 Sekunden und richtet sich nach gespeicherten Zeiten.
- `technologyLevels`, `staffAt` und `facilityLevel` liefern die Wirkungen für Basen, Herstellung, Abbau und Schiffe. `cancelDevelopment` in `windup.ts` berechnet Erstattungen.
- Tabellen: `crew_research`, `crew_projects`, `crew_project_tasks`, `crew_staff`, dazu Spalten in `crews` und `crew_positions` (Migration 0031).
- Bestellungen tragen eine vom Client gewählte Id und werden bei Wiederholung nur einmal gebucht.
- Schnittstelle: `GET /api/crew/development` und `POST /api/crew/development/{research,hire,dismiss,assign,project,cancel-project,task,deliver}`.

## Offen

Persönliche Forschung ohne Crew, Technologien durch Kauf, Missionen, Erkundung oder Ruf, handelbare Baupläne, gemeinsame Expeditionen, Handel und Verteidigung der Crew.

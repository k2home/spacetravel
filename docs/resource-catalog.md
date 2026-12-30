# Ressourcen-Katalog

Der Ressourcen-Katalog ergänzt den versionierten Gegenstandskatalog. Eine Ressource verweist
auf eine konkrete Version einer Gegenstandsdefinition mit Kategorie `resource`. Dadurch
bleiben Inventarstapel und historische Ressourcendefinitionen reproduzierbar.

Jede Ressource besitzt eine stabile ID, eine monotone Katalogversion, eine frei konfigurierbare
Familie, regionale Tags, geeignete Himmelskörpertypen und ein JSON-Extraktionsprofil. Der
Katalog erzwingt keine erfundenen Rohstoffvorkommen oder Häufigkeiten. Solche Verteilungen
werden erst in einer separaten, seed- und generatorversionsgebundenen Weltgenerierung festgelegt.

Eine neue Version deaktiviert die bisher aktive Version, löscht sie aber nicht. Inventarbestände
referenzieren weiterhin die konkrete Gegenstandsdefinition. Die Filterung nach Familie,
Regionstag und Himmelskörpertyp liefert nur aktive Ressourcen.

Das Extraktionsprofil ist in diesem Fundament ein validiertes JSON-Objekt. Konkrete
Abbaumodule, Laufzeiten, Erschöpfung und Regeneration werden in den Folgepaketen des
Ressourcenabbaus implementiert.

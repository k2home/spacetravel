import { ShipSchematic, type ShipDesignId } from "../components/ShipSchematic.js";
import { ShipUpgradeDeckPreview } from "../components/ShipUpgradeDeckPreview.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

const shipTypes: Array<{ variant: ShipDesignId; name: string; description: string }> = [
  {
    variant: "scout",
    name: "Aufklärer",
    description: "Kompakte Silhouette für Erkundungs- und Aufklärungsaufgaben.",
  },
  {
    variant: "courier",
    name: "Kurier",
    description: "Ausgewogene Silhouette für Transport und Versorgung.",
  },
  {
    variant: "frigate",
    name: "Fregatte",
    description: "Verstärkte Silhouette für Begleitschutz und längere Einsätze.",
  },
];

export function ShipsPage() {
  const t = useTranslation();

  return (
    <section className="ships-page">
      <header className="ships-heading">
        <div>
          <div className="eyebrow">{t("FLOTTENKOMMANDO")}</div>
          <h1>{t("Schiffe und Flotten")}</h1>
          <p>{t("Schiffsstatus, Ausrüstung und Flottenverwaltung.")}</p>
        </div>
      </header>
      <div className="ships-schematic-intro">
        <div>
          <div className="eyebrow">{t("2D-SCHIFFSDARSTELLUNG")}</div>
          <h2>{t("Top-Down-Schemata")}</h2>
          <p>
            {t(
              "Die folgenden Vektorgrafiken sind Designreferenzen für die spätere Schiffsverwaltung. Sie stellen keine vorhandenen Spielerschiffe dar.",
            )}
          </p>
        </div>
      </div>
      <div className="ships-schematic-grid">
        {shipTypes.map((ship) => (
          <article className="ships-schematic-card" key={ship.variant}>
            <div className="eyebrow">{t("SCHEMATISCHE REFERENZ")}</div>
            <h2>{t(ship.name)}</h2>
            <p>{t(ship.description)}</p>
            <ShipSchematic
              variant={ship.variant}
              label={t("Schematische Draufsicht: ") + t(ship.name)}
              designLabel={t(ship.name)}
            />
          </article>
        ))}
      </div>
      <section className="ships-upgrade-preview">
        <div className="eyebrow">{t("2.5D-SCHIFFSAUSBAU")}</div>
        <h2>{t("Perspektivisches Moduldeck")}</h2>
        <p>
          {t(
            "Diese 2.5D-Grafik ist eine Layoutreferenz für spätere Upgrade-Menüs. Sie zeigt keine installierten Module oder verfügbaren Ausbaustufen.",
          )}
        </p>
        <ShipUpgradeDeckPreview
          label={t("Perspektivische 2.5D-Ansicht eines schematischen Schiffsdecks")}
          slotLabels={{
            drive: t("Antrieb"),
            reactor: t("Reaktor"),
            cargo: t("Fracht"),
            utility: t("Utility"),
          }}
        />
      </section>
      <p className="ships-data-note">
        {t(
          "Schiffsdaten, Besitz, Ressourcen, Schäden und Flottenaktionen werden erst angezeigt, wenn die autoritativen Schiffs- und Persistenzdienste angebunden sind.",
        )}
      </p>
    </section>
  );
}

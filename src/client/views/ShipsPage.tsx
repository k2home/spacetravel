import { useEffect, useState, type FormEvent } from "react";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { ShipSchematic, type ShipDesignId } from "../components/ShipSchematic.js";
import { ShipUpgradeDeckPreview } from "../components/ShipUpgradeDeckPreview.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

type PersonalShip = {
  id: string;
  name: string;
  class: "scout";
  hull: number;
  maxHull: number;
  shield: number;
  maxShield: number;
  fuel: number;
  maxFuel: number;
  cargoUsed: number;
  cargoCapacity: number;
  status: "operational";
};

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
  const { csrfToken } = useAuth();
  const { data, loading, error, reload } = useApiResource<{ ship: PersonalShip }>(
    "/api/ships/personal",
  );
  const ship = data?.ship ?? null;
  const [name, setName] = useState("");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (ship) setName(ship.name);
  }, [ship?.id, ship?.name]);

  async function renameShip(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!csrfToken || saving) return;
    setSaving(true);
    setFeedback(null);
    setSaveError(null);
    try {
      await apiRequest<{ ship: PersonalShip }>("/api/ships/personal/name", {
        method: "PATCH",
        csrfToken,
        body: { name },
      });
      setFeedback(t("Schiffsname wurde gespeichert."));
      await reload();
    } catch (cause) {
      setSaveError(
        cause instanceof Error
          ? cause.message
          : t("Schiffsname konnte nicht gespeichert werden."),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="ships-page">
      <header className="ships-heading">
        <div>
          <div className="eyebrow">{t("FLOTTENKOMMANDO")}</div>
          <h1>{t("Schiffe und Flotten")}</h1>
          <p>{t("Schiffsstatus, Ausrüstung und Flottenverwaltung.")}</p>
        </div>
      </header>

      <section
        className="personal-ship-panel"
        aria-labelledby="personal-ship-title"
      >
        <div className="eyebrow">{t("PERSÖNLICHER SCHIFFSBESTAND")}</div>
        <h2 id="personal-ship-title">{t("Dein Schiff")}</h2>
        {loading && !ship ? (
          <p role="status">{t("Schiffsdaten werden geladen …")}</p>
        ) : null}
        {error ? (
          <p className="personal-ship-error" role="alert">
            {error.message}
          </p>
        ) : null}
        {ship ? (
          <>
            <div className="personal-ship-summary">
              <div>
                <span>{t("Schiffsklasse")}</span>
                <strong>{t("Aufklärer")}</strong>
              </div>
              <div>
                <span>{t("Status")}</span>
                <strong>{t("Einsatzbereit")}</strong>
              </div>
              <div>
                <span>{t("Frachtraum")}</span>
                <strong>
                  {ship.cargoUsed} / {ship.cargoCapacity}
                </strong>
              </div>
            </div>
            <div className="personal-ship-vitals">
              {([
                ["Hülle", ship.hull, ship.maxHull],
                ["Schilde", ship.shield, ship.maxShield],
                ["Treibstoff", ship.fuel, ship.maxFuel],
              ] as const).map(([label, current, maximum]) => (
                <div className="personal-ship-vital" key={label}>
                  <div>
                    <span>{t(label)}</span>
                    <strong>
                      {current} / {maximum}
                    </strong>
                  </div>
                  <progress value={current} max={maximum}>
                    {current} / {maximum}
                  </progress>
                </div>
              ))}
            </div>
            <form
              className="personal-ship-rename"
              onSubmit={(event) => void renameShip(event)}
            >
              <label htmlFor="personal-ship-name">{t("Schiffsname")}</label>
              <div>
                <input
                  id="personal-ship-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  minLength={2}
                  maxLength={32}
                  required
                />
                <button
                  type="submit"
                  disabled={!csrfToken || saving || name.trim() === ship.name}
                >
                  {saving ? t("Wird gespeichert …") : t("Namen speichern")}
                </button>
              </div>
              {!csrfToken ? (
                <small>
                  {t("Bitte erneut anmelden, um Änderungen sicher zu speichern.")}
                </small>
              ) : null}
              {feedback ? (
                <p className="personal-ship-success" role="status">
                  {feedback}
                </p>
              ) : null}
              {saveError ? (
                <p className="personal-ship-error" role="alert">
                  {saveError}
                </p>
              ) : null}
            </form>
            <small className="personal-ship-id">{ship.id}</small>
          </>
        ) : null}
      </section>

      <div className="ships-schematic-intro">
        <div>
          <div className="eyebrow">{t("2D-SCHIFFSDARSTELLUNG")}</div>
          <h2>{t("Top-Down-Schemata")}</h2>
          <p>
            {t(
              "Die folgenden Vektorgrafiken sind Designreferenzen für weitere Schiffsklassen. Das persönliche Startschiff oben wird bereits serverseitig verwaltet.",
            )}
          </p>
        </div>
      </div>
      <div className="ships-schematic-grid">
        {shipTypes.map((design) => (
          <article className="ships-schematic-card" key={design.variant}>
            <div className="eyebrow">{t("SCHEMATISCHE REFERENZ")}</div>
            <h2>{t(design.name)}</h2>
            <p>{t(design.description)}</p>
            <ShipSchematic
              variant={design.variant}
              label={t("Schematische Draufsicht: ") + t(design.name)}
              designLabel={t(design.name)}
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
          label={t(
            "Perspektivische 2.5D-Ansicht eines schematischen Schiffsdecks",
          )}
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
          "Das Startschiff und sein Name sind persistent und serverautoritativ. Reparaturen, Ausrüstung, weitere Schiffe und Flottenaktionen werden in den folgenden Arbeitspaketen ergänzt.",
        )}
      </p>
    </section>
  );
}

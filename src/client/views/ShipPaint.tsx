import { useState } from "react";
import {
  defaultPaint,
  factionPatterns,
  paintColours,
  paintPatterns,
  type Paint,
} from "../../shared/paint.js";
import { ShipSchematic, type ShipDesignId } from "../components/ShipSchematic.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

/** Colour and pattern of an own ship. It costs nothing and changes no values. */
export function ShipPaint({
  ship,
  disabled,
  friends,
  onSave,
}: {
  ship: {
    readonly name: string;
    readonly class: ShipDesignId;
    readonly modules: Readonly<Record<string, string | null>>;
    readonly paint?: Paint;
  };
  disabled: boolean;
  /** Factions that regard the player as a friend. Others keep their paints to themselves. */
  friends: readonly string[];
  onSave: (paint: Paint) => void;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const word = language === "en" ? 1 : 0;
  const saved = ship.paint ?? defaultPaint;
  const [paint, setPaint] = useState<Paint>(saved);
  const locked = (factionId: string | undefined) =>
    factionId !== undefined && !friends.includes(factionId);
  const changed = paint.colour !== saved.colour || paint.pattern !== saved.pattern;
  return (
    <details className="ship-paint">
      <summary>{t("Lackierung")}</summary>
      <ShipSchematic
        variant={ship.class}
        label={t("Vorschau der Lackierung")}
        designLabel={ship.name}
        modules={Object.values(ship.modules)}
        paint={paint}
      />
      <fieldset>
        <legend>{t("Farbe")}</legend>
        <div className="paint-colours">
          {Object.entries(paintColours).map(([colour, { name, hex, factionId }]) => (
            <label
              key={colour}
              title={name[word] + (locked(factionId) ? ` (${t("ab Befreundet")})` : "")}
            >
              <input
                type="radio"
                name="paint-colour"
                aria-label={name[word]}
                checked={paint.colour === colour}
                disabled={locked(factionId) && saved.colour !== colour}
                onChange={() => setPaint({ ...paint, colour })}
              />
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <circle cx="12" cy="12" r="11" fill={hex} />
              </svg>
            </label>
          ))}
        </div>
      </fieldset>
      <label>
        {t("Muster")}
        <select
          value={paint.pattern}
          onChange={(event) => setPaint({ ...paint, pattern: event.target.value })}
        >
          {Object.entries(paintPatterns).map(([pattern, name]) => (
            <option
              key={pattern}
              value={pattern}
              disabled={locked(factionPatterns[pattern]) && saved.pattern !== pattern}
            >
              {name[word]}
              {locked(factionPatterns[pattern]) ? ` (${t("ab Befreundet")})` : ""}
            </option>
          ))}
        </select>
      </label>
      <button type="button" disabled={disabled || !changed} onClick={() => onSave(paint)}>
        {t("Lackierung übernehmen")}
      </button>
    </details>
  );
}

import { Fragment } from "react";
import { audioEngine } from "../audio/engine.js";
import { volumeNames } from "../preferences/model.js";
import { AlertSettings } from "./AlertSettings.js";
import { InstallSettings } from "./InstallSettings.js";
import { useTranslation, usePreferences } from "../preferences/PreferencesProvider.js";
export function SettingsPage() {
  const t = useTranslation();
  const preferences = usePreferences();
  const {
    language,
    setLanguage,
    fontScale,
    setFontScale,
    soundEnabled,
    setSoundEnabled,
    setVolume,
    motion,
    setMotion,
  } = preferences;
  return (
    <section className="section-placeholder settings-panel">
      <div className="eyebrow">{t("settings.eyebrow")}</div>
      <h1>{t("settings.title")}</h1>
      <p>{t("settings.description")}</p>
      <div className="settings-group">
        <label htmlFor="settings-language">{t("settings.language")}</label>
        <select
          id="settings-language"
          value={language}
          onChange={(event) => setLanguage(event.target.value as "de" | "en")}
        >
          <option value="de">{t("settings.german")}</option>
          <option value="en">{t("settings.english")}</option>
        </select>
      </div>
      <div className="settings-group">
        <label htmlFor="settings-font">
          {t("settings.font")}: {Math.round(fontScale * 100)}%
        </label>
        <input
          id="settings-font"
          type="range"
          min={0.85}
          max={1.3}
          step={0.05}
          value={fontScale}
          onChange={(event) => setFontScale(Number(event.target.value))}
        />
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={motion}
            onChange={(event) => setMotion(event.target.checked)}
          />
          {t("Bewegte Planeten")}
        </label>
      </div>
      <div className="settings-group">
        <h2>{t("settings.sound")}</h2>
        <label className="settings-toggle">
          <input
            type="checkbox"
            checked={soundEnabled}
            onChange={(event) => setSoundEnabled(event.target.checked)}
          />
          {t("settings.soundEnabled")}
        </label>
        {volumeNames.map((name) => (
          <Fragment key={name}>
            <label htmlFor={"settings-" + name}>
              {t(`settings.${name}`)}: {preferences[name]}%
            </label>
            <input
              id={"settings-" + name}
              type="range"
              min={0}
              max={100}
              step={5}
              value={preferences[name]}
              disabled={!soundEnabled}
              onChange={(event) => setVolume(name, Number(event.target.value))}
            />
          </Fragment>
        ))}
        <button
          type="button"
          className="secondary-button"
          disabled={!soundEnabled || preferences.effectsVolume === 0}
          onClick={() => audioEngine.play("notification")}
        >
          {t("settings.test")}
        </button>
      </div>
      <AlertSettings />
      <InstallSettings />
      <p className="settings-note">{t("settings.note")}</p>
    </section>
  );
}

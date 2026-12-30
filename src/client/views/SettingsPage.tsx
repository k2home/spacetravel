import { useTranslation, usePreferences } from "../preferences/PreferencesProvider.js";
export function SettingsPage() {
  const t = useTranslation();
  const {
    language,
    setLanguage,
    fontScale,
    setFontScale,
    soundEnabled,
    setSoundEnabled,
    soundVolume,
    setSoundVolume,
    playTestSound,
  } = usePreferences();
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
        <label htmlFor="settings-volume">
          {t("settings.volume")}: {soundVolume}%
        </label>
        <input
          id="settings-volume"
          type="range"
          min={0}
          max={100}
          step={5}
          value={soundVolume}
          disabled={!soundEnabled}
          onChange={(event) => setSoundVolume(Number(event.target.value))}
        />
        <button
          type="button"
          className="secondary-button"
          disabled={!soundEnabled || soundVolume === 0}
          onClick={playTestSound}
        >
          {t("settings.test")}
        </button>
      </div>
      <p className="settings-note">{t("settings.note")}</p>
    </section>
  );
}

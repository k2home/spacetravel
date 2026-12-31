import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import type { ApiResponses } from "../../../shared/contracts.js";
import { useApiResource } from "../../api/useApiResource.js";
import { usePreferences, useTranslation } from "../../preferences/PreferencesProvider.js";
import {
  changesOf,
  fullName,
  isDraft,
  parseDraft,
  shown,
  tilesOf,
  type Drafts,
  type Setting,
  type SettingCategory,
  type SettingGroup,
} from "./settingsModel.js";
import { LoadState, Notice, useAdminAction } from "./tools.js";

const mostResults = 60;

/** Drafts of all categories are saved together, so related values change in one step. */
export function AdminSettings() {
  const t = useTranslation();
  const { language } = usePreferences();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState("");
  const [drafts, setDrafts] = useState<Drafts>({});
  const [reason, setReason] = useState("");
  const { data, loading, error, reload } =
    useApiResource<ApiResponses["/api/admin/settings"]>("/api/admin/settings");
  const { busy, notice, send } = useAdminAction(reload);
  if (!data) return <LoadState loading={loading} error={error} />;

  const { categories } = data;
  const all = categories.flatMap(({ groups }) => groups.flatMap(({ settings }) => settings));
  const open = all.filter((setting) => isDraft(setting, drafts)).length;
  const changes = changesOf(all, drafts);
  const current = categories.find((category) => category.id === params.get("category"));
  const words = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const edit = (next: Drafts) => setDrafts((before) => ({ ...before, ...next }));
  const show = (category: string | null) =>
    setParams({ tab: "settings", ...(category ? { category } : {}) });

  async function save() {
    if (!changes) return;
    if (await send("/api/admin/settings", { values: changes, reason: reason.trim() })) {
      setDrafts({});
      setReason("");
    }
  }

  return (
    <>
      <article className="market-station">
        <h2>{t("Spielwerte")}</h2>
        <p>
          {t(
            "Änderungen gelten nach dem Speichern sofort und ohne Neustart. Angepasste Werte bleiben bei Updates erhalten.",
          )}
        </p>
        <div className="admin-form">
          <label>
            {t("Spielwert suchen")}
            <input
              type="search"
              value={search}
              maxLength={100}
              onChange={(event) => setSearch(event.target.value)}
            />
          </label>
        </div>
        {error ? <LoadState loading={false} error={error} /> : null}
      </article>
      {words.length > 0 ? (
        <SearchResults categories={categories} words={words} drafts={drafts} edit={edit} />
      ) : current ? (
        <>
          <button
            type="button"
            className="setting-back secondary-button"
            onClick={() => show(null)}
          >
            ← {t("Alle Kategorien")}
          </button>
          <h2>
            <span aria-hidden="true">{current.icon}</span> {current.title[language]}
          </h2>
          {current.groups.map((group) => (
            <Group key={group.id} group={group} drafts={drafts} edit={edit} />
          ))}
        </>
      ) : (
        <ul className="setting-categories">
          {categories.map((category) => (
            <li key={category.id}>
              <CategoryTile category={category} drafts={drafts} onOpen={() => show(category.id)} />
            </li>
          ))}
        </ul>
      )}
      <Notice value={notice} />
      {open > 0 ? (
        <form
          className="setting-save admin-form"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <strong role="status">
            {t("Ungespeicherte Änderungen")}: {open}
          </strong>
          <label>
            {t("Begründung")}
            <input
              value={reason}
              required
              minLength={3}
              maxLength={300}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          <button
            type="submit"
            className="primary-button"
            disabled={busy || !changes || reason.trim().length < 3}
          >
            {t("Speichern")}
          </button>
          <button
            type="button"
            className="secondary-button"
            disabled={busy}
            onClick={() => setDrafts({})}
          >
            {t("Verwerfen")}
          </button>
        </form>
      ) : null}
    </>
  );
}

function CategoryTile({
  category,
  drafts,
  onOpen,
}: {
  category: SettingCategory;
  drafts: Drafts;
  onOpen: () => void;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const settings = category.groups.flatMap((group) => group.settings);
  const changed = settings.filter(({ value, standard }) => value !== standard).length;
  const open = settings.filter((setting) => isDraft(setting, drafts)).length;
  return (
    <button type="button" className="setting-category" onClick={onOpen}>
      <span className="setting-icon" aria-hidden="true">
        {category.icon}
      </span>
      <strong>{category.title[language]}</strong>
      <span>{category.description[language]}</span>
      <small>
        {settings.length} {t("Werte")}
        {changed ? ` · ${changed} ${t("geändert")}` : ""}
        {open ? ` · ${t("Ungespeicherte Änderungen")}: ${open}` : ""}
      </small>
    </button>
  );
}

interface Editing {
  readonly drafts: Drafts;
  readonly edit: (next: Drafts) => void;
}

function Group({ group, drafts, edit }: Editing & { group: SettingGroup }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const changed = group.settings.filter(
    (setting) => (drafts[setting.key] ?? shown(setting, setting.value)) !== defaultText(setting),
  );
  return (
    <article className="market-station" id={group.id}>
      <h3>{group.title[language]}</h3>
      {group.note ? <p>{group.note[language]}</p> : null}
      <div className={group.things ? "setting-things" : ""}>
        {tilesOf(group, language).map((tile) => (
          <section key={tile.title ?? ""} className={tile.title ? "setting-thing" : ""}>
            {tile.title ? <h4>{tile.title}</h4> : null}
            <div className="setting-fields">
              {tile.settings.map(({ setting, caption }) => (
                <Field
                  key={setting.key}
                  setting={setting}
                  caption={caption}
                  drafts={drafts}
                  edit={edit}
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      {changed.length > 0 ? (
        <button
          type="button"
          onClick={() =>
            edit(Object.fromEntries(changed.map((entry) => [entry.key, defaultText(entry)])))
          }
        >
          {t("Bereich auf Standard setzen")}
        </button>
      ) : null}
    </article>
  );
}

const defaultText = (setting: Setting) => shown(setting, setting.standard);

function Field({
  setting,
  caption,
  drafts,
  edit,
}: Editing & { setting: Setting; caption: string }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const text = drafts[setting.key] ?? shown(setting, setting.value);
  const suffix = setting.suffix[language];
  const local = (value: string) =>
    Number(value).toLocaleString(language, { maximumFractionDigits: 4 }) +
    (suffix ? " " + suffix : "");
  const standard = defaultText(setting);
  const wrong = isDraft(setting, drafts) && text !== standard && parseDraft(setting, text) === null;
  const hint = `setting-${setting.key}`;
  return (
    <div className="setting-field" data-changed={text !== standard}>
      <label>
        <span>{caption}</span>
        <span className="setting-input">
          <input
            type="number"
            inputMode="decimal"
            step="any"
            value={text}
            aria-invalid={wrong}
            aria-describedby={wrong ? hint : undefined}
            onChange={(event) => edit({ [setting.key]: event.target.value })}
          />
          {suffix ? <span>{suffix}</span> : null}
        </span>
      </label>
      {wrong ? (
        <small className="form-error" id={hint} role="alert">
          {t("Erlaubt")}: {local(String(setting.min / setting.scale))} {t("bis")}{" "}
          {local(String(setting.max / setting.scale))}
          {setting.whole ? `, ${t("nur ganze Schritte")}` : ""}
        </small>
      ) : null}
      {text !== standard ? (
        <small>
          {t("Standard")}: {local(standard)}{" "}
          <button
            type="button"
            aria-label={`${t("Auf Standard setzen")}: ${caption}`}
            title={t("Auf Standard setzen")}
            onClick={() => edit({ [setting.key]: standard })}
          >
            ↺
          </button>
        </small>
      ) : null}
    </div>
  );
}

function SearchResults({
  categories,
  words,
  drafts,
  edit,
}: Editing & { categories: readonly SettingCategory[]; words: readonly string[] }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const found = categories.flatMap((category) =>
    category.groups.flatMap((group) =>
      group.settings
        .map((setting) => ({ setting, name: fullName(group, setting, language) }))
        .filter(({ name }) => {
          const text = `${category.title[language]} ${name}`.toLowerCase();
          return words.every((word) => text.includes(word));
        }),
    ),
  );
  return (
    <article className="market-station">
      {found.length === 0 ? <p role="status">{t("Kein Spielwert passt zur Suche.")}</p> : null}
      <div className="setting-fields">
        {found.slice(0, mostResults).map(({ setting, name }) => (
          <Field key={setting.key} setting={setting} caption={name} drafts={drafts} edit={edit} />
        ))}
      </div>
      {found.length > mostResults ? <p>{t("Mehr Treffer: Bitte suche genauer.")}</p> : null}
    </article>
  );
}

import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { useTranslation } from "../preferences/PreferencesProvider.js";

type Bookmarks = ApiResponses["/api/world/bookmarks"];

export function useBookmarks() {
  const { account } = useAuth();
  return useApiResource<Bookmarks>(account ? "/api/world/bookmarks" : null);
}

/** Remembers a system with a note, on the page of the system. */
export function BookmarkEditor({
  sector,
  systemId,
}: {
  sector: { x: string; y: string; z: string };
  systemId: string;
}) {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, reload } = useBookmarks();
  const own = data?.bookmarks.find((entry) => entry.systemId === systemId && !entry.owner);
  const others = (data?.bookmarks ?? []).filter(
    (entry) => entry.systemId === systemId && entry.owner,
  );
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [shared, setShared] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setNote(own?.note ?? "");
    setShared(own?.shared ?? false);
  }, [own?.note, own?.shared]);
  if (!data) return null;

  async function send(path: string, body: Record<string, unknown>) {
    if (!csrfToken || busy) return;
    setBusy(true);
    setError("");
    try {
      await apiRequest(path, { method: "POST", csrfToken, body });
      setOpen(false);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setBusy(false);
    }
  }

  return (
    <section className="system-info-card bookmark" aria-busy={busy}>
      {own && !open ? (
        <p>
          <strong>★ {t("Auf deiner Merkliste")}</strong>
          {own.note ? `: ${own.note}` : ""}
        </p>
      ) : null}
      {others.map((entry) => (
        <p key={entry.owner}>
          <strong>
            {t("Gemerkt von")} {entry.owner}
          </strong>
          {entry.note ? `: ${entry.note}` : ""}
        </p>
      ))}
      {error ? (
        <p className="form-error" role="alert">
          {error}
        </p>
      ) : null}
      {open ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void send("/api/world/bookmarks", {
              x: Number(sector.x),
              y: Number(sector.y),
              z: Number(sector.z),
              systemId,
              note,
              shared,
            });
          }}
        >
          <label>
            {t("Notiz")}
            <textarea
              value={note}
              maxLength={500}
              rows={3}
              onChange={(event) => setNote(event.target.value)}
            />
          </label>
          {data.hasCrew ? (
            <label className="bookmark-shared">
              <input
                type="checkbox"
                checked={shared}
                onChange={(event) => setShared(event.target.checked)}
              />
              {t("Für meine Crew sichtbar")}
            </label>
          ) : null}
          <button className="primary-button" disabled={busy || !csrfToken}>
            {t("Speichern")}
          </button>{" "}
          <button type="button" className="secondary-button" onClick={() => setOpen(false)}>
            {t("Abbrechen")}
          </button>
        </form>
      ) : (
        <>
          <button type="button" className="secondary-button" onClick={() => setOpen(true)}>
            {own ? t("Notiz bearbeiten") : "☆ " + t("System merken")}
          </button>{" "}
          {own ? (
            <button
              type="button"
              className="secondary-button"
              disabled={busy || !csrfToken}
              onClick={() => void send("/api/world/bookmarks/remove", { systemId })}
            >
              {t("Von der Merkliste nehmen")}
            </button>
          ) : null}
        </>
      )}
    </section>
  );
}

/** All remembered systems, the own ones first. */
export function BookmarkList() {
  const t = useTranslation();
  const { data } = useBookmarks();
  if (!data) return null;
  return (
    <article className="market-station bookmark-list">
      <h2>{t("Merkliste")}</h2>
      {data.bookmarks.length === 0 ? (
        <p>{t("Merke dir Systeme auf ihrer Seite, um sie hier wiederzufinden.")}</p>
      ) : (
        <ul>
          {data.bookmarks.map((entry) => {
            const target = new URLSearchParams({
              x: String(entry.sector.x),
              y: String(entry.sector.y),
              z: String(entry.sector.z),
              systemId: entry.systemId,
            }).toString();
            return (
              <li key={entry.systemId + (entry.owner ?? "")}>
                <div>
                  <strong>
                    <Link to={"/system?" + target}>{entry.systemName}</Link>
                  </strong>
                  {entry.note ? <span>{entry.note}</span> : null}
                  {entry.owner ? (
                    <span>
                      {t("Gemerkt von")} {entry.owner}
                    </span>
                  ) : entry.shared ? (
                    <span>{t("Für deine Crew sichtbar")}</span>
                  ) : null}
                </div>
                <Link className="text-link" to={"/galaxy?" + target}>
                  {t("Auf Karte zeigen")}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </article>
  );
}

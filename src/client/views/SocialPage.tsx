import { useCallback, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { factionTitles } from "../../shared/titles.js";
import { apiRequest, readApi } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { ReportForm } from "./ReportForm.js";
import { avatarSymbols, Chat, PlayerName, type Player } from "./Chat.js";

type Overview = {
  self: Player & { title: string | null; hideOnline: boolean; unlisted: boolean };
  avatars: string[];
  titles: string[];
  friends: Array<Player & { online: boolean | null }>;
  incoming: Player[];
  outgoing: Player[];
  blocked: Player[];
  conversations: Array<Player & { unread: number }>;
  nearby: Player[];
};
type Action = "request" | "accept" | "remove" | "block" | "unblock";

const overviewRefreshMs = 20_000;
export function SocialPage() {
  const t = useTranslation();
  const { account, csrfToken } = useAuth();
  const { language } = usePreferences();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, error, reload } = useApiResource<Overview>("/api/social");
  const [name, setName] = useState("");
  const [found, setFound] = useState<Player | null>(null);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => void reload(), [reload]);

  useLiveReload(["social"], reload, overviewRefreshMs);

  const known = data
    ? [
        ...data.conversations,
        ...data.friends,
        ...data.nearby,
        ...data.incoming,
        ...data.outgoing,
        ...data.blocked,
        ...(found ? [found] : []),
      ]
    : [];
  const partnerId = searchParams.get("with");
  const listed = known.find((entry) => entry.id === partnerId) ?? null;
  // A link can lead to somebody who is in none of the lists.
  const linked = useApiResource<{ player: Player }>(
    data && partnerId && !listed ? `/api/social/player?id=${encodeURIComponent(partnerId)}` : null,
  );
  const partner = listed ?? (partnerId ? (linked.data?.player ?? null) : null);
  const reportable = [partner, found].find((entry) => entry && entry.id !== data?.self.id) ?? null;
  const open = (id: string | null) => setSearchParams(id ? { with: id } : {});

  async function run(action: () => Promise<unknown>, success = "") {
    if (busy) return;
    setBusy(true);
    setFeedback("");
    setActionError("");
    try {
      await action();
      setFeedback(success);
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setBusy(false);
    }
  }
  const contact = (player: Player, action: Action, success: string) =>
    void run(
      () =>
        apiRequest("/api/social/contacts", {
          method: "POST",
          csrfToken,
          body: { playerId: player.id, action },
        }),
      success,
    );
  const saveProfile = (
    change: Partial<Pick<Overview["self"], "avatar" | "title" | "hideOnline" | "unlisted">>,
  ) => {
    if (!data) return;
    const { avatar, hideOnline, unlisted } = data.self;
    // A title that is lost in the meantime must not stop other changes.
    const title = data.titles.includes(data.self.title ?? "") ? data.self.title : null;
    void run(
      () =>
        apiRequest("/api/social/profile", {
          method: "POST",
          csrfToken,
          body: { avatar, hideOnline, unlisted, title, ...change },
        }),
      t("Profil gespeichert."),
    );
  };
  const button = (label: string, onClick: () => void) => (
    <button type="button" disabled={busy || !csrfToken} onClick={onClick}>
      {label}
    </button>
  );
  const write = (player: Player) => button(t("Schreiben"), () => open(player.id));
  const addFriend = (player: Player) =>
    data?.friends.some((entry) => entry.id === player.id) ||
    data?.outgoing.some((entry) => entry.id === player.id)
      ? null
      : button(t("Freundschaft anfragen"), () =>
          contact(player, "request", t("Anfrage gesendet.")),
        );
  const block = (player: Player) =>
    button(t("Blockieren"), () => contact(player, "block", t("Spieler blockiert.")));

  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("KOMMUNIKATION")}</div>
        <h1>{t("Chat und Freunde")}</h1>
      </header>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {feedback ? <p role="status">{feedback}</p> : null}
      {!data && !error ? <p role="status">{t("Kontakte werden geladen …")}</p> : null}
      {data ? (
        <div className="social-layout">
          <div>
            <nav className="social-conversations" aria-label={t("Unterhaltungen")}>
              <button type="button" aria-pressed={!partnerId} onClick={() => open(null)}>
                {t("Globaler Chat")}
              </button>
              {data.conversations.map((entry) => (
                <button
                  type="button"
                  key={entry.id}
                  aria-pressed={partner?.id === entry.id}
                  onClick={() => open(entry.id)}
                >
                  <PlayerName player={entry} />
                  {entry.unread ? (
                    <strong>
                      {" "}
                      ({entry.unread} {t("neu")})
                    </strong>
                  ) : null}
                </button>
              ))}
            </nav>
            {partnerId && !partner ? (
              <p role="status">{linked.error?.message ?? t("Kontakte werden geladen …")}</p>
            ) : (
              <Chat
                key={partner?.id ?? "global"}
                partner={partner}
                selfId={data.self.id}
                isAdmin={account?.roles.includes("admin") ?? false}
                onRead={refresh}
              />
            )}
            {reportable ? (
              <article className="market-station">
                <ReportForm
                  key={reportable.id}
                  player={reportable}
                  busy={busy || !csrfToken}
                  onSubmit={(report) =>
                    void run(
                      () =>
                        apiRequest("/api/social/report", {
                          method: "POST",
                          csrfToken,
                          body: { playerId: reportable.id, ...report },
                        }),
                      t("Danke, die Moderation sieht sich das an."),
                    )
                  }
                />
              </article>
            ) : null}
          </div>
          <div>
            <article className="market-station">
              <h2>{t("Freunde")}</h2>
              <form
                className="social-search"
                onSubmit={(event) => {
                  event.preventDefault();
                  setFound(null);
                  void run(async () => {
                    const result = await readApi<{ player: Player }>(
                      `/api/social/player?name=${encodeURIComponent(name.trim())}`,
                    );
                    setFound(result.player);
                  });
                }}
              >
                <label>
                  {t("Genauer Spielername")}
                  <input
                    value={name}
                    maxLength={24}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <button type="submit" disabled={busy || !name.trim()}>
                  {t("Suchen")}
                </button>
              </form>
              <ul>
                {found && found.id !== data.self.id ? (
                  <li>
                    <PlayerName player={found} />
                    {write(found)}
                    {addFriend(found)}
                    {block(found)}
                  </li>
                ) : null}
                {data.incoming.map((player) => (
                  <li key={player.id}>
                    <div>
                      <PlayerName player={player} />
                      <small>{t("möchte mit dir befreundet sein")}</small>
                    </div>
                    {button(t("Annehmen"), () =>
                      contact(player, "accept", t("Ihr seid jetzt befreundet.")),
                    )}
                    {button(t("Ablehnen"), () => contact(player, "remove", t("Anfrage entfernt.")))}
                    {block(player)}
                  </li>
                ))}
                {data.friends.map((player) => (
                  <li key={player.id}>
                    <div>
                      <PlayerName player={player} />
                      <small>
                        {player.online === null
                          ? t("Status verborgen")
                          : player.online
                            ? t("Online")
                            : t("Offline")}
                      </small>
                    </div>
                    {write(player)}
                    {button(t("Freundschaft beenden"), () =>
                      contact(player, "remove", t("Freundschaft beendet.")),
                    )}
                    {block(player)}
                  </li>
                ))}
                {data.outgoing.map((player) => (
                  <li key={player.id}>
                    <div>
                      <PlayerName player={player} />
                      <small>{t("Anfrage wartet auf Antwort")}</small>
                    </div>
                    {button(t("Zurückziehen"), () =>
                      contact(player, "remove", t("Anfrage entfernt.")),
                    )}
                  </li>
                ))}
              </ul>
              <p>
                <Link className="text-link" to="/players">
                  {t("Alle Mitspieler ansehen")}
                </Link>
              </p>
              {!data.friends.length && !data.incoming.length && !data.outgoing.length ? (
                <p>{t("Noch keine Freunde. Suche einen Spieler über seinen Namen.")}</p>
              ) : null}
            </article>
            {data.nearby.length ? (
              <article className="market-station">
                <h2>{t("Im selben System")}</h2>
                <ul>
                  {data.nearby.map((player) => (
                    <li key={player.id}>
                      <PlayerName player={player} />
                      {write(player)}
                      {addFriend(player)}
                    </li>
                  ))}
                </ul>
              </article>
            ) : null}
            {data.blocked.length ? (
              <article className="market-station">
                <h2>{t("Blockiert")}</h2>
                <ul>
                  {data.blocked.map((player) => (
                    <li key={player.id}>
                      <PlayerName player={player} />
                      {button(t("Freigeben"), () =>
                        contact(player, "unblock", t("Blockierung aufgehoben.")),
                      )}
                    </li>
                  ))}
                </ul>
              </article>
            ) : null}
            <article className="market-station">
              <h2>{t("Mein Profil")}</h2>
              <p>
                <PlayerName player={data.self} />
              </p>
              <div className="social-avatars" role="group" aria-label={t("Avatar")}>
                {data.avatars.map((avatar) => (
                  <button
                    type="button"
                    key={avatar}
                    aria-label={`${t("Avatar")} ${data.avatars.indexOf(avatar) + 1}`}
                    aria-pressed={avatar === data.self.avatar}
                    disabled={busy || !csrfToken}
                    onClick={() => saveProfile({ avatar })}
                  >
                    {avatarSymbols[avatar] ?? "✦"}
                  </button>
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={data.self.hideOnline}
                  disabled={busy || !csrfToken}
                  onChange={(event) => saveProfile({ hideOnline: event.target.checked })}
                />{" "}
                {t("Online-Status verbergen")}
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={data.self.unlisted}
                  disabled={busy || !csrfToken}
                  onChange={(event) => saveProfile({ unlisted: event.target.checked })}
                />{" "}
                {t("Nicht in Spielerliste, Bestenlisten und Nachrichten nennen")}
              </label>
              {data.titles.length ? (
                <label>
                  {t("Titel")}{" "}
                  <select
                    value={data.self.title ?? ""}
                    disabled={busy || !csrfToken}
                    onChange={(event) => saveProfile({ title: event.target.value || null })}
                  >
                    <option value="">{t("Kein Titel")}</option>
                    {data.titles.map((id) => (
                      <option key={id} value={id}>
                        {factionTitles[id]?.[language === "en" ? 1 : 0] ?? id}
                      </option>
                    ))}
                  </select>
                </label>
              ) : (
                <small>
                  {t("Titel bekommst du von Fraktionen, mit denen du befreundet bist.")}
                </small>
              )}
            </article>
          </div>
        </div>
      ) : null}
    </section>
  );
}

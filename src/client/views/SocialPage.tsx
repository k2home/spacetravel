import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

type Player = { id: string; name: string; avatar: string };
type Overview = {
  self: Player & { hideOnline: boolean };
  avatars: string[];
  friends: Array<Player & { online: boolean | null }>;
  incoming: Player[];
  outgoing: Player[];
  blocked: Player[];
  conversations: Array<Player & { unread: number }>;
  nearby: Player[];
};
type Message = { id: string; sender: Player; text: string; sentAt: string };
type Action = "request" | "accept" | "remove" | "block" | "unblock";

const messageRefreshMs = 5_000;
const overviewRefreshMs = 20_000;
const symbols: Record<string, string> = {
  astronaut: "🧑‍🚀",
  rocket: "🚀",
  satellite: "🛰️",
  planet: "🪐",
  comet: "☄️",
  star: "⭐",
  alien: "👽",
  robot: "🤖",
};

function PlayerName({ player }: { player: Player }) {
  return (
    <span className="social-player">
      <span aria-hidden="true">{symbols[player.avatar] ?? "✦"}</span> {player.name}
    </span>
  );
}

function Chat({
  partner,
  selfId,
  isAdmin,
  onRead,
}: {
  partner: Player | null;
  selfId: string;
  isAdmin: boolean;
  onRead: () => void;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<{ messages: Message[] }>(
    "/api/social/messages" + (partner ? "?with=" + partner.id : ""),
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const pending = useRef<{ id: string; text: string } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const latest = data?.messages.at(-1)?.id;

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, messageRefreshMs);
    return () => window.clearInterval(timer);
  }, [reload]);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    if (partner && latest) onRead();
  }, [latest, partner?.id, onRead]);

  async function send(event: FormEvent) {
    event.preventDefault();
    const body = text.trim();
    if (!csrfToken || !body || busy) return;
    // The same text keeps its id until the server has confirmed it.
    if (pending.current?.text !== body) pending.current = { id: crypto.randomUUID(), text: body };
    setBusy(true);
    setActionError("");
    try {
      await apiRequest("/api/social/messages", {
        method: "POST",
        csrfToken,
        body: { id: pending.current.id, text: body, ...(partner ? { to: partner.id } : {}) },
      });
      pending.current = null;
      setText("");
      await reload();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      setBusy(false);
    }
  }
  async function removeMessage(messageId: string) {
    if (!csrfToken) return;
    try {
      await apiRequest("/api/admin/chat/remove", {
        method: "POST",
        csrfToken,
        body: { messageId },
      });
      await reload();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    }
  }

  return (
    <article className="market-station social-chat">
      <h2>{partner ? <PlayerName player={partner} /> : t("Globaler Chat")}</h2>
      <small>
        {partner
          ? t("Gelesene Nachrichten verschwinden nach einem Tag, ungelesene nach einer Woche.")
          : t("Alle Spieler lesen mit. Nachrichten verschwinden nach einer Stunde.")}
      </small>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      <ol ref={list} aria-live="polite" tabIndex={0} aria-label={t("Nachrichten")}>
        {data?.messages.map((message) => (
          <li key={message.id} className={message.sender.id === selfId ? "own" : ""}>
            <small>
              <PlayerName player={message.sender} />{" "}
              <time dateTime={message.sentAt}>
                {new Date(message.sentAt).toLocaleString(language, {
                  dateStyle: "short",
                  timeStyle: "short",
                })}
              </time>
              {isAdmin && !partner ? (
                <button
                  type="button"
                  className="social-remove"
                  onClick={() => void removeMessage(message.id)}
                >
                  {t("Entfernen")}
                </button>
              ) : null}
            </small>
            <span>{message.text}</span>
          </li>
        ))}
      </ol>
      {data?.messages.length === 0 ? <p>{t("Noch keine Nachrichten.")}</p> : null}
      <form onSubmit={(event) => void send(event)}>
        <label>
          <span>{t("Nachricht")}</span>
          <input
            value={text}
            maxLength={500}
            autoComplete="off"
            onChange={(event) => setText(event.target.value)}
          />
        </label>
        <button type="submit" className="primary-button" disabled={busy || !text.trim()}>
          {t("Senden")}
        </button>
      </form>
    </article>
  );
}

export function SocialPage() {
  const t = useTranslation();
  const { account, csrfToken } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const { data, error, reload } = useApiResource<Overview>("/api/social");
  const [name, setName] = useState("");
  const [found, setFound] = useState<Player | null>(null);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useCallback(() => void reload(), [reload]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, overviewRefreshMs);
    return () => window.clearInterval(timer);
  }, [reload]);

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
  const partner = known.find((entry) => entry.id === searchParams.get("with")) ?? null;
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
  const saveProfile = (avatar: string, hideOnline: boolean) =>
    void run(
      () =>
        apiRequest("/api/social/profile", {
          method: "POST",
          csrfToken,
          body: { avatar, hideOnline },
        }),
      t("Profil gespeichert."),
    );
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
              <button type="button" aria-pressed={!partner} onClick={() => open(null)}>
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
            <Chat
              key={partner?.id ?? "global"}
              partner={partner}
              selfId={data.self.id}
              isAdmin={account?.roles.includes("admin") ?? false}
              onRead={refresh}
            />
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
                    const result = await apiRequest<{ player: Player }>(
                      "/api/social/player?name=" + encodeURIComponent(name.trim()),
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
                    onClick={() => saveProfile(avatar, data.self.hideOnline)}
                  >
                    {symbols[avatar] ?? "✦"}
                  </button>
                ))}
              </div>
              <label>
                <input
                  type="checkbox"
                  checked={data.self.hideOnline}
                  disabled={busy || !csrfToken}
                  onChange={(event) => saveProfile(data.self.avatar, event.target.checked)}
                />{" "}
                {t("Online-Status verbergen")}
              </label>
            </article>
          </div>
        </div>
      ) : null}
    </section>
  );
}

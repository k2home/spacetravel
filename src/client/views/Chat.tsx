import { useEffect, useRef, useState, type FormEvent } from "react";
import { apiRequest } from "../api/http.js";
import { factionTitles } from "../../shared/titles.js";
import { fillIn, useGameRules } from "../api/gameRules.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";

export type Player = { id: string; name: string; avatar: string; title?: string | null };
type Message = {
  id: string;
  sender: Player;
  text: string;
  sentAt: string;
  pinned: boolean;
  /** Only for own private messages. */
  delivered: boolean | null;
};

const messageRefreshMs = 5_000;
export const avatarSymbols: Record<string, string> = {
  astronaut: "🧑‍🚀",
  rocket: "🚀",
  satellite: "🛰️",
  planet: "🪐",
  comet: "☄️",
  star: "⭐",
  alien: "👽",
  robot: "🤖",
};

export function PlayerName({ player }: { player: Player }) {
  const { language } = usePreferences();
  const title = factionTitles[player.title ?? ""]?.[language === "en" ? 1 : 0];
  return (
    <span className="social-player">
      <span aria-hidden="true">{avatarSymbols[player.avatar] ?? "✦"}</span> {player.name}
      {title ? <small className="player-title"> {title}</small> : null}
    </span>
  );
}

export function Chat({
  partner = null,
  crew = false,
  selfId,
  isAdmin = false,
  mayPin = false,
  onRead,
}: {
  /** Without a partner this is the global chat or the chat of the own crew. */
  partner?: Player | null;
  crew?: boolean;
  selfId: string;
  isAdmin?: boolean;
  mayPin?: boolean;
  onRead?: () => void;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const rules = useGameRules();
  const target = partner?.id ?? (crew ? "crew" : null);
  const { data, error, reload } = useApiResource<{ messages: Message[] }>(
    target ? `/api/social/messages?with=${target}` : "/api/social/messages",
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const pending = useRef<{ id: string; text: string } | null>(null);
  const list = useRef<HTMLOListElement>(null);
  const latest = data?.messages.at(-1)?.id;

  useLiveReload([partner ? "social" : crew ? "crew" : "chat"], reload, messageRefreshMs);
  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
    if (partner && latest) onRead?.();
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
        body: { id: pending.current.id, text: body, ...(target ? { to: target } : {}) },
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
  async function manage(path: string, body: Record<string, unknown>) {
    if (!csrfToken) return;
    setActionError("");
    try {
      await apiRequest(path, { method: "POST", csrfToken, body });
      await reload();
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    }
  }

  return (
    <article className="market-station social-chat">
      <h2>
        {partner ? <PlayerName player={partner} /> : crew ? t("Crew-Chat") : t("Globaler Chat")}
      </h2>
      <small>
        {partner
          ? t("Gelesene Nachrichten verschwinden nach einem Tag, ungelesene nach einer Woche.")
          : crew
            ? t("Nachrichten verschwinden nach einem Tag, angeheftete bleiben.")
            : fillIn(t("Alle Spieler lesen mit. Nachrichten verschwinden nach {days} Tagen."), {
                days: rules?.globalChatDays.toLocaleString(language),
              })}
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
              {message.delivered === null ? null : (
                <span> · {message.delivered ? t("Zugestellt") : t("Gesendet")}</span>
              )}
              {message.pinned ? <strong> {t("Angeheftet")}</strong> : null}
              {crew && mayPin ? (
                <button
                  type="button"
                  className="social-remove"
                  onClick={() =>
                    void manage("/api/crew/pin", { id: message.id, pinned: !message.pinned })
                  }
                >
                  {message.pinned ? t("Lösen") : t("Anheften")}
                </button>
              ) : null}
              {isAdmin && !target ? (
                <button
                  type="button"
                  className="social-remove"
                  onClick={() => void manage("/api/admin/chat/remove", { messageId: message.id })}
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

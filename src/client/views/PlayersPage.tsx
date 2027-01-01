import { useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { nextTier, useAchievementWords } from "./achievementWords.js";
import { PlayerName } from "./Chat.js";
import "./PlayersPage.css";

const views = ["players", "achievements", "boards"] as const;
type View = (typeof views)[number];

function Failure({ error }: { error: Error | null }) {
  return error ? (
    <p className="form-error" role="alert">
      {error.message}
    </p>
  ) : null;
}

function PlayerList() {
  const t = useTranslation();
  const { account } = useAuth();
  const { language } = usePreferences();
  const [input, setInput] = useState("");
  const [query, setQuery] = useState({ search: "", page: 1 });
  const { data, error } = useApiResource<ApiResponses["/api/social/players"]>(
    `/api/social/players?search=${encodeURIComponent(query.search)}&page=${query.page}`,
  );
  const search = (event: FormEvent) => {
    event.preventDefault();
    setQuery({ search: input.trim(), page: 1 });
  };
  return (
    <section aria-label={t("Mitspieler")}>
      <form className="player-search" onSubmit={search}>
        <label>
          {t("Name enthält")}
          <input value={input} maxLength={24} onChange={(event) => setInput(event.target.value)} />
        </label>
        <button type="submit">{t("Suchen")}</button>
      </form>
      <Failure error={error} />
      {!data && !error ? <p role="status">{t("Mitspieler werden geladen …")}</p> : null}
      {data?.players.length === 0 ? <p>{t("Keine Mitspieler gefunden.")}</p> : null}
      <ul className="player-list">
        {data?.players.map((player) => (
          <li key={player.id}>
            <PlayerName player={player} />
            <small>
              {player.crewName ? `${t("Crew")}: ${player.crewName} · ` : ""}
              {t("dabei seit")} {new Date(player.joinedAt).toLocaleDateString(language)}
            </small>
            {player.id === account?.id ? (
              <strong>{t("Das bist du")}</strong>
            ) : (
              <Link className="text-link" to={`/social?with=${player.id}`}>
                {t("Schreiben")}
              </Link>
            )}
          </li>
        ))}
      </ul>
      {data && data.pages > 1 ? (
        <nav className="player-pages" aria-label={t("Seiten")}>
          <button
            type="button"
            disabled={data.page <= 1}
            onClick={() => setQuery({ ...query, page: data.page - 1 })}
          >
            {t("Zurück")}
          </button>
          <span>
            {t("Seite")} {data.page} / {data.pages}
          </span>
          <button
            type="button"
            disabled={data.page >= data.pages}
            onClick={() => setQuery({ ...query, page: data.page + 1 })}
          >
            {t("Weiter")}
          </button>
        </nav>
      ) : null}
      <p>
        <small>
          {t(
            "Wer nicht in dieser Liste und in den Bestenlisten stehen möchte, schaltet das im eigenen Profil aus.",
          )}{" "}
          <Link to="/social">{t("Zum Profil")}</Link>
        </small>
      </p>
    </section>
  );
}

function Achievements() {
  const t = useTranslation();
  const { language } = usePreferences();
  const words = useAchievementWords();
  const { data, error } = useApiResource<ApiResponses["/api/social/achievements"]>(
    "/api/social/achievements",
  );
  const number = (value: number) => value.toLocaleString(language);
  const ranks = [t("Bronze"), t("Silber"), t("Gold")];
  const reached = data?.achievements
    .flatMap((entry) => entry.tiers)
    .filter((tier) => tier.reachedAt).length;
  return (
    <section aria-label={t("Erfolge")}>
      <Failure error={error} />
      {!data && !error ? <p role="status">{t("Erfolge werden geladen …")}</p> : null}
      {data ? (
        <p>
          {t("Erreichte Stufen")}:{" "}
          <strong>
            {reached} / {data.achievements.length * ranks.length}
          </strong>
        </p>
      ) : null}
      <div className="achievement-grid">
        {data?.achievements.map((entry) => {
          const next = nextTier(entry);
          const { name, deed, icon } = words[entry.id];
          return (
            <article className="market-station achievement" key={entry.id}>
              <h2>
                <span aria-hidden="true">{icon}</span> {name}
              </h2>
              <p>
                {deed}: <strong>{number(entry.value)}</strong>
              </p>
              <ol className="achievement-tiers">
                {entry.tiers.map((tier, index) => (
                  <li
                    key={tier.needed}
                    className={tier.reachedAt ? `tier-${index + 1}` : undefined}
                    title={
                      tier.reachedAt
                        ? `${t("Erreicht am")} ${new Date(tier.reachedAt).toLocaleDateString(language)}`
                        : undefined
                    }
                  >
                    <span aria-hidden="true">{tier.reachedAt ? "★" : "☆"}</span> {ranks[index]}{" "}
                    <small>{number(tier.needed)}</small>
                    {tier.reachedAt ? <span className="sr-only"> ({t("erreicht")})</span> : null}
                  </li>
                ))}
              </ol>
              {next ? (
                <progress
                  max={next.needed}
                  value={Math.min(entry.value, next.needed)}
                  aria-label={t("Fortschritt bis zur nächsten Stufe")}
                />
              ) : (
                <small>{t("Alle Stufen erreicht")}</small>
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
}

function Leaderboards() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { account } = useAuth();
  const words = useAchievementWords();
  const [period, setPeriod] = useState<"week" | "all">("week");
  const [scope, setScope] = useState<"all" | "friends">("all");
  const { data, error } = useApiResource<ApiResponses["/api/social/leaderboards"]>(
    `/api/social/leaderboards?period=${period}&scope=${scope}`,
  );
  const boards = data?.boards.filter((board) => board.entries.length > 0) ?? [];
  return (
    <section aria-label={t("Bestenlisten")}>
      <p>{t("Es geht um den Spaß am Vergleich. Plätze bringen keine Vorteile im Spiel.")}</p>
      <div className="board-filters">
        <label>
          {t("Zeitraum")}
          <select
            value={period}
            onChange={(event) => setPeriod(event.target.value as typeof period)}
          >
            <option value="week">{t("Die letzten Tage")}</option>
            <option value="all">{t("Seit Beginn")}</option>
          </select>
        </label>
        <label>
          {t("Verglichen mit")}
          <select value={scope} onChange={(event) => setScope(event.target.value as typeof scope)}>
            <option value="all">{t("Allen Mitspielern")}</option>
            <option value="friends">{t("Meinen Freunden")}</option>
          </select>
        </label>
      </div>
      <Failure error={error} />
      {!data && !error ? <p role="status">{t("Bestenlisten werden geladen …")}</p> : null}
      {data && !data.listed ? (
        <p>
          {t("Du bist in deinem Profil abgemeldet und stehst deshalb in keiner Bestenliste.")}{" "}
          <Link to="/social">{t("Zum Profil")}</Link>
        </p>
      ) : null}
      {data && boards.length === 0 ? (
        <p>{t("In diesem Zeitraum gibt es noch keine Einträge.")}</p>
      ) : null}
      <div className="achievement-grid">
        {boards.map((board) => (
          <article className="market-station" key={board.id}>
            <h2>
              <span aria-hidden="true">{words[board.id].icon}</span> {words[board.id].deed}
            </h2>
            <ol className="leaderboard">
              {[...board.entries, ...(board.own ? [board.own] : [])].map((entry) => (
                <li
                  key={entry.player.id}
                  value={entry.rank}
                  className={entry.player.id === account?.id ? "own" : undefined}
                >
                  <span className="leaderboard-rank">{entry.rank}.</span>
                  <PlayerName player={entry.player} />
                  <strong>{entry.value.toLocaleString(language)}</strong>
                </li>
              ))}
            </ol>
          </article>
        ))}
      </div>
    </section>
  );
}

export function PlayersPage() {
  const t = useTranslation();
  const [params, setParams] = useSearchParams();
  const view: View = views.find((entry) => entry === params.get("view")) ?? "players";
  const labels: Record<View, string> = {
    players: t("Mitspieler"),
    achievements: t("Meine Erfolge"),
    boards: t("Bestenlisten"),
  };
  return (
    <section className="market-page players-page">
      <header>
        <div className="eyebrow">{t("GEMEINSCHAFT")}</div>
        <h1>{t("Mitspieler und Erfolge")}</h1>
      </header>
      <div className="players-tabs" role="group" aria-label={t("Ansicht")}>
        {views.map((entry) => (
          <button
            type="button"
            key={entry}
            aria-pressed={entry === view}
            onClick={() => setParams({ view: entry })}
          >
            {labels[entry]}
          </button>
        ))}
      </div>
      {view === "players" ? <PlayerList /> : null}
      {view === "achievements" ? <Achievements /> : null}
      {view === "boards" ? <Leaderboards /> : null}
    </section>
  );
}

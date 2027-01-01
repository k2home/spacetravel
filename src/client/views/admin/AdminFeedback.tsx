import { Link } from "react-router-dom";
import type { ApiResponses } from "../../../shared/contracts.js";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { useFeedbackKinds } from "../../shell/FeedbackButton.js";
import { LoadState, Notice, ReasonForm, useAdminAction, useFormats } from "./tools.js";

type Entry = ApiResponses["/api/admin/feedback"]["feedback"][number];

/** What players think about the game. The player reads the answer. */
export function AdminFeedback() {
  const t = useTranslation();
  const { date } = useFormats();
  const kinds = useFeedbackKinds();
  const { data, loading, error, reload } =
    useApiResource<ApiResponses["/api/admin/feedback"]>("/api/admin/feedback");
  const { busy, notice, send } = useAdminAction(reload);
  const list = (entries: Entry[]) => (
    <ul>
      {entries.map((entry) => (
        <li key={entry.id}>
          <div>
            <strong>{kinds[entry.kind]}</strong>
            <span className="feedback-body">{entry.body}</span>
            <small>
              <Link to={"/admin?tab=players&player=" + entry.playerId}>{entry.playerName}</Link>,{" "}
              {date(entry.createdAt)}, {t("Seite")} {entry.page}
            </small>
            {entry.handledAt ? (
              <small>
                {t("Antwort")}: {entry.answer} ({entry.handlerName ?? "–"}, {date(entry.handledAt)})
              </small>
            ) : (
              <ReasonForm
                title={t("Antworten und abschließen")}
                label={t("Antwort an den Spieler")}
                action={t("Antwort senden")}
                busy={busy}
                onSubmit={(reason) =>
                  void send("/api/admin/feedback/answer", { id: entry.id, reason })
                }
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
  const open = data?.feedback.filter((entry) => !entry.handledAt) ?? [];
  const closed = data?.feedback.filter((entry) => entry.handledAt) ?? [];
  return (
    <article className="market-station">
      <h2>{t("Offene Rückmeldungen")}</h2>
      <LoadState loading={loading && !data} error={error} />
      <Notice value={notice} />
      {data && open.length === 0 ? <p>{t("Keine offenen Rückmeldungen.")}</p> : list(open)}
      {closed.length ? (
        <>
          <h3>{t("Erledigt")}</h3>
          {list(closed)}
        </>
      ) : null}
    </article>
  );
}

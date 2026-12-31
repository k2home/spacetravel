import { Link } from "react-router-dom";
import { useApiResource } from "../../api/useApiResource.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { useReportReasons, type ReportReason } from "../ReportForm.js";
import { LoadState, Notice, ReasonForm, useAdminAction, useFormats } from "./tools.js";

type Report = {
  id: string;
  playerId: string;
  playerName: string;
  reporterName: string | null;
  reason: ReportReason;
  note: string;
  createdAt: string;
  decision: string | null;
  handlerName: string | null;
  handledAt: string | null;
};

export function AdminReports() {
  const t = useTranslation();
  const { date } = useFormats();
  const reasons = useReportReasons();
  const { data, loading, error, reload } = useApiResource<{ reports: Report[] }>(
    "/api/admin/reports",
  );
  const { busy, notice, send } = useAdminAction(reload);
  const list = (reports: Report[]) => (
    <ul>
      {reports.map((report) => (
        <li key={report.id}>
          <div>
            <strong>
              <Link to={"/admin?tab=players&player=" + report.playerId}>{report.playerName}</Link>
            </strong>
            <span>
              {reasons[report.reason]}
              {report.note ? `: ${report.note}` : ""}
            </span>
            <small>
              {t("Gemeldet von")} {report.reporterName ?? t("gelöschtes Konto")},{" "}
              {date(report.createdAt)}
            </small>
            {report.handledAt ? (
              <small>
                {t("Entscheidung")}: {report.decision} ({report.handlerName ?? "–"},{" "}
                {date(report.handledAt)})
              </small>
            ) : (
              <ReasonForm
                title={t("Meldung abschließen")}
                action={t("Abschließen")}
                busy={busy}
                onSubmit={(reason) =>
                  void send("/api/admin/reports/close", { id: report.id, reason })
                }
              />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
  const open = data?.reports.filter((report) => !report.handledAt) ?? [];
  const closed = data?.reports.filter((report) => report.handledAt) ?? [];
  return (
    <article className="market-station">
      <h2>{t("Offene Meldungen")}</h2>
      <LoadState loading={loading && !data} error={error} />
      <Notice value={notice} />
      {data && open.length === 0 ? <p>{t("Keine offenen Meldungen.")}</p> : list(open)}
      {closed.length ? (
        <>
          <h3>{t("Erledigt")}</h3>
          {list(closed)}
        </>
      ) : null}
    </article>
  );
}

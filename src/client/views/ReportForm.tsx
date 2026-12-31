import { useState } from "react";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import type { Player } from "./Chat.js";

export type ReportReason = "harassment" | "cheating" | "name" | "other";

export function useReportReasons(): Record<ReportReason, string> {
  const t = useTranslation();
  return {
    harassment: t("Beleidigung oder Belästigung"),
    cheating: t("Betrug oder Ausnutzen von Fehlern"),
    name: t("Anstößiger Name"),
    other: t("Etwas anderes"),
  };
}

/** Tells the moderators about a player. They see the note, but no private messages. */
export function ReportForm({
  player,
  busy,
  onSubmit,
}: {
  player: Player;
  busy: boolean;
  onSubmit: (report: { reason: ReportReason; note: string }) => void;
}) {
  const t = useTranslation();
  const reasons = useReportReasons();
  const [reason, setReason] = useState<ReportReason>("harassment");
  const [note, setNote] = useState("");
  return (
    <details className="admin-action">
      <summary>
        {t("Spieler melden")}: {player.name}
      </summary>
      <form
        className="admin-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit({ reason, note: note.trim() });
          setNote("");
        }}
      >
        <label>
          {t("Grund")}
          <select
            value={reason}
            onChange={(event) => setReason(event.target.value as ReportReason)}
          >
            {(Object.keys(reasons) as ReportReason[]).map((key) => (
              <option key={key} value={key}>
                {reasons[key]}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Was ist passiert?")}
          <textarea
            value={note}
            required
            maxLength={500}
            rows={3}
            onChange={(event) => setNote(event.target.value)}
          />
        </label>
        <small>
          {t(
            "Die Moderation sieht deinen Namen und diesen Text, aber keine privaten Nachrichten. Beschreibe deshalb, was geschrieben wurde.",
          )}
        </small>
        <button type="submit" disabled={busy || !note.trim()}>
          {t("Meldung senden")}
        </button>
      </form>
    </details>
  );
}

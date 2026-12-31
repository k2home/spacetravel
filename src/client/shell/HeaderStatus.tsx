import { useEffect } from "react";
import { Link } from "react-router-dom";
import type { ApiResponses } from "../../shared/contracts.js";
import { onCommand } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useServerClock } from "../api/useServerClock.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { formatMoney } from "../views/marketModel.js";
import { formatDuration } from "../views/travelModel.js";

type Summary = ApiResponses["/api/overview/summary"];

function Arrival({ arrival, serverTime }: { arrival: { at: string }; serverTime: string }) {
  const now = useServerClock(serverTime);
  return <>{formatDuration((Date.parse(arrival.at) - now) / 1_000)}</>;
}

/** Money, the next arrival and unread messages, visible on every page. */
export function HeaderStatus() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { data, reload } = useApiResource<Summary>("/api/overview/summary");
  useLiveReload(["events", "social", "chat"], reload, 30_000);
  // Purchases, sales and new journeys change these values at once.
  useEffect(() => onCommand(() => void reload()), [reload]);
  if (!data) return <div className="header-status" />;
  const { currency, waitingAttacks, nextArrival, unreadMessages } = data;
  const money = formatMoney(data.balanceMinorUnits, currency.fractionDigits, language);
  return (
    <div className="header-status">
      <Link to="/market" aria-label={`${t("Guthaben")}: ${money} ${currency.name}`}>
        <strong>{money}</strong> <span className="wide-only">{currency.name}</span>
      </Link>
      {waitingAttacks > 0 ? (
        <Link className="header-alert" to="/">
          {t("Angriff")}
        </Link>
      ) : nextArrival ? (
        <Link to="/" title={`${nextArrival.shipName} → ${nextArrival.name}`}>
          <span className="wide-only">
            {nextArrival.shipName} → {nextArrival.name}{" "}
          </span>
          <Arrival arrival={nextArrival} serverTime={data.serverTime} />
        </Link>
      ) : null}
      {unreadMessages > 0 ? (
        <Link to="/social">
          {unreadMessages} {t("neue Nachrichten")}
        </Link>
      ) : null}
    </div>
  );
}

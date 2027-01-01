import { useState } from "react";
import { apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { containerLabel, parseMoney, type Container, type Market } from "./marketModel.js";

type Side = {
  item: { itemId: string; itemName: string; quantity: number } | null;
  minorUnits: string;
};
type Trade = {
  id: string;
  own: boolean;
  partnerName: string;
  systemId: string;
  systemName: string;
  gives: Side;
  receives: Side;
  status: "open" | "accepted" | "declined" | "cancelled" | "expired";
  expiresAt: string;
};
type Place = {
  systemId: string;
  systemName: string;
  containerIds: string[];
  partners: Array<{ id: string; name: string }>;
};
type Overview = { places: Place[]; trades: Trade[] };
type Perform = (path: string, body: Record<string, unknown>, success: string) => Promise<boolean>;

function ProposalForm({
  place,
  containers,
  market,
  busy,
  perform,
}: {
  place: Place;
  containers: Container[];
  market: Market;
  busy: boolean;
  perform: Perform;
}) {
  const t = useTranslation();
  const [partnerId, setPartnerId] = useState("");
  const [containerId, setContainerId] = useState("");
  const [giveId, setGiveId] = useState("");
  const [giveQuantity, setGiveQuantity] = useState(1);
  const [wantId, setWantId] = useState("");
  const [wantQuantity, setWantQuantity] = useState(1);
  const [money, setMoney] = useState("");
  const [direction, setDirection] = useState<"receive" | "pay">("receive");
  // Kept until the server has answered, so that a retry cannot create a second proposal.
  const [key, setKey] = useState(createIdempotencyKey);
  const container = containers.find((entry) => entry.id === containerId) ?? containers.at(-1);
  const partner = place.partners.find((entry) => entry.id === partnerId) ?? place.partners[0];
  const stock = new Map<string, { name: string; quantity: number }>();
  for (const stack of container?.stacks ?? []) {
    if (/^(mission|contract)\./.test(stack.itemId)) continue;
    const quantity = (stock.get(stack.itemId)?.quantity ?? 0) + stack.quantity;
    stock.set(stack.itemId, { name: stack.name, quantity });
  }
  const given = stock.get(giveId);
  const quantity = Math.min(Math.max(1, giveQuantity), given?.quantity ?? 1);
  const amount = money.trim() ? parseMoney(money, market.currency.fractionDigits) : "0";
  if (!partner) return <p>{t("Kein anderer Spieler ist gerade in diesem System.")}</p>;
  return (
    <form
      className="market-request-form"
      onSubmit={(event) => {
        event.preventDefault();
        void perform(
          "/api/trades",
          {
            partnerId: partner.id,
            containerId: container?.id,
            give: given ? { itemId: giveId, quantity } : null,
            giveMinorUnits: direction === "pay" ? amount : "0",
            want: wantId ? { itemId: wantId, quantity: Math.max(1, wantQuantity) } : null,
            wantMinorUnits: direction === "receive" ? amount : "0",
            idempotencyKey: key,
          },
          t("Tauschvorschlag wurde gesendet."),
        ).then(() => setKey(createIdempotencyKey()));
      }}
    >
      <label>
        {t("Handelspartner")}
        <select value={partner.id} onChange={(event) => setPartnerId(event.target.value)}>
          {place.partners.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {entry.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Dein Laderaum")}
        <select
          value={container?.id ?? ""}
          onChange={(event) => setContainerId(event.target.value)}
        >
          {containers.map((entry) => (
            <option key={entry.id} value={entry.id}>
              {containerLabel(entry, t)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Du gibst")}
        <select value={given ? giveId : ""} onChange={(event) => setGiveId(event.target.value)}>
          <option value="">{t("Keine Ware")}</option>
          {[...stock].map(([itemId, entry]) => (
            <option key={itemId} value={itemId}>
              {t(entry.name)} ({entry.quantity})
            </option>
          ))}
        </select>
      </label>
      {given ? (
        <label>
          {t("Menge")}
          <input
            type="number"
            min={1}
            max={given.quantity}
            value={quantity}
            onChange={(event) => setGiveQuantity(event.target.valueAsNumber || 1)}
          />
        </label>
      ) : null}
      <label>
        {t("Du bekommst")}
        <select value={wantId} onChange={(event) => setWantId(event.target.value)}>
          <option value="">{t("Keine Ware")}</option>
          {market.items.map((item) => (
            <option key={item.id} value={item.id}>
              {t(item.name)}
            </option>
          ))}
        </select>
      </label>
      {wantId ? (
        <label>
          {t("Menge")}
          <input
            type="number"
            min={1}
            value={Math.max(1, wantQuantity)}
            onChange={(event) => setWantQuantity(event.target.valueAsNumber || 1)}
          />
        </label>
      ) : null}
      <label>
        {t("Geld")}
        <select
          value={direction}
          onChange={(event) => setDirection(event.target.value as "receive" | "pay")}
        >
          <option value="receive">{t("Du erhältst")}</option>
          <option value="pay">{t("Du zahlst")}</option>
        </select>
      </label>
      <label>
        {t("Betrag")}
        <input
          inputMode="decimal"
          value={money}
          onChange={(event) => setMoney(event.target.value)}
        />
      </label>
      <button type="submit" disabled={busy || amount === null || !container || !(given || wantId)}>
        {t("Tausch vorschlagen")}
      </button>
      <small>{t("Bis zur Annahme wird nichts reserviert. Der Vorschlag gilt eine Stunde.")}</small>
    </form>
  );
}

/** Trade with players whose ships are in the same system. */
export function DirectTrades({
  market,
  money,
  onTraded,
}: {
  market: Market;
  money: (minorUnits: string) => string;
  onTraded: () => Promise<unknown>;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Overview>("/api/trades");
  useLiveReload(["events"], reload, 30_000);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");

  const perform: Perform = async (path, body, success) => {
    if (!csrfToken || busy) return false;
    setBusy(true);
    setFeedback("");
    setActionError("");
    try {
      await apiRequest(path, { method: "POST", csrfToken, body });
      setFeedback(success);
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      await Promise.all([reload(), onTraded()]);
      setBusy(false);
    }
  };
  const side = ({ item, minorUnits }: Side) =>
    [
      item ? `${item.quantity} × ${t(item.itemName)}` : null,
      minorUnits === "0" ? null : money(minorUnits),
    ]
      .filter(Boolean)
      .join(" + ") || t("Nichts");
  const states = {
    open: t("Offen"),
    accepted: t("Abgeschlossen"),
    declined: t("Abgelehnt"),
    cancelled: t("Zurückgezogen"),
    expired: t("Abgelaufen"),
  };
  return (
    <article className="market-station">
      <h2>{t("Direkthandel")}</h2>
      <p>{t("Tausche mit Spielern, deren Schiff im selben System liegt wie deines.")}</p>
      {error || actionError ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {feedback ? (
        <p className="form-success" role="status">
          {feedback}
        </p>
      ) : null}
      {data?.trades.length ? (
        <ul>
          {data.trades.map((trade) => {
            const place = data.places.find((entry) => entry.systemId === trade.systemId);
            const target = place?.containerIds.at(-1);
            return (
              <li key={trade.id}>
                <div>
                  <strong>{trade.partnerName}</strong>
                  <span>
                    {t("Du gibst")}: {side(trade.gives)}
                  </span>
                  <span>
                    {t("Du bekommst")}: {side(trade.receives)}
                  </span>
                  <span>
                    {states[trade.status]} · {trade.systemName}
                    {trade.status === "open"
                      ? ` · ${t("gültig bis")} ${new Date(trade.expiresAt).toLocaleTimeString(
                          language,
                          { hour: "2-digit", minute: "2-digit" },
                        )}`
                      : ""}
                  </span>
                </div>
                {trade.status === "open" && !trade.own ? (
                  <button
                    type="button"
                    disabled={busy || !target}
                    onClick={() =>
                      void perform(
                        "/api/trades/accept",
                        { tradeId: trade.id, containerId: target },
                        t("Tausch wurde abgeschlossen."),
                      )
                    }
                  >
                    {target ? t("Annehmen") : t("Annehmen nur vor Ort")}
                  </button>
                ) : null}
                {trade.status === "open" ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      void perform(
                        "/api/trades/refuse",
                        { tradeId: trade.id },
                        t("Der Vorschlag ist geschlossen."),
                      )
                    }
                  >
                    {trade.own ? t("Zurückziehen") : t("Ablehnen")}
                  </button>
                ) : null}
              </li>
            );
          })}
        </ul>
      ) : null}
      {data?.places.map((place) => (
        <div key={place.systemId}>
          <h3>{place.systemName}</h3>
          <ProposalForm
            place={place}
            containers={market.containers.filter(
              (entry) => !entry.crew && place.containerIds.includes(entry.id),
            )}
            market={market}
            busy={busy || !csrfToken}
            perform={perform}
          />
        </div>
      ))}
    </article>
  );
}

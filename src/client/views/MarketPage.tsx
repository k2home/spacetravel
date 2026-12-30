import { useState } from "react";
import { Link } from "react-router-dom";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import type { StorageContainer, StoredStack } from "./inventoryModel.js";
import { formatMoney, multiplyMoney, parseMoney } from "./marketModel.js";

type Container = StorageContainer & { name: string | null; stacks: StoredStack[] };
type Offer = {
  id: string;
  shopName: string;
  itemId: string;
  itemName: string;
  unitPriceMinorUnits: string;
  remainingQuantity: number;
  own: boolean;
};
type Station = {
  id: string;
  name: string;
  systemName: string;
  factionName: string;
  containerIds: string[];
  purchasePrices: Record<string, string>;
  offers: Offer[];
  requests: Offer[];
};
type OwnOffer = {
  id: string;
  stationId: string;
  stationName: string;
  itemName: string;
  unitPriceMinorUnits: string;
  remainingQuantity: number;
};
type Market = {
  currency: { name: string; fractionDigits: number };
  balanceMinorUnits: string;
  stations: Station[];
  containers: Container[];
  ownOffers: OwnOffer[];
  ownRequests: Array<OwnOffer & { deliveredQuantity: number }>;
  items: Array<{ id: string; name: string }>;
};
type Run = (path: string, body: Record<string, unknown>, success: string) => void;

function StackSale({
  stack,
  container,
  station,
  price,
  money,
  fractionDigits,
  saving,
  run,
}: {
  stack: StoredStack;
  container: Container;
  station: Station;
  price: string | undefined;
  money: (minorUnits: string) => string;
  fractionDigits: number;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const [requested, setQuantity] = useState(stack.quantity);
  const [ownPrice, setOwnPrice] = useState("");
  const quantity = Math.min(Math.max(1, requested), stack.quantity);
  const unitPrice = parseMoney(ownPrice, fractionDigits);
  const body = {
    stationId: station.id,
    containerId: container.id,
    stackId: stack.id,
    quantity,
  };
  return (
    <li>
      <div>
        <strong>{t(stack.name)}</strong>
        <span>
          {stack.quantity} {t("Einheiten")}, {container.name ?? t("Persönliches Inventar")}
        </span>
        <span>
          {price
            ? t("Station zahlt je Einheit") + " " + money(price)
            : t("Die Station kauft diese Ware nicht an.")}
        </span>
      </div>
      <label>
        {t("Menge")}
        <input
          type="number"
          min={1}
          max={stack.quantity}
          value={quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
        />
      </label>
      <button
        type="button"
        disabled={saving || !price}
        onClick={() => run("/api/market/station-sale", body, t("Ware wurde verkauft."))}
      >
        {t("Verkaufen")}
        {price ? " (" + money(multiplyMoney(price, quantity)) + ")" : ""}
      </button>
      <label>
        {t("Eigener Preis je Einheit")}
        <input
          inputMode="decimal"
          value={ownPrice}
          onChange={(event) => setOwnPrice(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={saving || !unitPrice}
        onClick={() =>
          run(
            "/api/market/offers",
            { ...body, unitPriceMinorUnits: unitPrice },
            t("Angebot wurde eingestellt."),
          )
        }
      >
        {t("Spielern anbieten")}
      </button>
    </li>
  );
}

function OfferPurchase({
  offer,
  containers,
  balance,
  money,
  saving,
  run,
}: {
  offer: Offer;
  containers: Container[];
  balance: string;
  money: (minorUnits: string) => string;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const [requested, setQuantity] = useState(1);
  const [containerId, setContainerId] = useState("");
  const quantity = Math.min(Math.max(1, requested), offer.remainingQuantity);
  const total = multiplyMoney(offer.unitPriceMinorUnits, quantity);
  const container = containers.find((entry) => entry.id === containerId) ?? containers.at(-1);
  return (
    <li>
      <div>
        <strong>{t(offer.itemName)}</strong>
        <span>
          {offer.remainingQuantity} {t("Einheiten")}, {t("je Einheit")}{" "}
          {money(offer.unitPriceMinorUnits)}
        </span>
        <span>
          {t("Anbieter")}: {offer.own ? t("Du") : offer.shopName}
        </span>
      </div>
      {offer.own ? null : (
        <>
          <label>
            {t("Menge")}
            <input
              type="number"
              min={1}
              max={offer.remainingQuantity}
              value={quantity}
              onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
            />
          </label>
          <label>
            {t("Ziel")}
            <select
              value={container?.id ?? ""}
              onChange={(event) => setContainerId(event.target.value)}
            >
              {containers.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name ?? t("Persönliches Inventar")}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={saving || !container || BigInt(total) > BigInt(balance)}
            onClick={() =>
              run(
                "/api/market/purchase",
                { offerId: offer.id, containerId: container?.id, quantity },
                t("Ware wurde gekauft."),
              )
            }
          >
            {t("Kaufen")} ({money(total)})
          </button>
        </>
      )}
    </li>
  );
}

function RequestDelivery({
  request,
  goods,
  money,
  saving,
  run,
}: {
  request: Offer;
  goods: Array<{ container: Container; stack: StoredStack }>;
  money: (minorUnits: string) => string;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const [requested, setQuantity] = useState(1);
  const [stackId, setStackId] = useState("");
  const matching = goods.filter(({ stack }) => stack.itemId === request.itemId);
  const source = matching.find(({ stack }) => stack.id === stackId) ?? matching[0];
  const maximum = Math.min(request.remainingQuantity, source?.stack.quantity ?? 1);
  const quantity = Math.min(Math.max(1, requested), maximum);
  return (
    <li>
      <div>
        <strong>{t(request.itemName)}</strong>
        <span>
          {request.remainingQuantity} {t("Einheiten")}, {t("je Einheit")}{" "}
          {money(request.unitPriceMinorUnits)}
        </span>
        <span>
          {t("Käufer")}: {request.own ? t("Du") : request.shopName}
        </span>
      </div>
      {request.own ? null : source ? (
        <>
          <label>
            {t("Menge")}
            <input
              type="number"
              min={1}
              max={maximum}
              value={quantity}
              onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
            />
          </label>
          <label>
            {t("Aus")}
            <select value={source.stack.id} onChange={(event) => setStackId(event.target.value)}>
              {matching.map(({ container, stack }) => (
                <option key={stack.id} value={stack.id}>
                  {container.name ?? t("Persönliches Inventar")} ({stack.quantity})
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              run(
                "/api/market/requests/fulfil",
                {
                  offerId: request.id,
                  containerId: source.container.id,
                  stackId: source.stack.id,
                  quantity,
                },
                t("Ware wurde geliefert und bezahlt."),
              )
            }
          >
            {t("Liefern")} ({money(multiplyMoney(request.unitPriceMinorUnits, quantity))})
          </button>
        </>
      ) : (
        <span>{t("Du hast diese Ware hier nicht an Bord.")}</span>
      )}
    </li>
  );
}

function RequestForm({
  station,
  items,
  balance,
  money,
  fractionDigits,
  saving,
  run,
}: {
  station: Station;
  items: Market["items"];
  balance: string;
  money: (minorUnits: string) => string;
  fractionDigits: number;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const [selected, setSelected] = useState("");
  const [requested, setQuantity] = useState(1);
  const [price, setPrice] = useState("");
  const itemId = selected || items[0]?.id;
  const quantity = Math.max(1, Math.trunc(requested));
  const unitPrice = parseMoney(price, fractionDigits);
  const total = unitPrice ? multiplyMoney(unitPrice, quantity) : null;
  return (
    <form
      className="market-request-form"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          "/api/market/requests",
          { stationId: station.id, itemId, quantity, unitPriceMinorUnits: unitPrice },
          t("Kaufgesuch wurde eingestellt."),
        );
      }}
    >
      <label>
        {t("Ware")}
        <select value={itemId} onChange={(event) => setSelected(event.target.value)}>
          {items.map((item) => (
            <option key={item.id} value={item.id}>
              {t(item.name)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Menge")}
        <input
          type="number"
          min={1}
          value={quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
        />
      </label>
      <label>
        {t("Eigener Preis je Einheit")}
        <input
          inputMode="decimal"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
        />
      </label>
      <button
        type="submit"
        disabled={saving || !itemId || total === null || BigInt(total) > BigInt(balance)}
      >
        {t("Kaufgesuch einstellen")}
        {total ? " (" + money(total) + ")" : ""}
      </button>
      <small>{t("Der Gesamtbetrag wird reserviert, bis geliefert oder zurückgezogen wird.")}</small>
    </form>
  );
}

export function MarketPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Market>("/api/market");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  // Kept after an unanswered request so that a manual retry cannot trade twice.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);

  async function execute(path: string, body: Record<string, unknown>, success: string) {
    if (!csrfToken || saving) return;
    const fingerprint = JSON.stringify([path, body]);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setSaving(true);
    setFeedback("");
    setActionError("");
    try {
      await apiRequest(path, {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: key },
      });
      setPending(null);
      setFeedback(success);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) setPending(null);
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      await reload();
      setSaving(false);
    }
  }
  const run: Run = (path, body, success) => void execute(path, body, success);
  const money = (minorUnits: string) =>
    data
      ? formatMoney(minorUnits, data.currency.fractionDigits, language) + " " + data.currency.name
      : "";

  return (
    <section className="market-page">
      <header>
        <div className="eyebrow">{t("HANDEL")}</div>
        <h1>{t("Handel und Märkte")}</h1>
        <p>{t("Handeln kannst du an Stationen, an denen eines deiner Schiffe liegt.")}</p>
      </header>
      {error ? (
        <p className="form-error" role="alert">
          {error.message}
        </p>
      ) : null}
      {actionError ? (
        <p className="form-error" role="alert">
          {actionError}
        </p>
      ) : null}
      {feedback ? (
        <p className="form-success" role="status">
          {feedback}
        </p>
      ) : null}
      {data ? (
        <>
          <p className="market-balance">
            {t("Guthaben")}: <strong>{money(data.balanceMinorUnits)}</strong>
          </p>
          {data.stations.length === 0 ? (
            <p>
              {t("Keines deiner Schiffe liegt gerade an einer Handelsstation.")}{" "}
              <Link to="/galaxy">{t("Reise planen")}</Link>
            </p>
          ) : null}
          {data.stations.map((station) => {
            const containers = data.containers.filter((entry) =>
              station.containerIds.includes(entry.id),
            );
            const goods = containers.flatMap((container) =>
              container.stacks.map((stack) => ({ container, stack })),
            );
            return (
              <article className="market-station" key={station.id}>
                <h2>{station.name}</h2>
                <p>
                  {t("Fraktion")}: <Link to="/factions">{t(station.factionName)}</Link>
                </p>
                <h3>{t("Deine Waren an dieser Station")}</h3>
                {goods.length ? (
                  <ul>
                    {goods.map(({ container, stack }) => (
                      <StackSale
                        key={stack.id}
                        stack={stack}
                        container={container}
                        station={station}
                        price={station.purchasePrices[stack.itemId]}
                        money={money}
                        fractionDigits={data.currency.fractionDigits}
                        saving={saving || !csrfToken}
                        run={run}
                      />
                    ))}
                  </ul>
                ) : (
                  <p>
                    {t("Du hast hier keine Waren an Bord.")}{" "}
                    <Link to="/ships">{t("Rohstoffe abbauen")}</Link>
                  </p>
                )}
                <h3>{t("Angebote von Spielern")}</h3>
                {station.offers.length ? (
                  <ul>
                    {station.offers.map((offer) => (
                      <OfferPurchase
                        key={offer.id}
                        offer={offer}
                        containers={containers}
                        balance={data.balanceMinorUnits}
                        money={money}
                        saving={saving || !csrfToken}
                        run={run}
                      />
                    ))}
                  </ul>
                ) : (
                  <p>{t("Zurzeit gibt es hier keine Angebote.")}</p>
                )}
                <h3>{t("Kaufgesuche von Spielern")}</h3>
                {station.requests.length ? (
                  <ul>
                    {station.requests.map((request) => (
                      <RequestDelivery
                        key={request.id}
                        request={request}
                        goods={goods}
                        money={money}
                        saving={saving || !csrfToken}
                        run={run}
                      />
                    ))}
                  </ul>
                ) : (
                  <p>{t("Zurzeit sucht hier niemand Ware.")}</p>
                )}
                <RequestForm
                  station={station}
                  items={data.items}
                  balance={data.balanceMinorUnits}
                  money={money}
                  fractionDigits={data.currency.fractionDigits}
                  saving={saving || !csrfToken}
                  run={run}
                />
              </article>
            );
          })}
          <article className="market-station">
            <h2>{t("Deine offenen Angebote")}</h2>
            {data.ownOffers.length ? (
              <ul>
                {data.ownOffers.map((offer) => {
                  const target = data.stations
                    .find((station) => station.id === offer.stationId)
                    ?.containerIds.at(-1);
                  return (
                    <li key={offer.id}>
                      <div>
                        <strong>{t(offer.itemName)}</strong>
                        <span>
                          {offer.remainingQuantity} {t("Einheiten")}, {t("je Einheit")}{" "}
                          {money(offer.unitPriceMinorUnits)}
                        </span>
                        <span>{offer.stationName}</span>
                      </div>
                      <button
                        type="button"
                        disabled={saving || !csrfToken || !target}
                        onClick={() =>
                          run(
                            "/api/market/offers/cancel",
                            { offerId: offer.id, containerId: target },
                            t("Angebot wurde zurückgezogen."),
                          )
                        }
                      >
                        {target ? t("Zurückziehen") : t("Zurückziehen nur vor Ort")}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p>{t("Du hast keine offenen Angebote.")}</p>
            )}
          </article>
          {data.ownRequests.length ? (
            <article className="market-station">
              <h2>{t("Deine Kaufgesuche")}</h2>
              <ul>
                {data.ownRequests.map((request) => {
                  const target = data.stations
                    .find((station) => station.id === request.stationId)
                    ?.containerIds.at(-1);
                  return (
                    <li key={request.id}>
                      <div>
                        <strong>{t(request.itemName)}</strong>
                        <span>
                          {t("Noch gesucht")}: {request.remainingQuantity}, {t("je Einheit")}{" "}
                          {money(request.unitPriceMinorUnits)}
                        </span>
                        <span>
                          {t("Zur Abholung bereit")}: {request.deliveredQuantity},{" "}
                          {request.stationName}
                        </span>
                      </div>
                      {request.deliveredQuantity > 0 ? (
                        <button
                          type="button"
                          disabled={saving || !csrfToken || !target}
                          onClick={() =>
                            run(
                              "/api/market/requests/collect",
                              {
                                offerId: request.id,
                                containerId: target,
                                quantity: request.deliveredQuantity,
                              },
                              t("Ware wurde abgeholt."),
                            )
                          }
                        >
                          {target ? t("Abholen") : t("Abholen nur vor Ort")}
                        </button>
                      ) : null}
                      {request.remainingQuantity > 0 ? (
                        <button
                          type="button"
                          disabled={saving || !csrfToken}
                          onClick={() =>
                            run(
                              "/api/market/requests/cancel",
                              { offerId: request.id },
                              t("Kaufgesuch wurde zurückgezogen."),
                            )
                          }
                        >
                          {t("Zurückziehen")}
                        </button>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </article>
          ) : null}
        </>
      ) : error ? null : (
        <p role="status">{t("Markt wird geladen …")}</p>
      )}
    </section>
  );
}

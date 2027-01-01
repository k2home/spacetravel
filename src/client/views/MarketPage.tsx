import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { marketPrice } from "../../shared/pricing.js";
import { fillIn, useGameRules } from "../api/gameRules.js";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { CargoSale } from "./CargoSale.js";
import { DirectTrades } from "./DirectTrades.js";
import type { StoredStack } from "./inventoryModel.js";
import {
  containerLabel,
  formatMoney,
  multiplyMoney,
  parseMoney,
  profitOf,
  profitText,
  purse,
  type Container,
  type Market,
  type Offer,
  type Run,
  type Station,
} from "./marketModel.js";
import { OwnShops } from "./OwnShops.js";
import { PriceHistory } from "./PriceHistory.js";
import { PriceField } from "./PriceField.js";
import { RegionGoods, RegionState } from "./RegionalMarket.js";
import { RemoteMarket } from "./RemoteMarket.js";
import { RequestForm } from "./RequestForm.js";
import { TradeBook } from "./TradeBook.js";

function StackSale({
  stack,
  container,
  station,
  others,
  crew,
  costs,
  money,
  fractionDigits,
  saving,
  run,
}: {
  stack: StoredStack;
  container: Container;
  station: Station;
  /** Other storages here that can take the goods. */
  others: Container[];
  crew: Market["crew"];
  costs: Market["costs"];
  money: (minorUnits: string) => string;
  fractionDigits: number;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const rules = useGameRules();
  const [requested, setQuantity] = useState(stack.quantity);
  const [ownPrice, setOwnPrice] = useState("");
  const [targetId, setTargetId] = useState("");
  const target = others.find((entry) => entry.id === targetId) ?? others[0];
  const maySell = !container.crew || crew?.mayTrade === true;
  const mayOffer = !container.crew || crew?.mayManageOffers === true;
  const quantity = Math.min(Math.max(1, requested), stack.quantity);
  const unitPrice = parseMoney(ownPrice, fractionDigits);
  const good = station.region?.goods.find((entry) => entry.itemId === stack.itemId);
  const price = good
    ? marketPrice(good.purchaseBase, good.stock + quantity, good.target, rules?.priceLimits)
    : undefined;
  const cost = costs[container.crew ? "crew" : "player"][stack.itemId];
  const profit = price ? profitOf(cost, quantity, multiplyMoney(price, quantity)) : null;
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
          {stack.quantity} {t("Einheiten")}, {containerLabel(container, t)}
        </span>
        <span>
          {price
            ? t("Station zahlt je Einheit") + " " + money(price)
            : t("Die Station kauft diese Ware nicht an.")}
          {profit === null ? "" : ` · ${profitText(profit, money, t)}`}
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
        disabled={saving || !price || !maySell}
        onClick={() =>
          run(
            "/api/market/station-sale",
            { ...body, expectedUnitPrice: price },
            t("Ware wurde verkauft."),
          )
        }
      >
        {t("Verkaufen")}
        {price ? " (" + money(multiplyMoney(price, quantity)) + ")" : ""}
      </button>
      <PriceField
        value={ownPrice}
        onChange={setOwnPrice}
        suggestion={station.suggestions[stack.itemId]}
        fractionDigits={fractionDigits}
      />
      <button
        type="button"
        disabled={saving || !unitPrice || !mayOffer}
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
      {target ? (
        <>
          <label>
            {t("Umlagern nach")}
            <select value={target.id} onChange={(event) => setTargetId(event.target.value)}>
              {others.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {containerLabel(entry, t)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={saving}
            onClick={() =>
              run(
                "/api/market/storage/move",
                {
                  stationId: station.id,
                  sourceId: container.id,
                  targetId: target.id,
                  stackId: stack.id,
                  quantity,
                },
                t("Ware wurde umgelagert."),
              )
            }
          >
            {t("Umlagern")}
          </button>
        </>
      ) : null}
    </li>
  );
}

function OfferPurchase({
  offer,
  containers: storages,
  market,
  money,
  saving,
  run,
}: {
  offer: Offer;
  containers: Container[];
  market: Market;
  money: (minorUnits: string) => string;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const [requested, setQuantity] = useState(1);
  const [containerId, setContainerId] = useState("");
  const quantity = Math.min(Math.max(1, requested), offer.remainingQuantity);
  const total = multiplyMoney(offer.unitPriceMinorUnits, quantity);
  // The crew does not buy from itself.
  const containers = storages.filter((entry) => !(offer.crew && entry.crew));
  // Who sets the prices of the crew does not trade with it.
  const closed = offer.own || (offer.crew && market.crew?.mayManageOffers === true);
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
          {offer.crew ? ` (${t("Crew")})` : ""}
        </span>
      </div>
      {closed ? null : (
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
                  {containerLabel(entry, t)}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            disabled={saving || !container || BigInt(total) > BigInt(purse(market, container))}
            onClick={() =>
              run(
                "/api/market/purchase",
                {
                  offerId: offer.id,
                  containerId: container?.id,
                  quantity,
                  expectedUnitPrice: offer.unitPriceMinorUnits,
                },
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
  closed,
  goods,
  money,
  saving,
  run,
}: {
  request: Offer;
  /** Own requests, and those of the crew for members who set its prices. */
  closed: boolean;
  goods: Array<{ container: Container; stack: StoredStack }>;
  money: (minorUnits: string) => string;
  saving: boolean;
  run: Run;
}) {
  const t = useTranslation();
  const [requested, setQuantity] = useState(1);
  const [stackId, setStackId] = useState("");
  const matching = goods.filter(
    ({ container, stack }) => stack.itemId === request.itemId && !(request.crew && container.crew),
  );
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
          {request.crew ? ` (${t("Crew")})` : ""}
        </span>
      </div>
      {closed ? null : source ? (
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
                  {containerLabel(container, t)} ({stack.quantity})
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

export function MarketPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Market>("/api/market");
  useLiveReload(["events"], reload, 30_000);
  const [searchParams] = useSearchParams();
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

  if (searchParams.get("systemId")) return <RemoteMarket query={searchParams} />;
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
            {data.crew ? (
              <>
                {" · "}
                {t("Crew-Kasse")}: <strong>{money(data.crew.balanceMinorUnits)}</strong>
              </>
            ) : null}
          </p>
          {data.containers.some((entry) => entry.crew) ? (
            <p>
              {t(
                "Waren in Crew-Schiffen gehören der Crew. Käufe und Verkäufe laufen über die Crew-Kasse und brauchen das passende Recht.",
              )}
            </p>
          ) : null}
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
                  {" · "}
                  {t("Gebühr auf deine Verkäufe an Spieler")}: {station.feeBasisPoints / 100} %
                </p>
                <p>
                  {station.kind ? (
                    <>
                      <strong>{t(station.kind.name)}:</strong>{" "}
                      {station.kind.advantages
                        .map((entry) => fillIn(t(entry.text), entry))
                        .join(", ")}
                    </>
                  ) : (
                    t("Markt einer Basis. Hier handeln nur Spieler und Crews miteinander.")
                  )}
                </p>
                {station.storageOpeningMinorUnits ? (
                  <p>
                    {t(
                      "Mit einem eigenen Lager verwaltest du deinen Shop hier auch aus der Ferne.",
                    )}{" "}
                    <button
                      type="button"
                      disabled={
                        saving ||
                        !csrfToken ||
                        BigInt(station.storageOpeningMinorUnits) > BigInt(data.balanceMinorUnits)
                      }
                      onClick={() =>
                        run(
                          "/api/market/storage/open",
                          { stationId: station.id },
                          t("Lager wurde eröffnet."),
                        )
                      }
                    >
                      {t("Lager eröffnen")} ({money(station.storageOpeningMinorUnits)})
                    </button>
                  </p>
                ) : null}
                {station.region ? (
                  <>
                    <h3>{t("Regionaler Markt")}</h3>
                    <RegionState region={station.region} />
                    <RegionGoods
                      region={station.region}
                      items={data.items}
                      money={money}
                      trade={{
                        stationId: station.id,
                        containers,
                        balanceOf: (container) => purse(data, container),
                        money,
                        fractionDigits: data.currency.fractionDigits,
                        saving: saving || !csrfToken,
                        run,
                      }}
                    />
                    <PriceHistory stationId={station.id} items={data.items} money={money} />
                  </>
                ) : null}
                <h3>{t("Deine Waren an dieser Station")}</h3>
                {station.region ? (
                  <CargoSale
                    stationId={station.id}
                    region={station.region}
                    goods={goods}
                    costs={data.costs.player}
                    money={money}
                    saving={saving || !csrfToken}
                    run={run}
                  />
                ) : null}
                {goods.length ? (
                  <ul>
                    {goods.map(({ container, stack }) => (
                      <StackSale
                        key={stack.id}
                        stack={stack}
                        container={container}
                        station={station}
                        others={containers.filter((entry) => entry.id !== container.id)}
                        crew={data.crew}
                        costs={data.costs}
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
                        market={data}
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
                        closed={
                          request.own || (request.crew && data.crew?.mayManageOffers === true)
                        }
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
                  stationId={station.id}
                  suggestions={station.suggestions}
                  items={data.items}
                  balance={data.balanceMinorUnits}
                  crew={data.crew}
                  money={money}
                  fractionDigits={data.currency.fractionDigits}
                  saving={saving || !csrfToken}
                  run={run}
                />
              </article>
            );
          })}
          <OwnShops
            market={data}
            money={money}
            fractionDigits={data.currency.fractionDigits}
            saving={saving || !csrfToken}
            run={run}
          />
          <TradeBook money={money} />
          <DirectTrades market={data} money={money} onTraded={reload} />
        </>
      ) : error ? null : (
        <p role="status">{t("Markt wird geladen …")}</p>
      )}
    </section>
  );
}

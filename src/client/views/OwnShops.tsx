import { useState } from "react";
import { useTranslation } from "../preferences/PreferencesProvider.js";
import {
  cargoUnits,
  parseMoney,
  type Container,
  type Market,
  type MarketTools,
  type OwnOffer,
  type Shop,
} from "./marketModel.js";
import { PriceField } from "./PriceField.js";
import { RequestForm } from "./RequestForm.js";

function StoredGoods({
  shop,
  container,
  stack,
  fractionDigits,
  saving,
  run,
}: { shop: Shop; container: Container; stack: Container["stacks"][number] } & MarketTools) {
  const t = useTranslation();
  const [requested, setQuantity] = useState(stack.quantity);
  const [price, setPrice] = useState("");
  const quantity = Math.min(Math.max(1, requested), stack.quantity);
  const unitPrice = parseMoney(price, fractionDigits);
  return (
    <li>
      <div>
        <strong>{t(stack.name)}</strong>
        <span>
          {stack.quantity} {t("Einheiten")}, {t("Stationslager")}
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
      <PriceField
        value={price}
        onChange={setPrice}
        suggestion={shop.suggestions[stack.itemId]}
        fractionDigits={fractionDigits}
      />
      <button
        type="button"
        disabled={saving || !unitPrice}
        onClick={() =>
          run(
            "/api/market/offers",
            {
              stationId: shop.stationId,
              containerId: container.id,
              stackId: stack.id,
              quantity,
              unitPriceMinorUnits: unitPrice,
            },
            t("Angebot wurde eingestellt."),
          )
        }
      >
        {t("Spielern anbieten")}
      </button>
    </li>
  );
}

function OpenOffer({
  offer,
  target,
  money,
  fractionDigits,
  saving,
  run,
}: { offer: OwnOffer; target: string | undefined } & MarketTools) {
  const t = useTranslation();
  const [price, setPrice] = useState("");
  const unitPrice = parseMoney(price, fractionDigits);
  return (
    <li>
      <div>
        <strong>{t(offer.itemName)}</strong>
        <span>
          {offer.remainingQuantity} {t("Einheiten")}, {t("je Einheit")}{" "}
          {money(offer.unitPriceMinorUnits)}
        </span>
      </div>
      <label>
        {t("Neuer Preis")}
        <input
          inputMode="decimal"
          value={price}
          onChange={(event) => setPrice(event.target.value)}
        />
      </label>
      <button
        type="button"
        disabled={saving || !unitPrice}
        onClick={() =>
          run(
            "/api/market/offers/price",
            { offerId: offer.id, unitPriceMinorUnits: unitPrice },
            t("Preis wurde geändert."),
          )
        }
      >
        {t("Preis ändern")}
      </button>
      <button
        type="button"
        disabled={saving || !target}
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
}

function OpenRequest({
  request,
  target,
  money,
  saving,
  run,
}: { request: Market["ownRequests"][number]; target: string | undefined } & MarketTools) {
  const t = useTranslation();
  return (
    <li>
      <div>
        <strong>{t(request.itemName)}</strong>
        <span>
          {t("Noch gesucht")}: {request.remainingQuantity}, {t("je Einheit")}{" "}
          {money(request.unitPriceMinorUnits)}
        </span>
        <span>
          {t("Zur Abholung bereit")}: {request.deliveredQuantity}
        </span>
      </div>
      {request.deliveredQuantity > 0 ? (
        <button
          type="button"
          disabled={saving || !target}
          onClick={() =>
            run(
              "/api/market/requests/collect",
              { offerId: request.id, containerId: target, quantity: request.deliveredQuantity },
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
          disabled={saving}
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
}

function OwnShop({ shop, market, ...tools }: { shop: Shop; market: Market } & MarketTools) {
  const t = useTranslation();
  const { money, run } = tools;
  const saving = tools.saving || (shop.crew && !market.crew?.mayManageOffers);
  const [name, setName] = useState(shop.name);
  const store = market.containers.find((entry) => entry.id === shop.storage?.containerId);
  const offers = market.ownOffers.filter((offer) => offer.shopId === shop.id);
  const requests = market.ownRequests.filter((offer) => offer.shopId === shop.id);
  // An own storage makes every action possible from afar.
  const target =
    store?.id ??
    market.stations
      .find((station) => station.id === shop.stationId)
      ?.containerIds.filter(
        (id) => market.containers.find((entry) => entry.id === id)?.crew === shop.crew,
      )
      .at(-1);
  const space = store ? cargoUnits(store) : null;
  const expansion = shop.storage?.expansionMinorUnits;
  return (
    <details className="own-shop">
      <summary>
        <strong>
          {shop.name}
          {shop.crew ? ` (${t("Crew")})` : ""}
        </strong>
        <span>
          {shop.stationName} ·{" "}
          {shop.docked
            ? t("Schiff vor Ort")
            : shop.distance === null
              ? t("Alle Schiffe unterwegs")
              : t("Entfernung") + " " + shop.distance.toLocaleString() + " LE"}
          {" · "}
          {t("Angebote")}: {offers.length} · {t("Kaufgesuche")}: {requests.length}
        </span>
      </summary>
      <form
        className="market-request-form"
        onSubmit={(event) => {
          event.preventDefault();
          run("/api/market/shops/rename", { shopId: shop.id, name }, t("Shop wurde umbenannt."));
        }}
      >
        <label>
          {t("Name des Shops")}
          <input
            className="shop-name"
            maxLength={64}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        <button type="submit" disabled={saving || !name.trim() || name.trim() === shop.name}>
          {t("Umbenennen")}
        </button>
      </form>
      {shop.storage && store && space ? (
        <>
          <h3>{t("Stationslager")}</h3>
          <p>
            {space.used} / {space.capacity} {t("Frachteinheiten belegt")}{" "}
            {expansion ? (
              <button
                type="button"
                disabled={saving || BigInt(expansion) > BigInt(market.balanceMinorUnits)}
                onClick={() =>
                  run(
                    "/api/market/storage/expand",
                    { stationId: shop.stationId, expansions: shop.storage!.expansions },
                    t("Lager wurde erweitert."),
                  )
                }
              >
                {t("Lager erweitern")} ({money(expansion)})
              </button>
            ) : null}
          </p>
          {store.stacks.length ? (
            <ul>
              {store.stacks.map((stack) => (
                <StoredGoods
                  key={stack.id}
                  shop={shop}
                  container={store}
                  stack={stack}
                  {...tools}
                />
              ))}
            </ul>
          ) : (
            <p>{t("Das Lager ist leer.")}</p>
          )}
        </>
      ) : (
        <p>
          {shop.crew
            ? t("Waren der Crew nimmst du hier nur mit einem Crew-Schiff vor Ort an Bord.")
            : t("Ohne eigenes Lager verwaltest du diesen Shop nur vor Ort.")}
        </p>
      )}
      <h3>{t("Deine offenen Angebote")}</h3>
      {offers.length ? (
        <ul>
          {offers.map((offer) => (
            <OpenOffer key={offer.id} offer={offer} target={target} {...tools} saving={saving} />
          ))}
        </ul>
      ) : (
        <p>{t("Du hast keine offenen Angebote.")}</p>
      )}
      {requests.length ? (
        <>
          <h3>{t("Deine Kaufgesuche")}</h3>
          <ul>
            {requests.map((request) => (
              <OpenRequest
                key={request.id}
                request={request}
                target={target}
                {...tools}
                saving={saving}
              />
            ))}
          </ul>
        </>
      ) : null}
      {shop.storage && !shop.docked ? (
        <RequestForm
          stationId={shop.stationId}
          suggestions={shop.suggestions}
          items={market.items}
          balance={market.balanceMinorUnits}
          {...tools}
        />
      ) : null}
    </details>
  );
}

/** All shops of the player in one place. */
export function OwnShops({ market, ...tools }: { market: Market } & MarketTools) {
  const t = useTranslation();
  return (
    <article className="market-station">
      <h2>{t("Deine Shops")}</h2>
      {market.shops.length ? (
        market.shops.map((shop) => <OwnShop key={shop.id} shop={shop} market={market} {...tools} />)
      ) : (
        <p>
          {t(
            "Ein Shop entsteht mit deinem ersten Angebot, Kaufgesuch oder Lager an einer Station.",
          )}
        </p>
      )}
    </article>
  );
}

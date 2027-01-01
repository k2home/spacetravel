import { useState } from "react";
import type { ApiResponses } from "../../shared/contracts.js";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import {
  containerLabel,
  formatMoney,
  parseMoney,
  type Container,
  type Market,
} from "./marketModel.js";

type Contracts = ApiResponses["/api/market/contracts"];
type Contract = Contracts["open"][number];
type Money = (minorUnits: string) => string;
type Send = (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;

/** Storages of the player at a system. The ones of the crew stay out of private transports. */
const storagesAt = (market: Market | null | undefined, systemName: string): Container[] => {
  const ids = (market?.stations ?? [])
    .filter((station) => station.systemName === systemName)
    .flatMap((station) => station.containerIds);
  return (market?.containers ?? []).filter((entry) => ids.includes(entry.id) && !entry.crew);
};

function Details({ contract, money }: { contract: Contract; money: Money }) {
  const t = useTranslation();
  const { language } = usePreferences();
  return (
    <>
      <strong>
        {contract.quantity} × {t(contract.itemName)}
      </strong>
      <span>
        {contract.origin.name} → {contract.target.name},{" "}
        {contract.distance.toLocaleString(language)} {t("LE")}
      </span>
      <span>
        {t("Lohn")}: {money(contract.rewardMinorUnits)} · {t("Pfand")}:{" "}
        {money(contract.depositMinorUnits)} · {contract.cargoUnits} {t("Frachteinheiten")}
      </span>
    </>
  );
}

/** Chooses a storage and sends the command with it. */
function StorageAction({
  containers,
  label,
  empty,
  disabled,
  onChoose,
}: {
  containers: Container[];
  label: string;
  empty: string;
  disabled: boolean;
  onChoose: (containerId: string) => void;
}) {
  const t = useTranslation();
  const [chosen, setChosen] = useState("");
  const container = containers.find((entry) => entry.id === chosen) ?? containers[0];
  if (!container) return <small>{empty}</small>;
  return (
    <>
      {containers.length > 1 ? (
        <label>
          {t("Laderaum")}
          <select value={container.id} onChange={(event) => setChosen(event.target.value)}>
            {containers.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {containerLabel(entry, t)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <button type="button" disabled={disabled} onClick={() => onChoose(container.id)}>
        {label}
      </button>
    </>
  );
}

function NewContract({
  contracts,
  market,
  busy,
  send,
}: {
  contracts: Contracts;
  market: Market;
  busy: boolean;
  send: Send;
}) {
  const t = useTranslation();
  const stations = market.stations.filter((station) => station.operatorType === "npc");
  const goods = stations.flatMap((station) =>
    market.containers
      .filter((container) => station.containerIds.includes(container.id) && !container.crew)
      .flatMap((container) =>
        [...new Set(container.stacks.map((stack) => stack.itemId))]
          .filter((itemId) => !/^(mission|contract)\./.test(itemId))
          .map((itemId) => {
            const stacks = container.stacks.filter((stack) => stack.itemId === itemId);
            return {
              key: container.id + itemId,
              station,
              container,
              itemId,
              name: stacks[0]!.name,
              quantity: stacks.reduce((sum, stack) => sum + stack.quantity, 0),
            };
          }),
      ),
  );
  const [chosen, setChosen] = useState("");
  const [targetId, setTargetId] = useState("");
  const [requested, setQuantity] = useState(1);
  const [reward, setReward] = useState("");
  const [deposit, setDeposit] = useState("");
  const [days, setDays] = useState(Math.min(3, contracts.maxDays));
  const good = goods.find((entry) => entry.key === chosen) ?? goods[0];
  if (!good) {
    return (
      <p>{t("Zum Versenden muss Ware an einer Station bereitliegen, bei der du gerade bist.")}</p>
    );
  }
  const targets = contracts.destinations.filter((entry) => entry.stationId !== good.station.id);
  const target = targets.find((entry) => entry.stationId === targetId) ?? targets[0];
  if (!target)
    return <p>{t("Besuche zuerst eine weitere Station. Dorthin kannst du dann Ware schicken.")}</p>;
  const digits = market.currency.fractionDigits;
  const quantity = Math.min(Math.max(1, Math.trunc(requested)), good.quantity);
  const rewardUnits = parseMoney(reward, digits);
  const depositUnits = /^0*([.,]0*)?$/.test(deposit.trim()) ? "0" : parseMoney(deposit, digits);
  return (
    <form
      className="market-request-form"
      onSubmit={(event) => {
        event.preventDefault();
        void send(
          "",
          {
            stationId: good.station.id,
            containerId: good.container.id,
            itemId: good.itemId,
            quantity,
            targetId: target.stationId,
            rewardMinorUnits: rewardUnits,
            depositMinorUnits: depositUnits,
            days,
          },
          t("Der Transport ist ausgeschrieben."),
        ).then((sent) => {
          if (sent) setReward("");
        });
      }}
    >
      <label>
        {t("Ware")}
        <select value={good.key} onChange={(event) => setChosen(event.target.value)}>
          {goods.map((entry) => (
            <option key={entry.key} value={entry.key}>
              {t(entry.name)} ({entry.quantity}), {containerLabel(entry.container, t)}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Menge")}
        <input
          type="number"
          min={1}
          max={good.quantity}
          value={quantity}
          onChange={(event) => setQuantity(event.target.valueAsNumber || 1)}
        />
      </label>
      <label>
        {t("Ziel")}
        <select value={target.stationId} onChange={(event) => setTargetId(event.target.value)}>
          {targets.map((entry) => (
            <option key={entry.stationId} value={entry.stationId}>
              {entry.stationName}
            </option>
          ))}
        </select>
      </label>
      <label>
        {t("Lohn")}
        <input
          inputMode="decimal"
          required
          value={reward}
          onChange={(event) => setReward(event.target.value)}
        />
      </label>
      <label>
        {t("Pfand")}
        <input
          inputMode="decimal"
          placeholder="0"
          value={deposit}
          onChange={(event) => setDeposit(event.target.value)}
        />
      </label>
      <label>
        {t("Frist in Tagen")}
        <input
          type="number"
          min={1}
          max={contracts.maxDays}
          value={days}
          onChange={(event) =>
            setDays(Math.min(contracts.maxDays, Math.max(1, event.target.valueAsNumber || 1)))
          }
        />
      </label>
      <button
        type="submit"
        disabled={
          busy ||
          !rewardUnits ||
          depositUnits === null ||
          BigInt(rewardUnits) > BigInt(market.balanceMinorUnits)
        }
      >
        {t("Transport ausschreiben")}
      </button>
      <small>
        {t(
          "Ware und Lohn verwahrt die Station. Der Bote hinterlegt das Pfand und bekommt es bei der Lieferung zurück. Geht die Fracht verloren, gehört es dir.",
        )}
      </small>
    </form>
  );
}

/** Goods that players send with the ships of others. */
export function TransportContracts() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Contracts>("/api/market/contracts");
  const { data: market, reload: reloadMarket } = useApiResource<Market>("/api/market");
  useLiveReload(["events"], reload, 60_000);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  // Kept after an unanswered request so that a retry cannot send the goods twice.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const money: Money = (minorUnits) =>
    data
      ? `${formatMoney(minorUnits, data.currency.fractionDigits, language)} ${data.currency.name}`
      : "";
  const send: Send = async (action, body, success) => {
    if (!csrfToken || busy) return false;
    const fingerprint = JSON.stringify([action, body]);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setBusy(true);
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/market/contracts" + action, {
        method: "POST",
        csrfToken,
        body: { ...body, idempotencyKey: key },
      });
      setPending(null);
      setFeedback(success);
      return true;
    } catch (cause) {
      if (cause instanceof ApiError && cause.status >= 400 && cause.status < 500) setPending(null);
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      await Promise.all([reload(), reloadMarket()]);
      setBusy(false);
    }
  };
  const disabled = busy || !csrfToken;
  const due = (contract: Contract) =>
    contract.dueAt
      ? new Date(contract.dueAt).toLocaleString(language, {
          dateStyle: "short",
          timeStyle: "short",
        })
      : "";
  const states: Record<Contract["status"], string> = {
    open: t("Wartet auf einen Boten"),
    accepted: t("Unterwegs"),
    delivered: t("Angekommen"),
    collected: t("Abgeschlossen"),
    cancelled: t("Zurückgenommen"),
    lost: t("Verloren"),
  };
  return (
    <article className="market-station transport-contracts">
      <h2>{t("Transporte für Mitspieler")}</h2>
      <p>
        {t(
          "Schicke Ware mit dem Schiff eines anderen Spielers oder verdiene dir den Lohn als Bote. Bezahlt wird erst bei der Lieferung.",
        )}
      </p>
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
      {data ? (
        <>
          {data.carried.length ? (
            <>
              <h3>{t("Deine Botengänge")}</h3>
              <ul>
                {data.carried.map((contract) => (
                  <li key={contract.id}>
                    <div>
                      <Details contract={contract} money={money} />
                      <small>
                        {contract.status === "accepted"
                          ? `${contract.overdue ? t("Überfällig seit") : t("Liefern bis")} ${due(contract)}`
                          : contract.status === "lost"
                            ? states.lost
                            : t("Abgeschlossen")}
                      </small>
                    </div>
                    {contract.status === "accepted" ? (
                      <>
                        <button
                          type="button"
                          disabled={disabled || !contract.atTarget}
                          onClick={() =>
                            void send(
                              "/deliver",
                              { contractId: contract.id },
                              t("Geliefert. Lohn und Pfand sind gutgeschrieben."),
                            )
                          }
                        >
                          {t("Abliefern")}
                        </button>
                        {contract.atOrigin ? (
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() =>
                              void send(
                                "/return",
                                { contractId: contract.id },
                                t("Die Fracht ist zurückgegeben, das Pfand gehört wieder dir."),
                              )
                            }
                          >
                            {t("Zurückgeben")}
                          </button>
                        ) : (
                          <LostButton disabled={disabled} contract={contract} send={send} />
                        )}
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {data.sent.length ? (
            <>
              <h3>{t("Deine Sendungen")}</h3>
              <ul>
                {data.sent.map((contract) => (
                  <li key={contract.id}>
                    <div>
                      <Details contract={contract} money={money} />
                      <small>
                        {states[contract.status]}
                        {contract.courierName ? ` · ${t("Bote")}: ${contract.courierName}` : ""}
                        {contract.status === "accepted"
                          ? ` · ${contract.overdue ? t("Überfällig seit") : t("Liefern bis")} ${due(contract)}`
                          : ""}
                      </small>
                    </div>
                    {contract.status === "open" ? (
                      <StorageAction
                        containers={storagesAt(market, contract.origin.name)}
                        label={t("Zurücknehmen")}
                        empty={t("Zurücknehmen kannst du die Ware an der Startstation.")}
                        disabled={disabled}
                        onChoose={(containerId) =>
                          void send(
                            "/collect",
                            { contractId: contract.id, containerId },
                            t("Ware und Lohn sind wieder bei dir."),
                          )
                        }
                      />
                    ) : contract.status === "delivered" ? (
                      <StorageAction
                        containers={storagesAt(market, contract.target.name)}
                        label={t("Abholen")}
                        empty={t("Die Ware wartet an der Zielstation auf dich.")}
                        disabled={disabled}
                        onChoose={(containerId) =>
                          void send(
                            "/collect",
                            { contractId: contract.id, containerId },
                            t("Ware wurde abgeholt."),
                          )
                        }
                      />
                    ) : contract.overdue ? (
                      <LostButton disabled={disabled} contract={contract} send={send} />
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          <h3>{t("Boten gesucht")}</h3>
          {data.open.length ? (
            <ul>
              {data.open.map((contract) => (
                <li key={contract.id}>
                  <div>
                    <Details contract={contract} money={money} />
                    <small>
                      {t("Von")} {contract.senderName} · {t("Frist")}: {contract.days} {t("Tage")}
                      {contract.approach
                        ? ` · ${t("Anflug")}: ${contract.approach.toLocaleString(language)} ${t("LE")}`
                        : ""}
                    </small>
                  </div>
                  <StorageAction
                    containers={storagesAt(market, contract.origin.name).filter(
                      (entry) => entry.ownerType === "ship",
                    )}
                    label={t("Annehmen")}
                    empty={t("Annehmen kannst du den Transport an der Startstation.")}
                    disabled={disabled}
                    onChoose={(containerId) =>
                      void send(
                        "/accept",
                        { contractId: contract.id, containerId },
                        t("Die versiegelte Fracht ist an Bord."),
                      )
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("Zurzeit sucht niemand einen Boten.")}</p>
          )}
          {market ? (
            <details>
              <summary>{t("Ware verschicken")}</summary>
              <NewContract contracts={data} market={market} busy={disabled} send={send} />
            </details>
          ) : null}
        </>
      ) : error ? null : (
        <p role="status">{t("Transporte werden geladen …")}</p>
      )}
    </article>
  );
}

/** Asks once more, because the goods and the deposit of the courier are gone afterwards. */
function LostButton({
  contract,
  disabled,
  send,
}: {
  contract: Contract;
  disabled: boolean;
  send: Send;
}) {
  const t = useTranslation();
  const [asked, setAsked] = useState(false);
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => {
          if (!asked) return setAsked(true);
          void send("/lost", { contractId: contract.id }, t("Der Transport ist beendet."));
        }}
      >
        {asked ? t("Wirklich als verloren melden") : t("Als verloren melden")}
      </button>
      {asked ? <small>{t("Das Pfand geht an den Absender, die Ware ist weg.")}</small> : null}
    </>
  );
}

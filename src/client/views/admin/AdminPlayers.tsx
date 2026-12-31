import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useApiResource } from "../../api/useApiResource.js";
import { useAuth } from "../../auth/AuthProvider.js";
import { useTranslation } from "../../preferences/PreferencesProvider.js";
import { parseMoney } from "../marketModel.js";
import { AuditList } from "./AdminAudit.js";
import {
  accountStates,
  LoadState,
  Notice,
  ReasonForm,
  roles,
  SearchForm,
  useAdminAction,
  useFormats,
} from "./tools.js";
import { Transactions, type Economy } from "./AdminEconomy.js";

type Role = (typeof roles)[number];
type State = (typeof accountStates)[number];
type Found = {
  id: string;
  playerName: string;
  status: State;
  roles: Role[];
  openReports: number;
};
type Details = Omit<Found, "openReports"> & {
  createdAt: string;
  lastSeenAt: string | null;
  twoFactorEnabled: boolean;
  deletionDueAt: string | null;
  crewName: string | null;
  ships: number;
  balanceMinorUnits: string;
};

export function AdminPlayers() {
  const t = useTranslation();
  const { account } = useAuth();
  const isAdmin = account!.roles.includes("admin");
  const [params, setParams] = useSearchParams();
  const selected = params.get("player");
  const [search, setSearch] = useState("");
  const { data, loading, error, reload } = useApiResource<{ players: Found[] }>(
    "/api/admin/players?search=" + encodeURIComponent(search),
  );
  return (
    <>
      <article className="market-station">
        <h2>{t("Spieler suchen")}</h2>
        <SearchForm
          label={isAdmin ? t("Name oder vollständige E-Mail-Adresse") : t("Name")}
          onSearch={setSearch}
        />
        <LoadState loading={loading && !data} error={error} />
        {data?.players.length === 0 ? <p>{t("Kein Spieler gefunden.")}</p> : null}
        <ul>
          {data?.players.map((player) => (
            <li key={player.id}>
              <div>
                <strong>{player.playerName}</strong>
                <small>
                  {player.roles.map((role) => t(role)).join(", ")} · {t(player.status)}
                  {player.openReports ? ` · ${t("Offene Meldungen")}: ${player.openReports}` : ""}
                </small>
              </div>
              <button
                type="button"
                aria-pressed={selected === player.id}
                onClick={() => setParams({ tab: "players", player: player.id })}
              >
                {t("Ansehen")}
              </button>
            </li>
          ))}
        </ul>
      </article>
      {selected ? (
        <PlayerDetails key={selected} id={selected} isAdmin={isAdmin} onChange={reload} />
      ) : null}
    </>
  );
}

function PlayerDetails({
  id,
  isAdmin,
  onChange,
}: {
  id: string;
  isAdmin: boolean;
  onChange: () => Promise<void>;
}) {
  const t = useTranslation();
  const { account } = useAuth();
  const { date, money } = useFormats();
  const player = useApiResource<Details>("/api/admin/player?id=" + encodeURIComponent(id));
  const economy = useApiResource<Economy>(
    isAdmin ? "/api/admin/economy?playerId=" + encodeURIComponent(id) : null,
  );
  const [version, setVersion] = useState(0);
  const { busy, notice, send } = useAdminAction(async () => {
    setVersion((value) => value + 1);
    await Promise.all([player.reload(), economy.reload(), onChange()]);
  });
  const [status, setStatus] = useState<State>("suspended");
  const [role, setRole] = useState<Role>("player");
  const [amount, setAmount] = useState("");
  const [direction, setDirection] = useState("");
  // Stays the same until the correction was sent, so a repeated click cannot book twice.
  const [correctionId, setCorrectionId] = useState(() => crypto.randomUUID());
  const { data } = player;
  if (!data) return <LoadState loading={player.loading} error={player.error} />;
  const own = account!.id === id;
  const currency = economy.data?.currency;
  const minorUnits = currency ? parseMoney(amount, currency.fractionDigits) : null;
  return (
    <article className="market-station">
      <h2>{data.playerName}</h2>
      <dl className="admin-facts">
        <dt>{t("Kontostatus")}</dt>
        <dd>{t(data.status)}</dd>
        <dt>{t("Rollen")}</dt>
        <dd>{data.roles.map((entry) => t(entry)).join(", ")}</dd>
        <dt>{t("Registriert")}</dt>
        <dd>{date(data.createdAt)}</dd>
        <dt>{t("Zuletzt angemeldet")}</dt>
        <dd>{date(data.lastSeenAt)}</dd>
        <dt>{t("Zwei-Faktor-Authentifizierung")}</dt>
        <dd>{data.twoFactorEnabled ? t("Aktiviert") : t("Nicht aktiviert")}</dd>
        {data.deletionDueAt ? (
          <>
            <dt>{t("Löschung geplant")}</dt>
            <dd>{date(data.deletionDueAt)}</dd>
          </>
        ) : null}
        <dt>{t("Crew")}</dt>
        <dd>{data.crewName ?? "–"}</dd>
        <dt>{t("Schiffe")}</dt>
        <dd>{data.ships}</dd>
        {currency ? (
          <>
            <dt>{t("Guthaben")}</dt>
            <dd>{money(data.balanceMinorUnits, currency)}</dd>
          </>
        ) : null}
      </dl>
      <Notice value={notice} />
      {own ? (
        <p>{t("Am eigenen Konto kannst du hier nichts ändern.")}</p>
      ) : (
        <>
          <ReasonForm
            title={t("Kontostatus ändern")}
            action={t("Speichern")}
            busy={busy}
            onSubmit={(reason) =>
              void send("/api/admin/accounts/status", { accountId: id, status, reason }, "PATCH")
            }
          >
            <label>
              {t("Kontostatus")}
              <select value={status} onChange={(event) => setStatus(event.target.value as State)}>
                {accountStates.map((entry) => (
                  <option key={entry} value={entry}>
                    {t(entry)}
                  </option>
                ))}
              </select>
            </label>
          </ReasonForm>
          {isAdmin ? (
            <ReasonForm
              title={t("Rolle ändern")}
              action={t("Speichern")}
              busy={busy}
              onSubmit={(reason) =>
                void send("/api/admin/accounts/role", { accountId: id, role, reason })
              }
            >
              <label>
                {t("Rolle")}
                <select value={role} onChange={(event) => setRole(event.target.value as Role)}>
                  {roles.map((entry) => (
                    <option key={entry} value={entry}>
                      {t(entry)}
                    </option>
                  ))}
                </select>
              </label>
            </ReasonForm>
          ) : null}
          {currency ? (
            <ReasonForm
              title={t("Guthaben korrigieren")}
              action={t("Buchen")}
              busy={busy || !minorUnits}
              onSubmit={(reason) => {
                const amountMinorUnits = direction + minorUnits!;
                void send("/api/admin/economy/correct", {
                  id: correctionId,
                  playerId: id,
                  amountMinorUnits,
                  reason,
                }).then((done) => {
                  if (!done) return;
                  setCorrectionId(crypto.randomUUID());
                  setAmount("");
                });
              }}
            >
              <label>
                {t("Richtung")}
                <select value={direction} onChange={(event) => setDirection(event.target.value)}>
                  <option value="">{t("Gutschreiben")}</option>
                  <option value="-">{t("Abziehen")}</option>
                </select>
              </label>
              <label>
                {t("Betrag")} ({currency.name})
                <input
                  inputMode="decimal"
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                />
              </label>
            </ReasonForm>
          ) : null}
        </>
      )}
      {economy.data ? (
        <>
          <h3>{t("Letzte Buchungen")}</h3>
          <Transactions economy={economy.data} />
        </>
      ) : null}
      <h3>{t("Protokoll zu diesem Konto")}</h3>
      <AuditList key={version} playerId={id} />
    </article>
  );
}

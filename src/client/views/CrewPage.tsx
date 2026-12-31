import { CrewLog } from "./CrewLog.js";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { apiRequest, readApi } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { Chat } from "./Chat.js";
import { GoodsForm } from "./GoodsForm.js";
import { formatMoney, parseMoney } from "./marketModel.js";

type Position = {
  id: string;
  kind: "rank" | "role";
  name: string;
  rights: string[];
  dailyLimitMinorUnits: string;
  researchLimitMinorUnits: string;
  share: number;
};
type Member = {
  id: string;
  name: string;
  leader: boolean;
  rankId: string;
  roleIds: string[];
  status: string;
  lastActiveAt: string | null;
  contributedMinorUnits: string | null;
};
type Stack = { id: string; name: string; quantity: number };
type OwnContainer = { id: string; name: string | null; stacks: Stack[] };
type Crew = {
  id: string;
  name: string;
  emblem: string;
  description: string;
  internalRules: string;
  acceptsApplications: boolean;
  isLeader: boolean;
  rights: string[];
  treasuryMinorUnits: string;
  withdrawableMinorUnits: string;
  positions: Position[];
  members: Member[];
  requests: Array<{ playerId: string; playerName: string; kind: "invitation" | "application" }>;
  appeals: Array<{ id: string; playerName: string; reason: string; appeal: string }>;
  storage: {
    capacityUnits: number;
    usedUnits: number;
    extension: { units: number; costMinorUnits: string } | null;
    stacks: Stack[];
    movements: Array<{
      id: string;
      playerName: string;
      itemName: string;
      quantity: number;
      stored: boolean;
      at: string;
    }>;
  };
  transactions: Array<{
    id: string;
    kind:
      | "cash"
      | "storage"
      | "base"
      | "ship"
      | "research"
      | "staff"
      | "project"
      | "trade"
      | "operation";
    playerName: string | null;
    amountMinorUnits: string;
    createdAt: string;
  }>;
  log: Array<{
    id: number;
    kind: "decision" | "action";
    type: string;
    actorName: string;
    subject: string;
    occurredAt: string;
  }>;
};
type Overview = {
  currency: { name: string; fractionDigits: number };
  emblems: string[];
  rights: string[];
  requests: Array<{ crewId: string; crewName: string; emblem: string; kind: string }>;
  exclusions: Array<{
    id: string;
    crewName: string;
    reason: string;
    appeal: string | null;
    decision: "accepted" | "rejected" | null;
  }>;
  settlements: Array<{
    id: string;
    crewName: string;
    dissolvedAt: string;
    goodsMinorUnits: string;
    basesMinorUnits: string;
    shipsMinorUnits: string;
    projectsMinorUnits: string;
    payouts: Array<{ playerId: string; playerName: string; amountMinorUnits: string }>;
  }>;
  crew: Crew | null;
};
type Listed = {
  id: string;
  name: string;
  emblem: string;
  description: string;
  acceptsApplications: boolean;
  members: number;
  leader: { id: string; name: string };
};
type Run = (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;

const refreshMs = 30_000;
const emblems: Record<string, string> = {
  star: "★",
  comet: "☄",
  planet: "🪐",
  rocket: "🚀",
  shield: "🛡",
  anchor: "⚓",
  crystal: "◆",
  compass: "🧭",
};

export function useCrewLabels() {
  const t = useTranslation();
  const rights: Record<string, string> = {
    members: t("Aufnahmen entscheiden"),
    exclude: t("Mitglieder ausschließen"),
    assign: t("Ränge und Rollen vergeben"),
    deputy: t("Stellvertretung"),
    treasury_withdraw: t("Geld auszahlen"),
    treasury_view: t("Kassenbuch einsehen"),
    storage_goods: t("Waren ein- und auslagern"),
    storage_capacity: t("Lager erweitern"),
    storage_log: t("Lagerbewegungen einsehen"),
    bases_build: t("Planeten beanspruchen und Basen bauen"),
    bases_operate: t("Betrieb der Basen steuern"),
    ships_use: t("Crew-Schiffe steuern"),
    ships_trade: t("Crew-Schiffe kaufen und verkaufen"),
    trade: t("Waren der Crew kaufen und verkaufen"),
    trade_routes: t("Handelsrouten für Crew-Schiffe verwalten"),
    fleets: t("Flotten und Besatzungen zusammenstellen"),
    operations: t("Expeditionen und Flotteneinsätze starten"),
    defense: t("Basen gemeinsam verteidigen"),
    defense_rules: t("Verteidigungsflotten und Regeln verwalten"),
    trade_offers: t("Angebote und Kaufgesuche der Crew verwalten"),
    research: t("Forschung starten"),
    staff_hire: t("Personal einstellen"),
    staff_dismiss: t("Personal entlassen"),
    staff_assign: t("Personal einteilen"),
    projects_start: t("Projekte starten und abbrechen"),
    projects_tasks: t("Aufgaben in Projekten verteilen"),
    calendar: t("Termine planen"),
    polls: t("Abstimmungen starten"),
    description: t("Beschreibung ändern"),
    rules: t("Interne Regeln und Bewerbungen verwalten"),
    announce: t("Mitteilungen veröffentlichen"),
    pin: t("Nachrichten anheften"),
    log: t("Aktionsprotokoll einsehen"),
  };
  const events: Record<string, string> = {
    "crew.founded": t("Crew gegründet"),
    "crew.renamed": t("Crew umbenannt"),
    "crew.described": t("Beschreibung geändert"),
    "crew.rules": t("Interne Regeln geändert"),
    "applications.opened": t("Bewerbungen geöffnet"),
    "applications.closed": t("Bewerbungen geschlossen"),
    "defense.protection": t("Schutzvertrag für eine Basis geschlossen"),
    "defense.alarm": t("Alarm für eine Basis ausgelöst"),
    "member.invited": t("Eingeladen"),
    "member.joined": t("Aufgenommen"),
    "member.left": t("Crew verlassen"),
    "member.excluded": t("Ausgeschlossen"),
    "member.assigned": t("Rang und Rollen vergeben"),
    "request.rejected": t("Anfrage abgelehnt"),
    "appeal.accepted": t("Einspruch angenommen"),
    "appeal.rejected": t("Einspruch abgelehnt"),
    "leader.changed": t("Neue Leitung"),
    "position.saved": t("Rang oder Rolle geändert"),
    "position.deleted": t("Rang oder Rolle gelöscht"),
    "storage.extended": t("Crew-Lager erweitert"),
    "base.claimed": t("Planet beansprucht"),
    "base.built": t("Bau einer Basis begonnen"),
    "base.extended": t("Ausbau einer Basis begonnen"),
    "base.demolished": t("Modul einer Basis abgerissen"),
    "base.produced": t("Herstellung in einer Basis begonnen"),
    "base.started": t("Förderung fortgesetzt"),
    "base.stopped": t("Förderung angehalten"),
    "base.market_fee": t("Marktgebühr geändert"),
    "ship.bought": t("Crew-Schiff gekauft"),
    "ship.sold": t("Crew-Schiff verkauft"),
    "ship.repaired": t("Crew-Schiff repariert"),
    "ship.taken": t("Crew-Schiff übernommen"),
    "ship.returned": t("Crew-Schiff zurückgegeben"),
    "defense.rules": t("Verteidigungsregeln geändert"),
    "defense.guards": t("Wachen für eine Basis angeheuert"),
    "defense.sent": t("Flotte zur Verteidigung geschickt"),
    "raid.announced": t("Angriff auf eine Basis gemeldet"),
    "raid.won": t("Angriff auf eine Basis abgewehrt"),
    "raid.lost": t("Basis geplündert"),
    "fleet.saved": t("Flotte zusammengestellt"),
    "fleet.removed": t("Flotte aufgelöst"),
    "operation.planned": t("Einsatz geplant"),
    "operation.cancelled": t("Einsatz abgesagt"),
    "operation.started": t("Einsatz gestartet"),
    "operation.succeeded": t("Einsatz erfolgreich beendet"),
    "operation.failed": t("Einsatz fehlgeschlagen"),
    "route.started": t("Route für ein Crew-Schiff gestartet"),
    "route.paused": t("Route eines Crew-Schiffs angehalten"),
    "route.resumed": t("Route eines Crew-Schiffs fortgesetzt"),
    "route.cancelled": t("Route eines Crew-Schiffs beendet"),
    "market.station.sell": t("Ware an eine Station verkauft"),
    "market.station.buy": t("Ware bei einer Station gekauft"),
    "market.sell_offer.purchase": t("Ware von Spielern gekauft"),
    "market.buy_offer.fulfil": t("Ware an Spieler geliefert"),
    "market.sell_offer.create": t("Angebot der Crew eingestellt"),
    "market.sell_offer.cancel": t("Angebot der Crew zurückgezogen"),
    "market.buy_offer.create": t("Kaufgesuch der Crew eingestellt"),
    "market.buy_offer.collect": t("Bestellte Ware der Crew abgeholt"),
    "market.buy_offer.cancel": t("Kaufgesuch der Crew zurückgezogen"),
    "market.sold": t("Angebot der Crew verkauft"),
    "market.delivered": t("Kaufgesuch der Crew beliefert"),
    "research.started": t("Forschung begonnen"),
    "research.finished": t("Forschung abgeschlossen"),
    "staff.hired": t("Personal eingestellt"),
    "staff.dismissed": t("Personal entlassen"),
    "staff.assigned": t("Personal eingeteilt"),
    "project.started": t("Projekt gestartet"),
    "project.finished": t("Projekt abgeschlossen"),
    "project.cancelled": t("Projekt abgebrochen"),
    "project.task": t("Aufgabe in einem Projekt verteilt"),
    "event.created": t("Termin geplant"),
    "event.removed": t("Termin abgesagt"),
    "poll.opened": t("Abstimmung gestartet"),
    "poll.decided": t("Abstimmung entschieden"),
    "poll.undecided": t("Abstimmung ohne Entscheidung"),
    "deputy.appointed": t("Vorübergehende Stellvertretung eingesetzt"),
    "deputy.dismissed": t("Vorübergehende Stellvertretung beendet"),
    announcement: t("Mitteilung"),
  };
  return { rights, events };
}

function EmblemChoice({
  options,
  value,
  onChange,
}: {
  options: string[];
  value: string;
  onChange: (emblem: string) => void;
}) {
  const t = useTranslation();
  return (
    <div className="social-avatars" role="group" aria-label={t("Wappen")}>
      {options.map((emblem, index) => (
        <button
          type="button"
          key={emblem}
          aria-label={`${t("Wappen")} ${index + 1}`}
          aria-pressed={emblem === value}
          onClick={() => onChange(emblem)}
        >
          {emblems[emblem] ?? "✦"}
        </button>
      ))}
    </div>
  );
}

/** One line of text with a button, cleared after the server has accepted it. */
function TextAction({
  label,
  button,
  maxLength,
  initial = "",
  multiline = false,
  required = true,
  onSubmit,
}: {
  label: string;
  button: string;
  maxLength: number;
  initial?: string;
  multiline?: boolean;
  required?: boolean;
  onSubmit: (value: string) => Promise<boolean>;
}) {
  const [value, setValue] = useState(initial);
  useEffect(() => setValue(initial), [initial]);
  async function submit(event: FormEvent) {
    event.preventDefault();
    if ((await onSubmit(value.trim())) && !initial) setValue("");
  }
  const field = {
    value,
    maxLength,
    onChange: (event: { target: { value: string } }) => setValue(event.target.value),
  };
  return (
    <form className="crew-form" onSubmit={(event) => void submit(event)}>
      <label>
        {label}
        {multiline ? <textarea rows={3} {...field} /> : <input {...field} />}
      </label>
      <button type="submit" disabled={required && !value.trim()}>
        {button}
      </button>
    </form>
  );
}

function NoCrew({ data, run }: { data: Overview; run: Run }) {
  const t = useTranslation();
  const [name, setName] = useState("");
  const [emblem, setEmblem] = useState(data.emblems[0]!);
  const [search, setSearch] = useState("");
  const list = useApiResource<{ crews: Listed[] }>(`/api/crews?name=${encodeURIComponent(search)}`);
  return (
    <>
      <article className="market-station">
        <h2>{t("Crew gründen")}</h2>
        <form
          className="crew-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run("found", { name, emblem }, t("Crew gegründet."));
          }}
        >
          <label>
            {t("Name der Crew")}
            <input
              value={name}
              minLength={3}
              maxLength={32}
              onChange={(event) => setName(event.target.value)}
            />
          </label>
          <button type="submit" disabled={name.trim().length < 3}>
            {t("Gründen")}
          </button>
        </form>
        <EmblemChoice options={data.emblems} value={emblem} onChange={setEmblem} />
      </article>
      <article className="market-station">
        <h2>{t("Crews finden")}</h2>
        <label>
          {t("Name der Crew")}{" "}
          <input
            type="search"
            value={search}
            maxLength={32}
            onChange={(event) => setSearch(event.target.value)}
          />
        </label>
        <ul>
          {list.data?.crews.map((crew) => {
            const request = data.requests.find((entry) => entry.crewId === crew.id);
            return (
              <li key={crew.id}>
                <div>
                  <strong>
                    {emblems[crew.emblem] ?? "✦"} {crew.name}
                  </strong>
                  <span>
                    {crew.members} {t("Mitglieder")}
                  </span>
                  {crew.description ? <span>{crew.description}</span> : null}
                  <Link to={"/social?with=" + crew.leader.id}>
                    {t("Leitung anschreiben")} ({crew.leader.name})
                  </Link>
                </div>
                {request?.kind === "application" ? (
                  <button
                    type="button"
                    onClick={() =>
                      void run("decline", { crewId: crew.id }, t("Bewerbung zurückgezogen."))
                    }
                  >
                    {t("Bewerbung zurückziehen")}
                  </button>
                ) : request ? null : !crew.acceptsApplications ? (
                  <span>{t("Nimmt keine Bewerbungen an")}</span>
                ) : (
                  <button
                    type="button"
                    onClick={() => void run("apply", { crewId: crew.id }, t("Bewerbung gesendet."))}
                  >
                    {t("Bewerben")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {list.data?.crews.length === 0 ? <p>{t("Keine Crew gefunden.")}</p> : null}
      </article>
    </>
  );
}

function Treasury({ crew, data, run }: { crew: Crew; data: Overview; run: Run }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { fractionDigits, name } = data.currency;
  const [amount, setAmount] = useState("");
  const pending = useRef<{ key: string; id: string } | null>(null);
  const minorUnits = parseMoney(amount, fractionDigits);
  const money = (value: string) =>
    (value.startsWith("-") ? "−" : "") +
    formatMoney(value.replace("-", ""), fractionDigits, language) +
    " " +
    name;
  async function book(action: "deposit" | "withdraw", success: string) {
    if (!minorUnits) return;
    // The same booking keeps its id until the server has confirmed it.
    const key = action + minorUnits;
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
    if (await run(action, { id: pending.current.id, amountMinorUnits: minorUnits }, success)) {
      pending.current = null;
      setAmount("");
    }
  }
  return (
    <article className="market-station">
      <h2>{t("Crew-Kasse")}</h2>
      <p>
        {t("Guthaben")}: <strong>{money(crew.treasuryMinorUnits)}</strong>
      </p>
      <form className="crew-form" onSubmit={(event) => event.preventDefault()}>
        <label>
          {t("Betrag")}
          <input
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>
        <button
          type="button"
          disabled={!minorUnits}
          onClick={() => void book("deposit", t("Betrag eingezahlt."))}
        >
          {t("Einzahlen")}
        </button>
        {crew.rights.includes("treasury_withdraw") ? (
          <button
            type="button"
            disabled={!minorUnits || BigInt(minorUnits) > BigInt(crew.withdrawableMinorUnits)}
            onClick={() => void book("withdraw", t("Betrag ausgezahlt."))}
          >
            {t("Auszahlen")}
          </button>
        ) : null}
      </form>
      {crew.rights.includes("treasury_withdraw") ? (
        <small>
          {t("Für dich verfügbar")}: {money(crew.withdrawableMinorUnits)}
        </small>
      ) : null}
      {crew.rights.includes("treasury_view") ? (
        <details>
          <summary>{t("Kassenbuch")}</summary>
          <ul>
            {crew.transactions.map((entry) => (
              <li key={entry.id}>
                <span>
                  {new Date(entry.createdAt).toLocaleDateString(language)} ·{" "}
                  {entry.playerName ??
                    (entry.kind === "staff"
                      ? t("Gehälter")
                      : entry.kind === "trade" || entry.kind === "ship"
                        ? t("Route oder andere Spieler")
                        : entry.kind === "operation"
                          ? t("Ertrag")
                          : t("Gelöschtes Konto"))}
                  {entry.kind === "storage" ? ` · ${t("Lager erweitert")}` : ""}
                  {entry.kind === "base" ? ` · ${t("Planeten und Basen")}` : ""}
                  {entry.kind === "ship" ? ` · ${t("Schiffe der Crew")}` : ""}
                  {entry.kind === "research" ? ` · ${t("Forschung")}` : ""}
                  {entry.kind === "staff" ? ` · ${t("Personal")}` : ""}
                  {entry.kind === "project" ? ` · ${t("Projekte")}` : ""}
                  {entry.kind === "trade" ? ` · ${t("Handel")}` : ""}
                  {entry.kind === "operation" ? ` · ${t("Flotten und Einsätze")}` : ""}
                </span>
                <span>{money(entry.amountMinorUnits)}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

/** Reads the own containers again whenever the crew data was refreshed. */
function GoodsForms({ crew, run }: { crew: Crew; run: Run }) {
  const t = useTranslation();
  const own = useApiResource<{ containers: OwnContainer[] }>("/api/inventory");
  const { reload } = own;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) first.current = false;
    else void reload();
  }, [crew, reload]);
  if (!own.data) return null;
  const label = (container: OwnContainer) => container.name ?? t("Persönliches Inventar");
  const line = (stack: Stack) => `${stack.quantity} × ${t(stack.name)}`;
  return (
    <>
      <GoodsForm
        action="store"
        run={run}
        targets={[]}
        sources={own.data.containers.flatMap((container) =>
          container.stacks.map((stack) => ({
            containerId: container.id,
            label: `${line(stack)}, ${label(container)}`,
            stack,
          })),
        )}
      />
      <GoodsForm
        action="take"
        run={run}
        targets={own.data.containers.map((entry) => ({ id: entry.id, label: label(entry) }))}
        sources={crew.storage.stacks.map((stack) => ({
          containerId: "",
          label: line(stack),
          stack,
        }))}
      />
      <small>
        {t(
          "Eingelagerte Waren gehören der Crew. Persönliche Gegenstände bleiben im eigenen Lager.",
        )}
      </small>
    </>
  );
}

function CrewStorage({ crew, data, run }: { crew: Crew; data: Overview; run: Run }) {
  const t = useTranslation();
  const { language } = usePreferences();
  const { storage } = crew;
  const { extension } = storage;
  return (
    <article className="market-station">
      <h2>{t("Crew-Lager")}</h2>
      <p>
        {t("Von überall erreichbar")}. {t("Belegt")}:{" "}
        <strong>
          {storage.usedUnits} / {storage.capacityUnits}
        </strong>{" "}
        {t("Frachteinheiten")}
      </p>
      {storage.stacks.length ? (
        <ul>
          {storage.stacks.map((stack) => (
            <li key={stack.id}>
              <span>{t(stack.name)}</span>
              <span>{stack.quantity}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("Das Crew-Lager ist leer.")}</p>
      )}
      {crew.rights.includes("storage_goods") ? <GoodsForms crew={crew} run={run} /> : null}
      {crew.rights.includes("storage_capacity") && extension ? (
        <p>
          <button
            type="button"
            disabled={BigInt(crew.treasuryMinorUnits) < BigInt(extension.costMinorUnits)}
            onClick={() =>
              void run(
                "extend-storage",
                { fromUnits: storage.capacityUnits },
                t("Crew-Lager erweitert."),
              )
            }
          >
            {t("Erweitern auf")} {extension.units}
          </button>{" "}
          {formatMoney(extension.costMinorUnits, data.currency.fractionDigits, language)}{" "}
          {data.currency.name} {t("aus der Crew-Kasse")}
        </p>
      ) : null}
      {crew.rights.includes("storage_log") && storage.movements.length ? (
        <details>
          <summary>{t("Lagerbewegungen")}</summary>
          <ul>
            {storage.movements.map((entry) => (
              <li key={entry.id}>
                <span>
                  {new Date(entry.at).toLocaleDateString(language)} · {entry.playerName}
                </span>
                <span>
                  {entry.stored ? "+" : "−"}
                  {entry.quantity} {t(entry.itemName)}
                </span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </article>
  );
}

function MemberRow({
  member,
  crew,
  data,
  selfId,
  run,
}: {
  member: Member;
  crew: Crew;
  data: Overview;
  selfId: string;
  run: Run;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const ranks = crew.positions.filter((entry) => entry.kind === "rank");
  const roles = crew.positions.filter((entry) => entry.kind === "role");
  const held = [
    ranks.find((entry) => entry.id === member.rankId)?.name,
    ...roles.filter((entry) => member.roleIds.includes(entry.id)).map((entry) => entry.name),
  ];
  const order = (id: string) => ranks.findIndex((entry) => entry.id === id);
  const self = crew.members.find((entry) => entry.id === selfId)!;
  // The server decides; this only hides what cannot succeed.
  const manageable =
    crew.isLeader ||
    (!member.leader && member.id !== selfId && order(member.rankId) > order(self.rankId));
  const assign = (rankId: string, roleIds: string[]) =>
    void run("assign", { playerId: member.id, rankId, roleIds }, t("Änderung gespeichert."));
  return (
    <li>
      <div>
        <strong>
          {member.name}
          {member.leader ? ` (${t("Leitung")})` : ""}
        </strong>
        <span>{held.join(", ")}</span>
        {member.status ? <span>„{member.status}“</span> : null}
        <small>
          {t("Zuletzt aktiv")}:{" "}
          {member.lastActiveAt
            ? new Date(member.lastActiveAt).toLocaleDateString(language)
            : t("Unbekannt")}
          {member.contributedMinorUnits !== null
            ? ` · ${t("Eingezahlt")}: ${formatMoney(
                member.contributedMinorUnits,
                data.currency.fractionDigits,
                language,
              )} ${data.currency.name}`
            : ""}
        </small>
      </div>
      {manageable && (crew.rights.includes("assign") || crew.rights.includes("exclude")) ? (
        <details>
          <summary>{t("Verwalten")}</summary>
          {crew.rights.includes("assign") ? (
            <>
              <label>
                {t("Rang")}{" "}
                <select
                  value={member.rankId}
                  onChange={(event) => assign(event.target.value, member.roleIds)}
                >
                  {ranks.map((rank) => (
                    <option key={rank.id} value={rank.id}>
                      {rank.name}
                    </option>
                  ))}
                </select>
              </label>
              {roles.map((role) => {
                const active = member.roleIds.includes(role.id);
                return (
                  <label key={role.id} className="crew-check">
                    <input
                      type="checkbox"
                      checked={active}
                      onChange={() =>
                        assign(
                          member.rankId,
                          active
                            ? member.roleIds.filter((id) => id !== role.id)
                            : [...member.roleIds, role.id],
                        )
                      }
                    />
                    {role.name}
                  </label>
                );
              })}
            </>
          ) : null}
          {crew.isLeader && member.id !== selfId ? (
            <button
              type="button"
              onClick={() => void run("lead", { playerId: member.id }, t("Leitung übergeben."))}
            >
              {t("Leitung übergeben")}
            </button>
          ) : null}
          {crew.rights.includes("exclude") && member.id !== selfId ? (
            <TextAction
              label={t("Grund für den Ausschluss")}
              button={t("Ausschließen")}
              maxLength={300}
              onSubmit={(reason) =>
                run("exclude", { playerId: member.id, reason }, t("Mitglied ausgeschlossen."))
              }
            />
          ) : null}
        </details>
      ) : null}
    </li>
  );
}

function PositionEditor({
  position,
  kind,
  data,
  run,
}: {
  position: Position | null;
  kind: "rank" | "role";
  data: Overview;
  run: Run;
}) {
  const t = useTranslation();
  const labels = useCrewLabels();
  const { fractionDigits } = data.currency;
  const [name, setName] = useState(position?.name ?? "");
  const [rights, setRights] = useState<string[]>(position?.rights ?? []);
  const amountOf = (value: string | undefined) =>
    value && value !== "0" ? formatMoney(value, fractionDigits, "en").replaceAll(",", "") : "0";
  const [limit, setLimit] = useState(amountOf(position?.dailyLimitMinorUnits));
  const [budget, setBudget] = useState(amountOf(position?.researchLimitMinorUnits));
  const [share, setShare] = useState(String(position?.share ?? 1));
  const parse = (value: string) =>
    /^0+([.,]0*)?$/.test(value.trim()) ? "0" : parseMoney(value, fractionDigits);
  const [minorUnits, researchUnits] = [parse(limit), parse(budget)];
  async function save(event: FormEvent) {
    event.preventDefault();
    if (minorUnits === null || researchUnits === null) return;
    const saved = await run(
      "position",
      {
        kind,
        ...(position ? { id: position.id } : {}),
        name,
        rights,
        dailyLimitMinorUnits: minorUnits,
        researchLimitMinorUnits: researchUnits,
        share: Number(share),
      },
      t("Änderung gespeichert."),
    );
    if (saved && !position) {
      setName("");
      setRights([]);
    }
  }
  return (
    <details>
      <summary>
        {position ? position.name : kind === "rank" ? t("Neuer Rang") : t("Neue Rolle")}
      </summary>
      <form onSubmit={(event) => void save(event)}>
        <label>
          {t("Name")}{" "}
          <input
            value={name}
            maxLength={32}
            required
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {data.rights.map((right) => (
          <label key={right} className="crew-check">
            <input
              type="checkbox"
              checked={rights.includes(right)}
              onChange={() =>
                setRights(
                  rights.includes(right)
                    ? rights.filter((entry) => entry !== right)
                    : [...rights, right],
                )
              }
            />
            {labels.rights[right] ?? right}
          </label>
        ))}
        {rights.includes("treasury_withdraw") ? (
          <label>
            {t("Auszahlung je Tag höchstens")}{" "}
            <input
              inputMode="decimal"
              value={limit}
              onChange={(event) => setLimit(event.target.value)}
            />
          </label>
        ) : null}
        {rights.includes("research") ? (
          <label>
            {t("Forschungsbudget je Tag")}{" "}
            <input
              inputMode="decimal"
              value={budget}
              onChange={(event) => setBudget(event.target.value)}
            />
          </label>
        ) : null}
        {kind === "rank" ? (
          <label>
            {t("Anteil bei Auflösung")}{" "}
            <input
              type="number"
              min={0}
              max={100}
              value={share}
              onChange={(event) => setShare(event.target.value)}
            />
          </label>
        ) : null}
        <div className="encounter-actions">
          <button
            type="submit"
            disabled={minorUnits === null || researchUnits === null || !name.trim()}
          >
            {t("Speichern")}
          </button>
          {position?.kind === "rank" ? (
            <button
              type="button"
              onClick={() => void run("raise", { id: position.id }, t("Änderung gespeichert."))}
            >
              {t("Eine Stufe höher")}
            </button>
          ) : null}
          {position ? (
            <button
              type="button"
              onClick={() => void run("remove-position", { id: position.id }, t("Gelöscht."))}
            >
              {t("Löschen")}
            </button>
          ) : null}
        </div>
      </form>
    </details>
  );
}

function CrewView({
  crew,
  data,
  selfId,
  run,
}: {
  crew: Crew;
  data: Overview;
  selfId: string;
  run: Run;
}) {
  const t = useTranslation();
  const [leaving, setLeaving] = useState(false);
  const self = crew.members.find((entry) => entry.id === selfId);
  const may = (right: string) => crew.rights.includes(right);
  async function invite(name: string): Promise<boolean> {
    return run("invite", { name }, t("Einladung gesendet."));
  }
  const card = (title: string, content: ReactNode) => (
    <article className="market-station">
      <h2>{title}</h2>
      {content}
    </article>
  );
  return (
    <div className="social-layout">
      <div>
        <article className="market-station">
          <h2>
            {emblems[crew.emblem] ?? "✦"} {crew.name}
          </h2>
          <p className="crew-text">
            {crew.description || t("Diese Crew hat noch keine Beschreibung.")}
          </p>
          <TextAction
            label={t("Mein Status")}
            button={t("Speichern")}
            maxLength={80}
            initial={self?.status ?? ""}
            required={false}
            onSubmit={(status) => run("status", { status }, t("Änderung gespeichert."))}
          />
        </article>
        <Chat crew selfId={selfId} mayPin={may("pin")} />
        <Treasury crew={crew} data={data} run={run} />
        <CrewStorage crew={crew} data={data} run={run} />
        {card(
          t("Crew-Protokoll"),
          <>
            {may("announce") ? (
              <TextAction
                label={t("Mitteilung an alle")}
                button={t("Veröffentlichen")}
                maxLength={500}
                onSubmit={(message) =>
                  run("announce", { message }, t("Mitteilung veröffentlicht."))
                }
              />
            ) : null}
            <CrewLog entries={crew.log} />
          </>,
        )}
      </div>
      <div>
        {card(
          `${t("Mitglieder")} (${crew.members.length})`,
          <>
            {may("members") ? (
              <TextAction
                label={t("Spieler einladen (genauer Name)")}
                button={t("Einladen")}
                maxLength={24}
                onSubmit={invite}
              />
            ) : null}
            <ul>
              {crew.requests.map((request) => (
                <li key={request.playerId}>
                  <div>
                    <strong>{request.playerName}</strong>
                    <span>
                      {request.kind === "application"
                        ? t("möchte der Crew beitreten")
                        : t("ist eingeladen")}
                    </span>
                  </div>
                  {request.kind === "application" ? (
                    <button
                      type="button"
                      onClick={() =>
                        void run(
                          "invite",
                          { playerId: request.playerId },
                          t("Mitglied aufgenommen."),
                        )
                      }
                    >
                      {t("Aufnehmen")}
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() =>
                      void run("reject", { playerId: request.playerId }, t("Anfrage entfernt."))
                    }
                  >
                    {request.kind === "application" ? t("Ablehnen") : t("Zurückziehen")}
                  </button>
                </li>
              ))}
              {crew.members.map((member) => (
                <MemberRow
                  key={member.id}
                  member={member}
                  crew={crew}
                  data={data}
                  selfId={selfId}
                  run={run}
                />
              ))}
            </ul>
          </>,
        )}
        {crew.appeals.length
          ? card(
              t("Einsprüche"),
              <ul>
                {crew.appeals.map((entry) => (
                  <li key={entry.id}>
                    <div>
                      <strong>{entry.playerName}</strong>
                      <span>
                        {t("Grund")}: {entry.reason}
                      </span>
                      <span>
                        {t("Einspruch")}: {entry.appeal}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        void run(
                          "decide",
                          { id: entry.id, accept: true },
                          t("Einspruch angenommen."),
                        )
                      }
                    >
                      {t("Annehmen")}
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        void run(
                          "decide",
                          { id: entry.id, accept: false },
                          t("Einspruch abgelehnt."),
                        )
                      }
                    >
                      {t("Ablehnen")}
                    </button>
                  </li>
                ))}
              </ul>,
            )
          : null}
        {crew.internalRules || may("rules")
          ? card(
              t("Interne Regeln"),
              <>
                {crew.internalRules ? (
                  <p className="crew-rules">{crew.internalRules}</p>
                ) : (
                  <p>{t("Es gibt noch keine Regeln.")}</p>
                )}
                {may("rules") ? (
                  <details>
                    <summary>{t("Regeln und Bewerbungen ändern")}</summary>
                    <TextAction
                      label={t("Regeln, nur für Mitglieder sichtbar")}
                      button={t("Speichern")}
                      maxLength={2000}
                      initial={crew.internalRules}
                      multiline
                      required={false}
                      onSubmit={(internalRules) =>
                        run("edit", { internalRules }, t("Änderung gespeichert."))
                      }
                    />
                    <label>
                      <input
                        type="checkbox"
                        checked={crew.acceptsApplications}
                        onChange={(event) =>
                          void run(
                            "edit",
                            { acceptsApplications: event.target.checked },
                            t("Änderung gespeichert."),
                          )
                        }
                      />{" "}
                      {t("Bewerbungen annehmen")}
                    </label>
                  </details>
                ) : null}
              </>,
            )
          : null}
        {may("description")
          ? card(
              t("Vorstellung"),
              <TextAction
                label={t("Öffentliche Beschreibung")}
                button={t("Speichern")}
                maxLength={1000}
                initial={crew.description}
                multiline
                required={false}
                onSubmit={(description) => run("edit", { description }, t("Änderung gespeichert."))}
              />,
            )
          : null}
        {crew.isLeader
          ? card(
              t("Leitung"),
              <>
                <TextAction
                  label={t("Name der Crew")}
                  button={t("Umbenennen")}
                  maxLength={32}
                  initial={crew.name}
                  onSubmit={(name) => run("edit", { name }, t("Änderung gespeichert."))}
                />
                <EmblemChoice
                  options={data.emblems}
                  value={crew.emblem}
                  onChange={(emblem) => void run("edit", { emblem }, t("Änderung gespeichert."))}
                />
                {(["rank", "role"] as const).map((kind) => (
                  <section key={kind} className="crew-positions">
                    <h3>
                      {kind === "rank" ? t("Ränge, höchster zuerst") : t("Zusätzliche Rollen")}
                    </h3>
                    {crew.positions
                      .filter((entry) => entry.kind === kind)
                      .map((position) => (
                        <PositionEditor
                          key={position.id + JSON.stringify(position)}
                          position={position}
                          kind={kind}
                          data={data}
                          run={run}
                        />
                      ))}
                    <PositionEditor position={null} kind={kind} data={data} run={run} />
                  </section>
                ))}
                <details>
                  <summary>{t("Crew auflösen")}</summary>
                  <p>
                    {t(
                      "Die Auflösung wirkt sofort. Das Crew-Lager wird unter Marktpreis verkauft. Der Erlös und das Guthaben der Kasse gehen nach den Anteilen der Ränge an die Mitglieder.",
                    )}
                  </p>
                  <TextAction
                    label={t("Zur Bestätigung den Namen der Crew eingeben")}
                    button={t("Endgültig auflösen")}
                    maxLength={32}
                    onSubmit={(name) => run("dissolve", { name }, t("Crew aufgelöst."))}
                  />
                </details>
              </>,
            )
          : null}
        {card(
          t("Crew verlassen"),
          leaving ? (
            <div className="encounter-actions">
              <button
                type="button"
                onClick={() => void run("leave", {}, t("Du hast die Crew verlassen."))}
              >
                {t("Ja, Crew verlassen")}
              </button>
              <button type="button" onClick={() => setLeaving(false)}>
                {t("Abbrechen")}
              </button>
            </div>
          ) : (
            <button type="button" onClick={() => setLeaving(true)}>
              {t("Crew verlassen")}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

export function CrewPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { account, csrfToken } = useAuth();
  const { data, error, reload } = useApiResource<Overview>("/api/crew");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const busy = useRef(false);

  useLiveReload(["crew"], reload, refreshMs);

  const run: Run = async (action, body, success) => {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    try {
      let input = body;
      if (action === "invite" && typeof body.name === "string") {
        const found = await readApi<{ player: { id: string } }>(
          `/api/social/player?name=${encodeURIComponent(body.name)}`,
        );
        input = { playerId: found.player.id };
      }
      await apiRequest("/api/crew/" + action, { method: "POST", csrfToken, body: input });
      setFeedback(success);
      return true;
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
      return false;
    } finally {
      await reload();
      busy.current = false;
    }
  };

  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("CREW")}</div>
        <h1>{t("Crew")}</h1>
        <p>
          <Link to="/social">{t("Chat und Freunde")}</Link>
          {data?.crew ? (
            <>
              {" · "}
              <Link to="/crew/plan">{t("Aufgaben, Termine und Abstimmungen")}</Link>
              {" · "}
              <Link to="/crew/ships">{t("Schiffe der Crew")}</Link>
              {" · "}
              <Link to="/crew/operations">{t("Flotten und Einsätze")}</Link>
              {" · "}
              <Link to="/crew/development">{t("Forschung, Personal und Projekte")}</Link>
            </>
          ) : null}
        </p>
      </header>
      <div className="crew-feedback">
        {error || actionError ? (
          <p className="form-error" role="alert">
            {actionError || error?.message}
          </p>
        ) : null}
        {feedback ? <p role="status">{feedback}</p> : null}
      </div>
      {!data && !error ? <p role="status">{t("Crew wird geladen …")}</p> : null}
      {data?.requests
        .filter((request) => request.kind === "invitation")
        .map((request) => (
          <article className="market-station" key={request.crewId}>
            <h2>
              {t("Einladung")}: {emblems[request.emblem] ?? "✦"} {request.crewName}
            </h2>
            {data.crew ? (
              <p>{t("Zum Annehmen musst du zuerst deine jetzige Crew verlassen.")}</p>
            ) : null}
            <div className="encounter-actions">
              {data.crew ? null : (
                <button
                  type="button"
                  onClick={() =>
                    void run("apply", { crewId: request.crewId }, t("Willkommen in der Crew."))
                  }
                >
                  {t("Annehmen")}
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  void run("decline", { crewId: request.crewId }, t("Einladung abgelehnt."))
                }
              >
                {t("Ablehnen")}
              </button>
            </div>
          </article>
        ))}
      {data && account ? (
        data.crew ? (
          <CrewView crew={data.crew} data={data} selfId={account.id} run={run} />
        ) : (
          <NoCrew data={data} run={run} />
        )
      ) : null}
      {data?.exclusions
        .filter((entry) => entry.decision !== "accepted")
        .map((entry) => (
          <article className="market-station" key={entry.id}>
            <h2>
              {t("Ausschluss")}: {entry.crewName}
            </h2>
            <p>
              {t("Grund")}: {entry.reason}
            </p>
            {entry.decision ? (
              <p>{t("Die Leitung hat deinen Einspruch endgültig abgelehnt.")}</p>
            ) : entry.appeal ? (
              <p>{t("Dein Einspruch wartet auf die Entscheidung der Leitung.")}</p>
            ) : (
              <TextAction
                label={t("Einmaliger Einspruch an die Leitung")}
                button={t("Einspruch einlegen")}
                maxLength={500}
                onSubmit={(appeal) =>
                  run("appeal", { id: entry.id, appeal }, t("Einspruch gesendet."))
                }
              />
            )}
          </article>
        ))}
      {data?.settlements.map((entry) => (
        <article className="market-station" key={entry.id}>
          <h2>
            {t("Aufgelöste Crew")}: {entry.crewName}
          </h2>
          <small>{new Date(entry.dissolvedAt).toLocaleDateString(language)}</small>
          {entry.basesMinorUnits !== "0" ? (
            <p>
              {t("Erlös aus Planeten und Basen")}:{" "}
              {formatMoney(entry.basesMinorUnits, data.currency.fractionDigits, language)}{" "}
              {data.currency.name}
            </p>
          ) : null}
          {entry.shipsMinorUnits !== "0" ? (
            <p>
              {t("Erlös aus Schiffen")}:{" "}
              {formatMoney(entry.shipsMinorUnits, data.currency.fractionDigits, language)}{" "}
              {data.currency.name}
            </p>
          ) : null}
          {entry.projectsMinorUnits !== "0" ? (
            <p>
              {t("Erstattung für Forschung und Projekte")}:{" "}
              {formatMoney(entry.projectsMinorUnits, data.currency.fractionDigits, language)}{" "}
              {data.currency.name}
            </p>
          ) : null}
          {entry.goodsMinorUnits !== "0" ? (
            <p>
              {t("Erlös aus Lagerbeständen")}:{" "}
              {formatMoney(entry.goodsMinorUnits, data.currency.fractionDigits, language)}{" "}
              {data.currency.name}
            </p>
          ) : null}
          <ul>
            {entry.payouts.map((payout) => (
              <li key={payout.playerId}>
                <span>{payout.playerName || t("Gelöschtes Konto")}</span>
                <span>
                  {formatMoney(payout.amountMinorUnits, data.currency.fractionDigits, language)}{" "}
                  {data.currency.name}
                </span>
              </li>
            ))}
          </ul>
        </article>
      ))}
    </section>
  );
}

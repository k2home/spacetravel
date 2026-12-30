import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import { Chat } from "./Chat.js";
import { formatMoney, parseMoney } from "./marketModel.js";

type Position = {
  id: string;
  kind: "rank" | "role";
  name: string;
  rights: string[];
  dailyLimitMinorUnits: string;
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
    kind: "cash" | "storage";
    playerName: string;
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
    payouts: Array<{ playerId: string; playerName: string; amountMinorUnits: string }>;
  }>;
  crew: Crew | null;
};
type Listed = {
  id: string;
  name: string;
  emblem: string;
  description: string;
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

function useLabels() {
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
    description: t("Beschreibung ändern"),
    announce: t("Mitteilungen veröffentlichen"),
    pin: t("Nachrichten anheften"),
    log: t("Aktionsprotokoll einsehen"),
  };
  const events: Record<string, string> = {
    "crew.founded": t("Crew gegründet"),
    "crew.renamed": t("Crew umbenannt"),
    "crew.described": t("Beschreibung geändert"),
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
  const list = useApiResource<{ crews: Listed[] }>("/api/crews?name=" + encodeURIComponent(search));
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
                ) : request ? null : (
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
                  {new Date(entry.createdAt).toLocaleDateString(language)} · {entry.playerName}
                  {entry.kind === "storage" ? ` · ${t("Lager erweitert")}` : ""}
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

/** Moves one stack, or part of it, between the crew storage and an own container. */
function GoodsForm({
  action,
  sources,
  targets,
  run,
}: {
  action: "store" | "take";
  sources: Array<{ containerId: string; label: string; stack: Stack }>;
  targets: Array<{ id: string; label: string }>;
  run: Run;
}) {
  const t = useTranslation();
  const [stackId, setStackId] = useState("");
  const [targetId, setTargetId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const pending = useRef<{ key: string; id: string } | null>(null);
  // The chosen stack may be gone after a refresh.
  const source = sources.find((entry) => entry.stack.id === stackId) ?? sources[0];
  const target = targets.find((entry) => entry.id === targetId) ?? targets[0];
  const amount = Number(quantity);
  const valid = source && Number.isInteger(amount) && amount > 0 && amount <= source.stack.quantity;
  async function submit(event: FormEvent) {
    event.preventDefault();
    const containerId = action === "store" ? source?.containerId : target?.id;
    if (!source || !containerId || !valid) return;
    const input = { containerId, stackId: source.stack.id, quantity: amount };
    const key = JSON.stringify(input);
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
    const success = action === "store" ? t("Ware eingelagert.") : t("Ware entnommen.");
    if (await run(action, { id: pending.current.id, ...input }, success)) {
      pending.current = null;
      setQuantity("1");
    }
  }
  if (!source) {
    return action === "store" ? <p>{t("Du hast nichts zum Einlagern.")}</p> : null;
  }
  return (
    <form className="crew-form" onSubmit={(event) => void submit(event)}>
      <label>
        {action === "store" ? t("Ware einlagern") : t("Ware entnehmen")}
        <select value={source.stack.id} onChange={(event) => setStackId(event.target.value)}>
          {sources.map((entry) => (
            <option key={entry.stack.id} value={entry.stack.id}>
              {entry.label}
            </option>
          ))}
        </select>
      </label>
      {action === "take" ? (
        <label>
          {t("Ziel")}
          <select value={target?.id} onChange={(event) => setTargetId(event.target.value)}>
            {targets.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label>
        {t("Menge")}
        <input
          type="number"
          min={1}
          max={source.stack.quantity}
          value={quantity}
          onChange={(event) => setQuantity(event.target.value)}
        />
      </label>
      <button type="button" onClick={() => setQuantity(String(source.stack.quantity))}>
        {t("Alles")}
      </button>
      <button type="submit" disabled={!valid}>
        {action === "store" ? t("Einlagern") : t("Entnehmen")}
      </button>
    </form>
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
  const labels = useLabels();
  const { fractionDigits } = data.currency;
  const [name, setName] = useState(position?.name ?? "");
  const [rights, setRights] = useState<string[]>(position?.rights ?? []);
  const [limit, setLimit] = useState(
    position && position.dailyLimitMinorUnits !== "0"
      ? formatMoney(position.dailyLimitMinorUnits, fractionDigits, "en").replaceAll(",", "")
      : "0",
  );
  const [share, setShare] = useState(String(position?.share ?? 1));
  const minorUnits = /^0+([.,]0*)?$/.test(limit.trim()) ? "0" : parseMoney(limit, fractionDigits);
  async function save(event: FormEvent) {
    event.preventDefault();
    if (minorUnits === null) return;
    const saved = await run(
      "position",
      {
        kind,
        ...(position ? { id: position.id } : {}),
        name,
        rights,
        dailyLimitMinorUnits: minorUnits,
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
          <button type="submit" disabled={minorUnits === null || !name.trim()}>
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
  const labels = useLabels();
  const { language } = usePreferences();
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
            <ol className="crew-log">
              {crew.log.map((entry) => (
                <li key={entry.id}>
                  <small>
                    {new Date(entry.occurredAt).toLocaleString(language, {
                      dateStyle: "short",
                      timeStyle: "short",
                    })}{" "}
                    · {entry.actorName}
                    {entry.kind === "action" ? ` · ${t("nur für Berechtigte")}` : ""}
                  </small>
                  <span>
                    {labels.events[entry.type] ?? entry.type}
                    {entry.subject ? `: ${entry.subject}` : ""}
                  </span>
                </li>
              ))}
            </ol>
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

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void reload();
    }, refreshMs);
    return () => window.clearInterval(timer);
  }, [reload]);

  const run: Run = async (action, body, success) => {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    try {
      let input = body;
      if (action === "invite" && typeof body.name === "string") {
        const found = await apiRequest<{ player: { id: string } }>(
          "/api/social/player?name=" + encodeURIComponent(body.name),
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
          {entry.goodsMinorUnits !== "0" ? (
            <p>
              {t("Erlös aus dem Crew-Lager")}:{" "}
              {formatMoney(entry.goodsMinorUnits, data.currency.fractionDigits, language)}{" "}
              {data.currency.name}
            </p>
          ) : null}
          <ul>
            {entry.payouts.map((payout) => (
              <li key={payout.playerId}>
                <span>{payout.playerName}</span>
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

import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { apiRequest } from "../api/http.js";
import { useLiveReload } from "../api/live.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import {
  costOfRuns,
  missingFor,
  type Base,
  type Bases,
  type Container,
  type Cost,
  type OwnPlanet,
} from "./basesModel.js";
import { BasePicture } from "../components/BasePicture.js";
import { useModuleNames } from "./baseWords.js";
import { FirstBase } from "./FirstBase.js";
import { bodyType } from "./places.js";
import { useTraitWords, type PlanetTrait } from "./traitWords.js";
import { bodyName } from "../../shared/bodyNames.js";
import { NamingPanel } from "./NamingPanel.js";
import { GoodsForm } from "./GoodsForm.js";
import { formatMoney } from "./marketModel.js";
import { formatDuration } from "./travelModel.js";

type Run = (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;
type Ship = { id: string; name: string; stacks: Container["stacks"] };

/** Construction and production are announced, so this only covers a missing connection. */
const refreshMs = 30_000;

function useMoney(data: Bases) {
  const { language } = usePreferences();
  return (minorUnits: string) =>
    `${formatMoney(minorUnits, data.currency.fractionDigits, language)} ${data.currency.name}`;
}

/** Shows price, duration and what is missing before anything is spent. */
function BuildButton({
  label,
  cost,
  ship,
  planet,
  data,
  disabled = false,
  onBuild,
}: {
  label: string;
  cost: Cost;
  ship: Ship | undefined;
  planet: OwnPlanet;
  data: Bases;
  disabled?: boolean;
  onBuild: (shipId: string) => void;
}) {
  const t = useTranslation();
  const money = useMoney(data);
  const missing = missingFor(cost, ship?.stacks ?? [], planet.balanceMinorUnits);
  return (
    <div className="base-build">
      <button
        type="button"
        disabled={disabled || !ship || missing.money || missing.materials.length > 0}
        onClick={() => ship && onBuild(ship.id)}
      >
        {label}
      </button>
      <small>
        {cost.materials.map((entry) => `${entry.quantity} × ${t(entry.name)}`).join(", ")},{" "}
        {money(cost.creditsMinorUnits)}, {formatDuration(cost.seconds)}
        {!ship ? (
          <> · {t("Dafür muss eines deiner Schiffe im System sein.")}</>
        ) : missing.materials.length ? (
          <>
            {" · "}
            {t("Es fehlen")}:{" "}
            {missing.materials.map((entry) => `${entry.quantity} × ${t(entry.name)}`).join(", ")}
          </>
        ) : missing.money ? (
          <>
            {" · "}
            {planet.owner.type === "crew"
              ? t("Die Crew-Kasse reicht nicht.")
              : t("Dein Guthaben reicht nicht.")}
          </>
        ) : null}
      </small>
    </div>
  );
}

/** Recipes for the factories of a base. Materials and goods stay in its storage. */
function Factories({
  base,
  planet,
  data,
  now,
  run,
}: {
  base: Base;
  planet: OwnPlanet;
  data: Bases;
  now: number;
  run: Run;
}) {
  const t = useTranslation();
  const money = useMoney(data);
  const [recipeId, setRecipeId] = useState(data.recipes[0]!.id);
  const [requested, setRequested] = useState(1);
  const pending = useRef<{ request: string; id: string } | null>(null);
  const factories = base.modules.filter((entry) => entry.kind === "factory" && entry.completed);
  if (factories.length === 0) return null;
  const recipe = data.recipes.find((entry) => entry.id === recipeId) ?? data.recipes[0]!;
  const runs = Math.min(Math.max(1, Math.trunc(requested)), data.maxRuns);
  const cost = costOfRuns(recipe.cost, runs, base.jobDurationFactor, base.jobCostFactor);
  const missing = missingFor(cost, base.stacks, planet.balanceMinorUnits);
  async function start() {
    const body = { baseId: base.id, recipeId: recipe.id, runs };
    const request = JSON.stringify(body);
    // The same request keeps its id until the server has confirmed it.
    if (pending.current?.request !== request)
      pending.current = { request, id: crypto.randomUUID() };
    const done = await run(
      "produce",
      { ...body, id: pending.current.id },
      t("Herstellung begonnen."),
    );
    if (done) pending.current = null;
  }
  return (
    <>
      {base.jobs.map((job) => (
        <p key={job.id} role="status">
          {t("Fabrik")}: {job.quantity} × {t(job.itemName)},{" "}
          {Date.parse(job.finishesAt) > now
            ? `${t("noch")} ${formatDuration((Date.parse(job.finishesAt) - now) / 1_000)}`
            : t("fertig, sobald im Lager Platz ist")}
        </p>
      ))}
      {!planet.rights.operate ? null : base.jobs.length >= factories.length ? null : (
        <details>
          <summary>{t("Waren herstellen")}</summary>
          <form
            className="crew-form"
            onSubmit={(event) => {
              event.preventDefault();
              void start();
            }}
          >
            <label>
              {t("Rezept")}
              <select value={recipe.id} onChange={(event) => setRecipeId(event.target.value)}>
                {data.recipes.map((entry) => (
                  <option key={entry.id} value={entry.id}>
                    {entry.output} × {t(entry.itemName)}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Durchläufe")}
              <input
                type="number"
                min={1}
                max={data.maxRuns}
                value={runs}
                onChange={(event) => setRequested(event.target.valueAsNumber || 1)}
              />
            </label>
            <button type="submit" disabled={missing.money || missing.materials.length > 0}>
              {t("Herstellen")}
            </button>
          </form>
          <small>
            {cost.materials.map((entry) => `${entry.quantity} × ${t(entry.name)}`).join(", ")},{" "}
            {money(cost.creditsMinorUnits)}, {formatDuration(cost.seconds)}
            {missing.materials.length ? (
              <>
                {" · "}
                {t("Im Lager fehlen")}:{" "}
                {missing.materials
                  .map((entry) => `${entry.quantity} × ${t(entry.name)}`)
                  .join(", ")}
              </>
            ) : null}
          </small>
        </details>
      )}
    </>
  );
}

/** Strength of the defence, announced raids and hired guards. */
function Protection({
  base,
  planet,
  data,
  run,
}: {
  base: Base;
  planet: OwnPlanet;
  data: Bases;
  run: Run;
}) {
  const t = useTranslation();
  const { language } = usePreferences();
  const money = useMoney(data);
  const [guards, setGuards] = useState(1);
  const pending = useRef<{ guards: number; id: string } | null>(null);
  const contract = useRef<string | null>(null);
  const { defense, raid } = base;
  const when = (value: string) =>
    new Date(value).toLocaleString(language, { dateStyle: "short", timeStyle: "short" });
  const cost = String(BigInt(data.guards.costMinorUnits) * BigInt(guards));
  async function hire() {
    // The same request keeps its id until the server has confirmed it.
    if (pending.current?.guards !== guards) pending.current = { guards, id: crypto.randomUUID() };
    const body = { id: pending.current.id, baseId: base.id, guards };
    if (await run("guard", body, t("Wachen angeheuert."))) pending.current = null;
  }
  async function protect() {
    contract.current ??= crypto.randomUUID();
    const body = { id: contract.current, baseId: base.id };
    if (await run("protect", body, t("Schutzvertrag geschlossen."))) contract.current = null;
  }
  return (
    <>
      {raid?.status === "announced" ? (
        <p role="alert">
          {t("Piraten greifen an")}: {when(raid.strikesAt)}, {t("Stärke")} {raid.strength}.{" "}
          {t("Schiffe im System, Wachen und Geschütztürme verteidigen die Basis.")}{" "}
          {planet.rights.defense ? (
            <button
              type="button"
              onClick={() =>
                void run(
                  "alarm",
                  { baseId: base.id },
                  t("Alarm ausgelöst. Alle Schiffe, die es rechtzeitig schaffen, sind unterwegs."),
                )
              }
            >
              {t("Alarm: Schiffe zurückrufen")}
            </button>
          ) : null}
        </p>
      ) : raid ? (
        <p>
          {t("Letzter Angriff")} ({when(raid.strikesAt)}):{" "}
          {raid.status === "won" ? t("Abgewehrt") : t("Geplündert")}
          {raid.stolen.length
            ? `, ${raid.stolen.map((entry) => `${entry.quantity} × ${t(entry.itemName)}`).join(", ")}`
            : ""}
        </p>
      ) : null}
      <p>
        {t("Verteidigung")}: <strong>{Math.round(defense.total)}</strong> · {t("Geschütztürme")}:{" "}
        {defense.turrets} · {t("Wachen")}: {defense.guards}
        {defense.guardsUntil ? ` (${t("bis")} ${when(defense.guardsUntil)})` : ""}
        {defense.ships > 0 ? ` · ${t("Schiffe")}: ${Math.round(defense.ships)}` : ""}
        {defense.fleets > 0 ? ` · ${t("Flotten")}: ${Math.round(defense.fleets)}` : ""}
        {defense.protectedUntil
          ? ` · ${t("Schutzvertrag")}: ${defense.protection} (${t("bis")} ${when(defense.protectedUntil)})`
          : ""}
      </p>
      {planet.rights.defense && planet.protection ? (
        <details>
          <summary>{t("Schutzvertrag schließen")}</summary>
          <p>
            {t(
              "Patrouillen der Fraktion verstärken die Verteidigung und halbieren die Gefahr von Angriffen.",
            )}{" "}
            {t("Fraktion")}: {t(planet.protection.factionName)} · {t("Laufzeit in Tagen")}:{" "}
            {planet.protection.days}
          </p>
          <button
            type="button"
            disabled={
              !planet.protection.trusted ||
              BigInt(planet.balanceMinorUnits) < BigInt(planet.protection.costMinorUnits)
            }
            onClick={() => void protect()}
          >
            {t("Schutzvertrag schließen")} ({money(planet.protection.costMinorUnits)})
          </button>
          {planet.protection.trusted ? null : (
            <small>
              {t("Nötiger Ruf bei der Fraktion")}: {planet.protection.requiredReputation}
            </small>
          )}
        </details>
      ) : null}
      {planet.rights.defense ? (
        <details>
          <summary>{t("Wachen anheuern")}</summary>
          <form
            className="crew-form"
            onSubmit={(event) => {
              event.preventDefault();
              void hire();
            }}
          >
            <label>
              {t("Anzahl")}
              <select value={guards} onChange={(event) => setGuards(Number(event.target.value))}>
                {Array.from({ length: data.guards.max }, (_, index) => (
                  <option key={index} value={index + 1}>
                    {index + 1}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" disabled={BigInt(planet.balanceMinorUnits) < BigInt(cost)}>
              {t("Anheuern")} ({money(cost)})
            </button>
          </form>
          <small>
            {t("Ein neuer Vertrag ersetzt den alten. Laufzeit in Tagen")}: {data.guards.days}
          </small>
        </details>
      ) : null}
    </>
  );
}

/** The public market of a base. Its owner decides about the fee. */
function MarketFee({
  base,
  planet,
  data,
  run,
}: {
  base: Base;
  planet: OwnPlanet;
  data: Bases;
  run: Run;
}) {
  const t = useTranslation();
  const [fee, setFee] = useState<string | null>(null);
  if (!base.market) return null;
  const current = base.market.feeBasisPoints / 100;
  const value = Number(fee ?? current);
  const most = data.maxMarketFeeBasisPoints / 100;
  return (
    <details>
      <summary>
        {t("Öffentlicher Markt")}: {base.market.name}
      </summary>
      <p>
        {t(
          "Alle Spieler mit einem Schiff im System können hier untereinander handeln. Von ihren Verkäufen behältst du die Gebühr.",
        )}{" "}
        <Link to="/market">{t("Zum Markt")}</Link>
      </p>
      {planet.rights.operate ? (
        <form
          className="crew-form"
          onSubmit={(event) => {
            event.preventDefault();
            void run(
              "market",
              { baseId: base.id, feeBasisPoints: Math.round(value * 100) },
              t("Änderung gespeichert."),
            );
          }}
        >
          <label>
            {t("Marktgebühr in Prozent")}
            <input
              type="number"
              min={0}
              max={most}
              step={0.5}
              value={fee ?? current}
              onChange={(event) => setFee(event.target.value)}
            />
          </label>
          <button type="submit" disabled={!(value >= 0 && value <= most) || value === current}>
            {t("Speichern")}
          </button>
        </form>
      ) : (
        <p>
          {t("Marktgebühr")}: {current} %
        </p>
      )}
    </details>
  );
}

function BaseCard({
  base,
  planet,
  ship,
  data,
  now,
  run,
}: {
  base: Base;
  planet: OwnPlanet;
  ship: Ship | undefined;
  data: Bases;
  now: number;
  run: Run;
}) {
  const t = useTranslation();
  const money = useMoney(data);
  const [name, setName] = useState(base.name);
  const pending = useRef<{ kind: string; id: string } | null>(null);
  const moduleNames = useModuleNames();
  const construction = base.modules.find((module) => !module.completed);
  const extensions = base.modules.filter((module) => module.kind !== "core");
  const demolishable = extensions.filter((module) => module.completed);
  const ready = base.modules.some((module) => module.kind === "core" && module.completed);
  const near = data.containers.filter((container) => container.systemId === planet.systemId);
  const label = (container: Container) => container.name ?? t("Persönliches Inventar");
  const line = (stack: Container["stacks"][number]) => `${stack.quantity} × ${t(stack.name)}`;
  const goods: Run = (action, body, success) => run(action, { ...body, baseId: base.id }, success);
  async function extend(
    kind: "storage" | "extractor" | "factory" | "lab" | "defense" | "trade",
    shipId: string,
  ) {
    // The same request keeps its id until the server has confirmed it.
    if (pending.current?.kind !== kind) pending.current = { kind, id: crypto.randomUUID() };
    const body = { id: pending.current.id, baseId: base.id, shipId, kind };
    if (await run("extend", body, t("Bau begonnen."))) pending.current = null;
  }
  return (
    <section className="base-card">
      <h3>
        {base.name}{" "}
        <small>{base.kind === "orbital" ? t("Station im Orbit") : t("Basis am Boden")}</small>
      </h3>
      <BasePicture
        kind={base.kind}
        modules={base.modules}
        label={base.modules.map((module) => moduleNames[module.kind]).join(", ")}
      />
      {construction ? (
        <p role="status">
          {t("Im Bau")}: {moduleNames[construction.kind]}, {t("noch")}{" "}
          {formatDuration((Date.parse(construction.finishesAt) - now) / 1_000)}
        </p>
      ) : null}
      {ready ? (
        <>
          <p>
            {t("Belegt")}:{" "}
            <strong>
              {base.usedUnits} / {base.capacityUnits}
            </strong>{" "}
            {t("Frachteinheiten")} · {t("Module")}: {extensions.length} / {planet.maxModules}
          </p>
          {base.production ? (
            <p>
              {t("Förderung")}: {base.production.unitsPerHour} × {t(base.production.itemName)}{" "}
              {t("je Stunde")}, {t("Betriebskosten")}: {money(base.production.hourlyCostMinorUnits)}{" "}
              {t("je Stunde")}{" "}
              {planet.rights.operate ? (
                <button
                  type="button"
                  onClick={() =>
                    void run(
                      "operate",
                      { baseId: base.id, operating: !base.operating },
                      base.operating ? t("Förderung angehalten.") : t("Förderung läuft."),
                    )
                  }
                >
                  {base.operating ? t("Anhalten") : t("Fortsetzen")}
                </button>
              ) : null}
              {base.operating ? null : <> {t("Die Förderung ruht und kostet nichts.")}</>}
            </p>
          ) : null}
          <Protection base={base} planet={planet} data={data} run={run} />
          <MarketFee base={base} planet={planet} data={data} run={run} />
          <Factories base={base} planet={planet} data={data} now={now} run={run} />
          {base.stacks.length ? (
            <ul>
              {base.stacks.map((stack) => (
                <li key={stack.id}>
                  <span>{t(stack.name)}</span>
                  <span>{stack.quantity}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t("Das Lager ist leer.")}</p>
          )}
          {!planet.rights.goods ? null : near.length ? (
            <details>
              <summary>{t("Waren verladen")}</summary>
              {planet.owner.type === "crew" ? (
                <p>{t("Eingelagerte Waren gehören der Crew.")}</p>
              ) : null}
              <GoodsForm
                action="store"
                run={goods}
                targets={[]}
                sources={near.flatMap((container) =>
                  container.stacks.map((stack) => ({
                    containerId: container.id,
                    label: `${line(stack)}, ${label(container)}`,
                    stack,
                  })),
                )}
              />
              <GoodsForm
                action="take"
                run={goods}
                targets={near.map((entry) => ({ id: entry.id, label: label(entry) }))}
                sources={base.stacks.map((stack) => ({
                  containerId: "",
                  label: line(stack),
                  stack,
                }))}
              />
            </details>
          ) : (
            <p>{t("Zum Verladen muss eines deiner Schiffe im System sein.")}</p>
          )}
          {planet.rights.build ? (
            <details>
              <summary>{t("Ausbauen und umbenennen")}</summary>
              {extensions.length < planet.maxModules ? (
                <>
                  <BuildButton
                    label={t("Lagermodul bauen")}
                    cost={data.costs.storage}
                    ship={ship}
                    planet={planet}
                    data={data}
                    disabled={construction !== undefined}
                    onBuild={(shipId) => void extend("storage", shipId)}
                  />
                  <BuildButton
                    label={t("Förderanlage bauen")}
                    cost={data.costs.extractor}
                    ship={ship}
                    planet={planet}
                    data={data}
                    disabled={construction !== undefined}
                    onBuild={(shipId) => void extend("extractor", shipId)}
                  />
                  <BuildButton
                    label={t("Fabrik bauen")}
                    cost={data.costs.factory}
                    ship={ship}
                    planet={planet}
                    data={data}
                    disabled={construction !== undefined}
                    onBuild={(shipId) => void extend("factory", shipId)}
                  />
                  <BuildButton
                    label={t("Geschützturm bauen")}
                    cost={data.costs.defense}
                    ship={ship}
                    planet={planet}
                    data={data}
                    disabled={construction !== undefined}
                    onBuild={(shipId) => void extend("defense", shipId)}
                  />
                  {extensions.some((module) => module.kind === "trade") ? null : (
                    <BuildButton
                      label={t("Handelsmodul bauen")}
                      cost={data.costs.trade}
                      ship={ship}
                      planet={planet}
                      data={data}
                      disabled={construction !== undefined}
                      onBuild={(shipId) => void extend("trade", shipId)}
                    />
                  )}
                  {planet.owner.type === "crew" ? (
                    <BuildButton
                      label={t("Labor bauen")}
                      cost={data.costs.lab}
                      ship={ship}
                      planet={planet}
                      data={data}
                      disabled={construction !== undefined}
                      onBuild={(shipId) => void extend("lab", shipId)}
                    />
                  ) : null}
                </>
              ) : (
                <p>{t("Diese Basis ist voll ausgebaut.")}</p>
              )}
              <form
                className="crew-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run("rename", { baseId: base.id, name }, t("Änderung gespeichert."));
                }}
              >
                <label>
                  {t("Name der Basis")}
                  <input
                    value={name}
                    maxLength={40}
                    onChange={(event) => setName(event.target.value)}
                  />
                </label>
                <button type="submit" disabled={!name.trim() || name.trim() === base.name}>
                  {t("Umbenennen")}
                </button>
              </form>
              {demolishable.length ? (
                <details>
                  <summary>{t("Module abreißen")}</summary>
                  <p>{t("Das Material geht verloren.")}</p>
                  <ul>
                    {demolishable.map((module) => (
                      <li key={module.id}>
                        <span>{moduleNames[module.kind]}</span>
                        <button
                          type="button"
                          onClick={() =>
                            void run(
                              "demolish",
                              { baseId: base.id, moduleId: module.id },
                              t("Modul abgerissen."),
                            )
                          }
                        >
                          {t("Abreißen")}
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              ) : null}
            </details>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

function TraitNote({ trait }: { trait: PlanetTrait | null }) {
  const words = useTraitWords();
  if (!trait) return null;
  const { title, effect, base } = words(trait);
  return (
    <span>
      <strong>{title}.</strong> {effect} {base}
    </span>
  );
}

function PlanetCard({
  planet,
  ship,
  data,
  now,
  run,
}: {
  planet: OwnPlanet;
  ship: Ship | undefined;
  data: Bases;
  now: number;
  run: Run;
}) {
  const t = useTranslation();
  const [name, setName] = useState("");
  // A landing zone that was chosen on the surface.
  const wantedSite = useSearchParams()[0].get("site");
  const { x, y, z } = planet.sector;
  const place = new URLSearchParams({
    x: String(x),
    y: String(y),
    z: String(z),
    systemId: planet.systemId,
  }).toString();
  return (
    <article className="market-station">
      <h2>{bodyName(planet.systemName, planet)}</h2>
      <p>
        {planet.owner.type === "crew" ? (
          <>
            {t("Crew")} {planet.owner.name} ·{" "}
          </>
        ) : null}
        {bodyType(t, planet.type, planet.moonIndex)} ·{" "}
        <Link to={"/system?" + place}>{t("System ansehen")}</Link> ·{" "}
        <Link to={`/planet?${place}&planetId=${planet.planetId}`}>{t("Oberfläche ansehen")}</Link>
      </p>
      {planet.trait ? (
        <p>
          <TraitNote trait={planet.trait} />
        </p>
      ) : null}
      {planet.status === "reserved" ? (
        <p role="status">
          {planet.owner.type === "crew"
            ? t("Reserviert. Der Planet gehört der Crew, wenn das Schiff im System bleibt, noch")
            : t("Reserviert. Der Planet gehört dir, wenn dein Schiff im System bleibt, noch")}{" "}
          {formatDuration((Date.parse(planet.completesAt) - now) / 1_000)}.
        </p>
      ) : null}
      {planet.bases.map((base) => (
        <BaseCard
          key={base.id}
          base={base}
          planet={planet}
          ship={ship}
          data={data}
          now={now}
          run={run}
        />
      ))}
      {planet.rights.build && planet.freeSites.length ? (
        <details
          open={
            planet.bases.length === 0 || planet.freeSites.some((entry) => entry.id === wantedSite)
          }
        >
          <summary>
            {t("Neue Basis bauen")} ({planet.freeSites.length}{" "}
            {planet.freeSites.length === 1 ? t("freier Bauplatz") : t("freie Bauplätze")})
          </summary>
          <label className="base-name">
            {t("Name der Basis")}{" "}
            <input value={name} maxLength={40} onChange={(event) => setName(event.target.value)} />
          </label>
          {(["surface", "orbital"] as const).map((kind) => {
            const site =
              planet.freeSites.find((entry) => entry.kind === kind && entry.id === wantedSite) ??
              planet.freeSites.find((entry) => entry.kind === kind);
            return site ? (
              <BuildButton
                key={kind}
                label={kind === "surface" ? t("Basis am Boden bauen") : t("Station im Orbit bauen")}
                cost={data.costs[kind]}
                ship={ship}
                planet={planet}
                data={data}
                disabled={!name.trim()}
                onBuild={(shipId) =>
                  void run(
                    "build",
                    { shipId, planetId: planet.planetId, site: site.id, name },
                    t("Bau begonnen."),
                  ).then((done) => done && setName(""))
                }
              />
            ) : null;
          })}
        </details>
      ) : null}
    </article>
  );
}

function Nearby({ data, run }: { data: Bases; run: Run }) {
  const t = useTranslation();
  const money = useMoney(data);
  const reserving = (type: "player" | "crew") =>
    data.planets.some((planet) => planet.status === "reserved" && planet.owner.type === type);
  const claimants = [
    { type: "player" as const, balance: data.balanceMinorUnits, label: t("Beanspruchen") },
    ...(data.crew?.mayClaim
      ? [
          {
            type: "crew" as const,
            balance: data.crew.balanceMinorUnits,
            label: t("Für die Crew beanspruchen"),
          },
        ]
      : []),
  ];
  return (
    <>
      {data.nearby.map((system) => {
        const ship = system.ships.find((entry) => entry.beacons > 0);
        return (
          <article className="market-station" key={system.systemName}>
            <h2>
              {t("Planeten und Monde in der Nähe")}: {system.systemName}
            </h2>
            {!system.charted ? (
              <p>{t("Scanne das System zuerst mit deinem Schiff.")}</p>
            ) : system.planets.length === 0 ? (
              <p>{t("Dieses System hat keine Planeten.")}</p>
            ) : (
              <>
                <p>
                  {t(
                    "Zum Beanspruchen braucht ein Schiff im System eine Besitzbake im Frachtraum. Es muss so lange bleiben:",
                  )}{" "}
                  {formatDuration(data.claimSeconds)}.{" "}
                  {ship ? null : (
                    <Link to="/ships">{t("Besitzbaken stellst du in der Werkstatt her.")}</Link>
                  )}
                </p>
                <ul>
                  {system.planets.map((planet) => (
                    <li key={planet.planetId}>
                      <div>
                        <strong>
                          {bodyName(system.systemName, planet)}:{" "}
                          {bodyType(t, planet.type, planet.moonIndex)}
                        </strong>
                        <span>
                          {planet.sites} {planet.sites === 1 ? t("Bauplatz") : t("Bauplätze")} ·{" "}
                          {t("Gebühr")}: {money(planet.feeMinorUnits)}
                        </span>
                        <TraitNote trait={planet.trait} />
                      </div>
                      {planet.claim ? (
                        <span>
                          {planet.claim.status === "owned" ? t("Gehört") : t("Reserviert für")}{" "}
                          {planet.claim.ownerName ?? t("Unbekannt")}
                        </span>
                      ) : (
                        <div className="base-claims">
                          {claimants.map(({ type, balance, label }) => (
                            <button
                              key={type}
                              type="button"
                              disabled={
                                !ship ||
                                reserving(type) ||
                                BigInt(balance) < BigInt(planet.feeMinorUnits)
                              }
                              onClick={() =>
                                ship &&
                                void run(
                                  "claim",
                                  {
                                    shipId: ship.id,
                                    planetId: planet.planetId,
                                    forCrew: type === "crew",
                                  },
                                  t("Planet reserviert."),
                                )
                              }
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </article>
        );
      })}
    </>
  );
}

export function BasesPage() {
  const t = useTranslation();
  const { csrfToken } = useAuth();
  const { data, loading, error, reload } = useApiResource<Bases>("/api/bases");
  const [feedback, setFeedback] = useState("");
  const [actionError, setActionError] = useState("");
  const [now, setNow] = useState(() => Date.now());
  const busy = useRef(false);
  useLiveReload(["events", "crew"], reload, refreshMs);

  // Count down by the server's clock and look again when the next work is done.
  useEffect(() => {
    if (!data) return;
    const offset = Date.parse(data.serverTime) - Date.now();
    const tick = () => setNow(Date.now() + offset);
    tick();
    const clock = window.setInterval(tick, 1_000);
    const ends = data.planets.flatMap((planet) => [
      ...(planet.status === "reserved" ? [Date.parse(planet.completesAt)] : []),
      ...planet.bases.flatMap((base) =>
        base.modules
          .filter((module) => !module.completed)
          .map((module) => Date.parse(module.finishesAt)),
      ),
      ...planet.bases.flatMap((base) => base.jobs.map((job) => Date.parse(job.finishesAt))),
    ]);
    const wait = Math.min(...ends) - Date.parse(data.serverTime) + 500;
    const timer = Number.isFinite(wait)
      ? window.setTimeout(() => void reload(), Math.min(Math.max(wait, 1_000), 3_600_000))
      : undefined;
    return () => {
      window.clearInterval(clock);
      window.clearTimeout(timer);
    };
  }, [data, reload]);

  const run: Run = async (action, body, success) => {
    if (!csrfToken || busy.current) return false;
    busy.current = true;
    setFeedback("");
    setActionError("");
    try {
      await apiRequest("/api/bases/" + action, { method: "POST", csrfToken, body });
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
  /** The ship in the system with the most cargo, since it most likely brings the materials. */
  const shipIn = (systemId: string): Ship | undefined =>
    data?.containers
      .filter((container) => container.shipId !== null && container.systemId === systemId)
      .map((container) => ({
        id: container.shipId!,
        name: container.name ?? "",
        stacks: container.stacks,
      }))
      .sort((left, right) => cargo(right) - cargo(left))[0];

  return (
    <section className="market-page social-page">
      <header>
        <div className="eyebrow">{t("STANDORTE")}</div>
        <h1>{t("Stationen und Basen")}</h1>
        <p>{t("Beanspruche Planeten, baue Basen und lass sie Rohstoffe fördern.")}</p>
      </header>
      <NamingPanel key={data?.planets.length} onNamed={reload} />
      <p className="crew-feedback" role="status">
        {feedback}
      </p>
      {actionError || error ? (
        <p className="form-error" role="alert">
          {actionError || error?.message}
        </p>
      ) : null}
      {!data && loading ? <p role="status">{t("Standorte werden geladen …")}</p> : null}
      {data ? (
        <>
          <FirstBase data={data} />
          {data.planets.length === 0 ? <p>{t("Dir gehört noch kein Planet.")}</p> : null}
          {data.planets.map((planet) => (
            <PlanetCard
              key={planet.planetId}
              planet={planet}
              ship={shipIn(planet.systemId)}
              data={data}
              now={now}
              run={run}
            />
          ))}
          <Nearby data={data} run={run} />
        </>
      ) : null}
    </section>
  );
}

const cargo = (ship: Ship) => ship.stacks.reduce((sum, stack) => sum + stack.quantity, 0);

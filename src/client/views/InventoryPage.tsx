import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { ApiError, apiRequest } from "../api/http.js";
import { createIdempotencyKey } from "../api/idempotencyKey.js";
import { useApiResource } from "../api/useApiResource.js";
import { useAuth } from "../auth/AuthProvider.js";
import { usePreferences, useTranslation } from "../preferences/PreferencesProvider.js";
import {
  capacityPercent,
  fittingQuantity,
  planMoves,
  visibleStacks,
  type StackOrder,
  type StorageContainer,
  type StoredStack,
} from "./inventoryModel.js";

type Container = StorageContainer & {
  ownerType: "player" | "ship" | "crew" | "station" | "base";
  name: string | null;
  stacks: StoredStack[];
};
type InventoryResponse = {
  containers: Container[];
  expansion: { units: number; added: number; credits: number | null };
};
type Operation = { path: string; body: Record<string, unknown>; success: string };

const dragType = "application/x-spacetravel-stack";

function StackActions({
  stack,
  source,
  targets,
  saving,
  label,
  run,
}: {
  stack: StoredStack;
  source: Container;
  targets: Container[];
  saving: boolean;
  label: (container: Container) => string;
  run: (operation: Operation) => void;
}) {
  const t = useTranslation();
  const [targetId, setTargetId] = useState(targets[0]?.id ?? "");
  const [requestedMove, setMoveQuantity] = useState(stack.quantity);
  const [requestedSplit, setSplitQuantity] = useState(Math.floor(stack.quantity / 2));
  const target = targets.find((entry) => entry.id === targetId) ?? targets[0];
  const fits = target ? fittingQuantity(stack, target) : 0;
  const splittable = stack.quantity > 1;
  const moveQuantity = Math.min(Math.max(1, requestedMove), stack.quantity);
  const splitQuantity = Math.min(Math.max(1, requestedSplit), Math.max(1, stack.quantity - 1));

  function move(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!target) return;
    run({
      path: "/api/inventory/transfer",
      body: {
        sourceId: source.id,
        targetId: target.id,
        stackId: stack.id,
        quantity: moveQuantity,
      },
      success: t("Gegenstände wurden verschoben."),
    });
  }

  function split(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    run({
      path: "/api/inventory/split",
      body: { containerId: source.id, stackId: stack.id, quantity: splitQuantity },
      success: t("Stapel wurde geteilt."),
    });
  }

  return (
    <details>
      <summary>{t("Aktionen")}</summary>
      <form onSubmit={move}>
        <label>
          {t("Ziel")}
          <select value={target?.id ?? ""} onChange={(event) => setTargetId(event.target.value)}>
            {targets.map((entry) => (
              <option key={entry.id} value={entry.id}>
                {label(entry)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("Menge")}
          <input
            type="number"
            min={1}
            max={stack.quantity}
            value={moveQuantity}
            onChange={(event) => setMoveQuantity(event.target.valueAsNumber || 1)}
          />
        </label>
        <button type="submit" disabled={saving || !target || moveQuantity > fits}>
          {t("Verschieben")}
        </button>
        {moveQuantity > fits ? (
          <p>
            {t("Im Ziel ist nicht genug Platz. Passende Menge:")} {fits}{" "}
            {fits > 0 ? (
              <button type="button" onClick={() => setMoveQuantity(fits)}>
                {t("Passende Menge übernehmen")}
              </button>
            ) : null}
          </p>
        ) : null}
      </form>
      <form onSubmit={split}>
        <label>
          {t("Menge")}
          <input
            type="range"
            min={1}
            max={Math.max(1, stack.quantity - 1)}
            value={splitQuantity}
            disabled={!splittable}
            onChange={(event) => setSplitQuantity(event.target.valueAsNumber)}
          />
        </label>
        <label>
          {t("Menge")}
          <input
            type="number"
            min={1}
            max={Math.max(1, stack.quantity - 1)}
            value={splitQuantity}
            disabled={!splittable}
            onChange={(event) => setSplitQuantity(event.target.valueAsNumber || 1)}
          />
        </label>
        <button type="submit" disabled={saving || !splittable}>
          {t("Stapel teilen")}
        </button>
        {splittable ? null : (
          <p>{t("Der Stapel enthält nur eine Einheit und kann nicht geteilt werden.")}</p>
        )}
      </form>
    </details>
  );
}

export function InventoryPage() {
  const t = useTranslation();
  const { language } = usePreferences();
  const { csrfToken } = useAuth();
  const { data, loading, error, reload } = useApiResource<InventoryResponse>("/api/inventory");
  const [layout, setLayout] = useState<"list" | "grid">("list");
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [order, setOrder] = useState<StackOrder>("name");
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  // Kept after an unanswered request so that a manual retry cannot run the same action twice.
  const [pending, setPending] = useState<{ fingerprint: string; key: string } | null>(null);
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const [moveTo, setMoveTo] = useState("");
  const [dropTarget, setDropTarget] = useState("");
  const containers = data?.containers ?? [];
  const chosenStacks = containers.flatMap((source) =>
    source.stacks
      .filter((stack) => chosen.includes(stack.id))
      .map((stack) => ({ ...stack, source })),
  );
  const moveTarget = containers.find((entry) => entry.id === moveTo) ?? containers[0];
  const categories: Record<string, string> = {
    resource: t("Rohstoff"),
    material: t("Material"),
    component: t("Bauteil"),
    equipment: t("Ausrüstungsgegenstand"),
    consumable: t("Verbrauchsgut"),
    commodity: t("Handelsware"),
  };
  const label = (container: Container) => container.name ?? t("Persönliches Inventar");

  async function run(operation: Operation) {
    if (!csrfToken || saving) return;
    const fingerprint = JSON.stringify([operation.path, operation.body]);
    const key = pending?.fingerprint === fingerprint ? pending.key : createIdempotencyKey();
    setPending({ fingerprint, key });
    setSaving(true);
    setFeedback(null);
    setActionError(null);
    try {
      await apiRequest(operation.path, {
        method: "POST",
        csrfToken,
        body: { ...operation.body, idempotencyKey: key },
      });
      setPending(null);
      setFeedback(operation.success);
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

  /** Sends one request per stack. A stack that fits only in part is split by the server. */
  async function moveStacks(ids: readonly string[], target: Container | undefined) {
    if (!csrfToken || saving || !target) return;
    const stacks = containers
      .filter((source) => source.id !== target.id)
      .flatMap((source) =>
        source.stacks
          .filter((stack) => ids.includes(stack.id))
          .map((stack) => ({ ...stack, sourceId: source.id })),
      );
    const moves = planMoves(stacks, target);
    setFeedback(null);
    setActionError(null);
    if (!stacks.length) return;
    setSaving(true);
    try {
      for (const { stack, quantity } of moves) {
        await apiRequest("/api/inventory/transfer", {
          method: "POST",
          csrfToken,
          body: {
            sourceId: stack.sourceId,
            targetId: target.id,
            stackId: stack.id,
            quantity,
            idempotencyKey: createIdempotencyKey(),
          },
        });
      }
      const complete =
        moves.length === stacks.length &&
        moves.every(({ stack, quantity }) => quantity === stack.quantity);
      setFeedback(
        complete
          ? t("Gegenstände wurden verschoben.")
          : t("Im Ziel war nicht genug Platz für alles. Der Rest blieb liegen."),
      );
    } catch (cause) {
      setActionError(
        cause instanceof Error ? cause.message : t("Aktion konnte nicht ausgeführt werden."),
      );
    } finally {
      setChosen([]);
      await reload();
      setSaving(false);
    }
  }

  return (
    <section className="inventory-page">
      <header className="inventory-heading">
        <div>
          <div className="eyebrow">{t("LAGER UND FRACHT")}</div>
          <h1>{t("Inventar und Lager")}</h1>
          <p>
            {t(
              "Verwalte Gegenstände in deinem persönlichen Inventar und in den Frachträumen deiner Schiffe.",
            )}
          </p>
        </div>
        <div className="inventory-heading-actions" role="group" aria-label={t("Darstellung")}>
          <button type="button" aria-pressed={layout === "list"} onClick={() => setLayout("list")}>
            {t("Liste")}
          </button>
          <button type="button" aria-pressed={layout === "grid"} onClick={() => setLayout("grid")}>
            {t("Raster")}
          </button>
        </div>
      </header>

      {loading && !data ? <p role="status">{t("Inventar wird geladen …")}</p> : null}
      {error ? (
        <div className="inventory-error" role="alert">
          <span>{error.message}</span>
          <button type="button" onClick={() => void reload()}>
            {t("Erneut versuchen")}
          </button>
        </div>
      ) : null}
      {actionError ? (
        <div className="inventory-error" role="alert">
          {actionError}
        </div>
      ) : null}
      {feedback ? (
        <p className="inventory-feedback" role="status">
          {feedback}
        </p>
      ) : null}

      {data ? (
        <>
          <div className="inventory-filters" role="group" aria-label={t("Gegenstände filtern")}>
            <label>
              {t("Suche")}
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <label>
              {t("Kategorie")}
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option value="">{t("Alle Kategorien")}</option>
                {Object.entries(categories).map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              {t("Sortierung")}
              <select
                value={order}
                onChange={(event) => setOrder(event.target.value as StackOrder)}
              >
                <option value="name">{t("Name")}</option>
                <option value="quantity">{t("Menge")}</option>
                <option value="weight">{t("Gewicht")}</option>
              </select>
            </label>
          </div>
          {chosenStacks.length && moveTarget ? (
            <div className="inventory-filters" role="group" aria-label={t("Auswahl verschieben")}>
              <strong>
                {chosenStacks.length} {t("ausgewählt")}
              </strong>
              <label>
                {t("Ziel")}
                <select value={moveTarget.id} onChange={(event) => setMoveTo(event.target.value)}>
                  {containers.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      {label(entry)}
                    </option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                className="primary-button"
                disabled={
                  saving ||
                  !csrfToken ||
                  chosenStacks.every((stack) => stack.source.id === moveTarget.id)
                }
                onClick={() => void moveStacks(chosen, moveTarget)}
              >
                {t("Auswahl verschieben")}
              </button>
              <button type="button" className="secondary-button" onClick={() => setChosen([])}>
                {t("Auswahl aufheben")}
              </button>
            </div>
          ) : null}
          <section
            className={
              "inventory-cargo-list " + (layout === "grid" ? "grid-layout" : "list-layout")
            }
            aria-label={t("Lagerbestand")}
          >
            {containers.map((container) => {
              const stacks = visibleStacks(container.stacks, { search, category, order });
              const capacities = [
                {
                  name: t("Gewicht"),
                  used: container.usedWeightGrams / 1_000,
                  capacity: container.capacityWeightGrams / 1_000,
                  unit: "kg",
                },
                {
                  name: t("Volumen"),
                  used: container.usedVolumeCm3 / 1_000_000,
                  capacity: container.capacityVolumeCm3 / 1_000_000,
                  unit: "m³",
                },
              ];
              return (
                <article
                  className={
                    "inventory-cargo-card" + (dropTarget === container.id ? " drop-target" : "")
                  }
                  key={container.id}
                  onDragOver={(event) => {
                    if (!event.dataTransfer.types.includes(dragType)) return;
                    event.preventDefault();
                    setDropTarget(container.id);
                  }}
                  onDragLeave={() => setDropTarget("")}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDropTarget("");
                    const id = event.dataTransfer.getData(dragType);
                    void moveStacks(chosen.includes(id) ? chosen : [id], container);
                  }}
                >
                  <div className="inventory-cargo-card-heading">
                    <div>
                      <span className="eyebrow">
                        {container.ownerType === "ship"
                          ? t("SCHIFFSLAGER")
                          : t("PERSÖNLICHES LAGER")}
                      </span>
                      <h2>{label(container)}</h2>
                    </div>
                    {container.ownerType === "ship" ? (
                      <Link to="/ships">{t("Schiff öffnen")} ↗</Link>
                    ) : null}
                  </div>
                  {capacities.map((entry) => (
                    <div key={entry.unit}>
                      <div className="inventory-capacity-label">
                        <strong>
                          {entry.used.toLocaleString(language)} /{" "}
                          {entry.capacity.toLocaleString(language)} {entry.unit}
                        </strong>
                        <span>{entry.name}</span>
                      </div>
                      <div
                        className="inventory-capacity-track"
                        role="progressbar"
                        aria-label={entry.name}
                        aria-valuemin={0}
                        aria-valuemax={entry.capacity}
                        aria-valuenow={entry.used}
                      >
                        <span
                          style={{ width: capacityPercent(entry.used, entry.capacity) + "%" }}
                        />
                      </div>
                    </div>
                  ))}
                  {container.ownerType === "player" && data.expansion.credits !== null ? (
                    <button
                      type="button"
                      className="secondary-button"
                      disabled={saving || !csrfToken}
                      onClick={() =>
                        void run({
                          path: "/api/inventory/expansion",
                          body: { units: data.expansion.units },
                          success: t("Dein Inventar ist jetzt größer."),
                        })
                      }
                    >
                      {t("An einer Station erweitern")}: +{data.expansion.added} t,{" "}
                      {data.expansion.credits.toLocaleString(language)} {t("Credits")}
                    </button>
                  ) : null}
                  {stacks.length ? (
                    <label className="inventory-select-all">
                      <input
                        type="checkbox"
                        checked={stacks.every((stack) => chosen.includes(stack.id))}
                        onChange={(event) => {
                          const ids = stacks.map((stack) => stack.id);
                          const others = chosen.filter((id) => !ids.includes(id));
                          setChosen(event.target.checked ? [...others, ...ids] : others);
                        }}
                      />
                      {t("Alle angezeigten auswählen")}
                    </label>
                  ) : null}
                  {stacks.length ? (
                    <ul className="inventory-stacks">
                      {stacks.map((stack) => (
                        <li
                          className="inventory-stack"
                          key={stack.id}
                          draggable
                          onDragStart={(event) => {
                            event.dataTransfer.setData(dragType, stack.id);
                            event.dataTransfer.effectAllowed = "move";
                          }}
                        >
                          <div className="inventory-stack-heading">
                            <label className="inventory-choice">
                              <input
                                type="checkbox"
                                checked={chosen.includes(stack.id)}
                                onChange={(event) =>
                                  setChosen(
                                    event.target.checked
                                      ? [...chosen, stack.id]
                                      : chosen.filter((id) => id !== stack.id),
                                  )
                                }
                              />
                              <strong>{t(stack.name)}</strong>
                            </label>
                            <span>× {stack.quantity.toLocaleString(language)}</span>
                          </div>
                          <p>
                            {categories[stack.category] ?? stack.category} ·{" "}
                            {((stack.quantity * stack.unitWeightGrams) / 1_000).toLocaleString(
                              language,
                            )}{" "}
                            kg
                          </p>
                          <StackActions
                            stack={stack}
                            source={container}
                            targets={containers.filter((entry) => entry.id !== container.id)}
                            saving={saving}
                            label={label}
                            run={(operation) => void run(operation)}
                          />
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="inventory-empty">
                      {container.stacks.length
                        ? t("Kein Gegenstand entspricht dem Filter.")
                        : t("Dieses Lager ist leer.")}
                    </p>
                  )}
                </article>
              );
            })}
          </section>
        </>
      ) : null}
    </section>
  );
}

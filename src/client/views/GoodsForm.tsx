import { useRef, useState, type FormEvent } from "react";
import { useTranslation } from "../preferences/PreferencesProvider.js";

type Stack = { id: string; name: string; quantity: number };

/** Moves one stack, or part of it, between a shared or remote storage and an own container. */
export function GoodsForm({
  action,
  sources,
  targets,
  run,
}: {
  action: "store" | "take";
  sources: Array<{ containerId: string; label: string; stack: Stack }>;
  targets: Array<{ id: string; label: string }>;
  run: (action: string, body: Record<string, unknown>, success: string) => Promise<boolean>;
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

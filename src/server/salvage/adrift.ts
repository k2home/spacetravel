import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import type { Danger } from "../combat/rules.js";
import type { SystemLocation } from "../navigation/travel.js";
import { isProtected } from "../ships/lossRules.js";
import { drifting, salvageConfig } from "./rules.js";

/** Call it before the hold is emptied. Part of its content stays near the destination. */
export async function setAdrift(
  tx: TransactionSql,
  input: {
    readonly owner: { readonly type: "player" | "crew"; readonly id: string };
    readonly holdId: string;
    readonly location: SystemLocation;
    readonly danger: Danger;
    /** A vault saves these goods, so they are not lost. */
    readonly vault: boolean;
    readonly now: Date;
  },
): Promise<void> {
  const cargo = await tx<Array<{ item_id: string; quantity: number; category: string }>>`
    SELECT stack.item_id, sum(stack.quantity)::int AS quantity, min(item.category) AS category
    FROM inventory_stacks stack JOIN item_definitions item
      ON item.item_id = stack.item_id AND item.version = stack.definition_version
    WHERE stack.container_id = ${input.holdId}::uuid AND stack.attributes = '{}'::jsonb
      -- Goods of a client are gone for good.
      AND stack.item_id NOT LIKE 'mission.%' AND stack.item_id NOT LIKE 'contract.%'
    GROUP BY stack.item_id ORDER BY stack.item_id`;
  const open = cargo.filter((entry) => !input.vault || !isProtected(entry.category));
  const goods = drifting(
    open.map((entry) => ({ itemId: entry.item_id, quantity: entry.quantity })),
  );
  if (goods.length === 0) return;
  const { hours, robustCategories, robustFactor } = salvageConfig;
  const robust = open.some((entry) =>
    (robustCategories as readonly string[]).includes(entry.category),
  );
  const factor = robust ? robustFactor : 1;
  const after = (count: number) =>
    new Date(input.now.getTime() + count * factor * 3_600_000).toISOString();
  const { owner, location } = input;
  await tx`INSERT INTO lost_cargo (id, owner_type, owner_id, system_id, location, goods, lost_at,
      protected_until, expires_at)
    VALUES (${randomUUID()}::uuid, ${owner.type}, ${owner.id}, ${location.systemId},
      ${JSON.stringify(location)}::text::jsonb, ${JSON.stringify(goods)}::text::jsonb,
      ${input.now.toISOString()}, ${after(hours[input.danger].protected)},
      ${after(hours[input.danger].total)})`;
}

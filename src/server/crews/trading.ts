import { randomUUID } from "node:crypto";
import type { TransactionSql } from "postgres";
import { announceExpense } from "./notices.js";
import { salvagePrice } from "./salvage.js";

export interface CrewBooks {
  readonly crews: ReadonlyArray<{ readonly id: string; readonly before: string }>;
}

/**
 * Locks the crews that take part in a trade. Everything they gain or pay until `closeBooks` ends
 * up in their cash books, whatever the trade consists of.
 */
export async function openBooks(
  tx: TransactionSql,
  crewIds: readonly string[],
): Promise<CrewBooks> {
  if (crewIds.length === 0) return { crews: [] };
  await tx`SELECT 1 FROM crews WHERE id = ANY(${[...crewIds]}::uuid[]) ORDER BY id FOR UPDATE`;
  return { crews: await balances(tx, crewIds) };
}

export async function closeBooks(
  tx: TransactionSql,
  books: CrewBooks,
  /** The member who traded, and for which crew. */
  member?: { readonly crewId: string; readonly playerId: string },
  kind: "trade" | "ship" = "trade",
): Promise<void> {
  if (books.crews.length === 0) return;
  const after = await balances(
    tx,
    books.crews.map((crew) => crew.id),
  );
  for (const { id, before } of books.crews) {
    const balance = after.find((crew) => crew.id === id)!.before;
    const change = BigInt(balance) - BigInt(before);
    if (change === 0n) continue;
    const playerId = member?.crewId === id ? member.playerId : null;
    const now = new Date();
    await tx`INSERT INTO crew_transactions
      (id, crew_id, player_id, amount_minor_units, created_at, kind)
      VALUES (${randomUUID()}::uuid, ${id}::uuid, ${playerId}::uuid, ${change.toString()},
        ${now.toISOString()}, ${kind})`;
    if (change < 0n && playerId) await announceExpense(tx, id, -change, BigInt(before), now);
  }
}

const balances = (tx: TransactionSql, crewIds: readonly string[]) =>
  tx<Array<{ id: string; before: string }>>`
    SELECT owner_id AS id, balance_minor_units::text AS before FROM currency_accounts
    WHERE owner_type = 'crew' AND owner_id = ANY(${[...crewIds]}::text[]) ORDER BY id`;

/**
 * Closes all offers of a dissolving crew. Goods in them are sold like its other stock, money
 * reserved for purchases comes back. The crew row must be locked, accounts must not be yet.
 */
export async function closeOffers(
  tx: TransactionSql,
  crewId: string,
): Promise<{ readonly goods: bigint; readonly reserved: bigint }> {
  const offers = await tx<
    Array<{ id: string; side: string; item_id: string; price: string; open: number; held: number }>
  >`SELECT offer.id, offer.offer_side AS side, offer.item_id,
      offer.unit_price_minor_units::text AS price,
      CASE WHEN offer.status = 'open' THEN offer.remaining_quantity ELSE 0 END AS open,
      COALESCE((SELECT quantity FROM market_offer_escrow WHERE offer_id = offer.id), 0) AS held
    FROM market_offers offer JOIN market_shops shop ON shop.id = offer.shop_id
    WHERE shop.owner_type = 'crew' AND shop.owner_id = ${crewId} ORDER BY offer.id FOR UPDATE`;
  const ids = offers.map((offer) => offer.id);
  await tx`DELETE FROM market_offer_escrow WHERE offer_id = ANY(${ids}::uuid[])`;
  await tx`UPDATE market_offers SET remaining_quantity = 0, status = 'cancelled',
    revision = revision + 1, updated_at = now()
    WHERE id = ANY(${ids}::uuid[]) AND status = 'open'`;
  return {
    goods: offers.reduce(
      (sum, offer) => sum + salvagePrice(offer.item_id) * BigInt(offer.held),
      0n,
    ),
    reserved: offers.reduce(
      (sum, offer) => (offer.side === "buy" ? sum + BigInt(offer.price) * BigInt(offer.open) : sum),
      0n,
    ),
  };
}

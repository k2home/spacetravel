import { randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { dangerOf } from "../combat/rules.js";
import type { CrewService } from "../crews/service.js";
import type { InventoryService } from "../inventory/service.js";
import { secureRandom, type SystemLocation } from "../navigation/travel.js";
import type { GalaxyWorldService } from "../world/service.js";
import { defenseConfig, defenseOf, raidStrength, withstands } from "./defense.js";
import { notifyOwner } from "./notices.js";
import { eachDue } from "../dueWork.js";

interface RaidedBase {
  id: string;
  name: string;
  owner_type: "player" | "crew";
  owner_id: string;
  system_id: string;
  location: SystemLocation;
  orbital_index: number;
  moon_index: number | null;
}

/**
 * NPC pirates attack bases outside of protected space. Sensors announce every raid, so owners and
 * the rules of a crew have time to react. There are no attacks by other players.
 */
export class RaidService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly inventory: InventoryService,
    private readonly crews: CrewService,
    private readonly now: () => Date = () => new Date(),
    private readonly random: () => number = secureRandom,
  ) {}

  /** Safe to run in several processes. */
  async settle(): Promise<void> {
    const now = this.now().toISOString();
    const raids = await this.sql<Array<{ id: string; base_id: string }>>`SELECT id, base_id
      FROM base_raids WHERE status = 'announced' AND strikes_at <= ${now} ORDER BY strikes_at, id`;
    await eachDue(
      this.sql,
      "base-raid",
      raids,
      (raid) => raid.id,
      (raid) => this.withBase(raid.base_id, (tx, base) => this.strike(tx, base, raid.id)),
    );
    const due = await this.sql<Array<{ id: string }>>`SELECT id FROM bases
      WHERE raid_check_at <= ${now} ORDER BY raid_check_at, id`;
    await eachDue(
      this.sql,
      "base-raid-check",
      due,
      ({ id }) => id,
      ({ id }) => this.withBase(id, (tx, base) => this.look(tx, base)),
    );
  }

  /** Pirates decide whether the base is worth a raid. */
  private async look(tx: TransactionSql, base: RaidedBase): Promise<void> {
    const now = this.now();
    const next = new Date(now.getTime() + defenseConfig.checkHours * 3_600_000).toISOString();
    const [due] = await tx<
      Array<{ protected_until: Date | string | null }>
    >`UPDATE bases SET raid_check_at = ${next}
      WHERE id = ${base.id}::uuid AND raid_check_at <= ${now.toISOString()} RETURNING protected_until`;
    const [open] = await tx`SELECT 1 FROM base_raids
      WHERE base_id = ${base.id}::uuid AND status = 'announced'`;
    const [built] = await tx<Array<{ core: boolean; extensions: number }>>`
      SELECT coalesce(bool_or(kind = 'core'), false) AS core,
        count(*) FILTER (WHERE kind <> 'core')::int AS extensions
      FROM base_modules WHERE base_id = ${base.id}::uuid AND completed`;
    if (!due || open || !built?.core) return;
    const { npcPresence } = this.galaxy.getSystem(base.location.sector, base.system_id);
    const danger = dangerOf(base.location, npcPresence);
    const guarded = due.protected_until !== null && new Date(due.protected_until) > now;
    const factor = guarded ? defenseConfig.protection.raidFactor : 1;
    if (this.random() >= defenseConfig.raidChance[danger] * factor) return;
    const id = randomUUID();
    const strength = raidStrength(danger, built.extensions, this.random);
    const strikesAt = new Date(now.getTime() + defenseConfig.warningHours * 3_600_000);
    await tx`INSERT INTO base_raids (id, base_id, strength, announced_at, strikes_at)
      VALUES (${id}::uuid, ${base.id}::uuid, ${strength}, ${now.toISOString()},
        ${strikesAt.toISOString()})`;
    await notifyOwner(tx, base, "base.raid.announced", id, now, { baseName: base.name });
    await this.log(tx, base, "raid.announced");
  }

  private async strike(tx: TransactionSql, base: RaidedBase, raidId: string): Promise<void> {
    const [raid] = await tx<Array<{ strength: number; strikes_at: Date | string }>>`
      SELECT strength, strikes_at FROM base_raids
      WHERE id = ${raidId}::uuid AND status = 'announced' FOR UPDATE`;
    if (!raid) return;
    const at = new Date(raid.strikes_at);
    const target = {
      baseId: base.id,
      systemId: base.system_id,
      ownerType: base.owner_type,
      ownerId: base.owner_id,
    };
    const { total } = await defenseOf(tx, target, at);
    const won = withstands(total, raid.strength, this.random);
    const stolen = won ? [] : await this.plunder(tx, base, raidId);
    const outcome = { defense: Math.round(total), stolen };
    await tx`UPDATE base_raids SET status = ${won ? "won" : "lost"},
      outcome = ${JSON.stringify(outcome)}::text::jsonb WHERE id = ${raidId}::uuid`;
    const type = won ? "base.raid.won" : "base.raid.lost";
    await notifyOwner(tx, base, type, raidId, at, { baseName: base.name });
    await this.log(tx, base, won ? "raid.won" : "raid.lost");
  }

  /** The pirates take a share of every good, but nothing that is unique. */
  private async plunder(tx: TransactionSql, base: RaidedBase, raidId: string) {
    const stock = await tx<Array<{ container_id: string; item_id: string; quantity: number }>>`
      SELECT stack.container_id, stack.item_id, sum(stack.quantity)::int AS quantity
      FROM inventory_stacks stack JOIN inventory_containers container
        ON container.id = stack.container_id
      WHERE container.owner_type = 'base' AND container.owner_id = ${base.id}
        AND stack.attributes = '{}'::jsonb
      GROUP BY stack.container_id, stack.item_id ORDER BY stack.item_id`;
    const stolen: Array<{ itemId: string; quantity: number }> = [];
    for (const { container_id: containerId, item_id: itemId, quantity: all } of stock) {
      const quantity = Math.floor(all * defenseConfig.lossShare);
      if (quantity === 0) continue;
      await this.inventory.take(tx, {
        containerId,
        actor: { type: base.owner_type, id: base.owner_id },
        authorizedAs: { type: "base", id: base.id },
        itemId,
        quantity,
        operationKey: `base-raid:${raidId}:${itemId}`,
        eventType: "items.stolen",
        metadata: { baseId: base.id, raidId },
      });
      stolen.push({ itemId, quantity });
    }
    return stolen;
  }

  /** Crew actions lock the crew before the base. */
  private async withBase(
    baseId: string,
    action: (tx: TransactionSql, base: RaidedBase) => Promise<void>,
  ): Promise<void> {
    await this.sql.begin(async (tx) => {
      const [claim] = await tx<Array<{ owner_type: string; owner_id: string }>>`
        SELECT owner_type, owner_id FROM planet_claims
        WHERE planet_id = (SELECT planet_id FROM bases WHERE id = ${baseId}::uuid)`;
      if (claim?.owner_type === "crew") {
        await tx`SELECT 1 FROM crews WHERE id = ${claim.owner_id}::uuid FOR UPDATE`;
      }
      const [base] = await tx<RaidedBase[]>`SELECT base.id, base.name, claim.owner_type,
          claim.owner_id, claim.system_id, claim.location, claim.orbital_index,
          claim.moon_index
        FROM bases base JOIN planet_claims claim ON claim.planet_id = base.planet_id
        WHERE base.id = ${baseId}::uuid FOR UPDATE OF base`;
      if (base) await action(tx, base);
    });
  }

  private async log(tx: TransactionSql, base: RaidedBase, type: string): Promise<void> {
    if (base.owner_type === "crew") {
      await this.crews.log(tx, base.owner_id, "decision", type, "", base.name);
    }
  }
}

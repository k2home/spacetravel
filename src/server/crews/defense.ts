import type { Sql, TransactionSql } from "postgres";
import { defenseConfig, defenseOf, hireGuards, type Defense } from "../bases/defense.js";
import { dangerOf, type Danger } from "../combat/rules.js";
import { AppError } from "../errors.js";
import { tradeConfig } from "../market/trade.js";
import type { SystemLocation } from "../navigation/travel.js";
import type { GalaxyWorldService } from "../world/service.js";
import type { CrewOperationService } from "./operations.js";
import type { CrewActor, CrewRight, CrewService } from "./service.js";
import { eachDue } from "../dueWork.js";

export type Response = "never" | "needed" | "always";
interface Rules {
  readonly respond: Response;
  /** Highest price of a single measure. */
  readonly max_cost: string;
  readonly guards: number;
}
export interface OpenRaid {
  readonly id: string;
  readonly base_id: string;
  readonly base_name: string;
  readonly strength: number;
  readonly strikes_at: Date | string;
  readonly system_id: string;
  readonly location: SystemLocation;
  readonly danger: Danger;
}

const noRules: Rules = { respond: "never", max_cost: "0", guards: 0 };

/** From here on the defenders win in any case. */
const certain = (raid: OpenRaid) => raid.strength / defenseConfig.lowestShare;

/**
 * Joint defence of the bases of a crew. The rules react without anybody being online. They and all
 * measures belong to the crew, so they stay when the member who set them up leaves.
 */
export class CrewDefenseService {
  constructor(
    private readonly sql: Sql,
    private readonly crews: CrewService,
    private readonly galaxy: GalaxyWorldService,
    private readonly operations: CrewOperationService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async overview(playerId: string) {
    return this.crews.act(playerId, async (tx, actor) => {
      const crewId = actor.crew.id;
      const rules = await this.rules(tx, crewId);
      const fleets = await tx<Array<{ id: string; name: string; defends: boolean }>>`
        SELECT id, name, defends FROM crew_fleets WHERE crew_id = ${crewId}::uuid
        ORDER BY lower(name), id`;
      const raids = [];
      for (const raid of await this.raids(tx, crewId)) {
        const defense = await this.defense(tx, crewId, raid);
        const options = [];
        for (const fleet of fleets) {
          const quote = await this.operations.defenseQuote(tx, crewId, fleet.id, raid);
          if (quote) options.push({ fleetId: fleet.id, name: fleet.name, ...quote });
        }
        raids.push({
          id: raid.id,
          baseId: raid.base_id,
          baseName: raid.base_name,
          systemName: raid.location.name,
          strength: raid.strength,
          strikesAt: new Date(raid.strikes_at).toISOString(),
          defense,
          options,
        });
      }
      const history = await tx<
        Array<{ id: string; name: string; status: "won" | "lost"; strikes_at: Date | string }>
      >`SELECT raid.id, base.name, raid.status, raid.strikes_at FROM base_raids raid
        JOIN bases base ON base.id = raid.base_id
        JOIN planet_claims claim ON claim.planet_id = base.planet_id
        WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId}
          AND raid.status <> 'announced'
        ORDER BY raid.strikes_at DESC, raid.id LIMIT ${defenseConfig.historySize}`;
      return {
        mayDefend: actor.rights.has("defense"),
        mayRule: actor.rights.has("defense_rules"),
        currency: tradeConfig.currency,
        maxGuards: defenseConfig.maxGuards,
        rules: {
          respond: rules.respond,
          maxCostMinorUnits: rules.max_cost,
          guards: rules.guards,
        },
        fleets: [...fleets],
        raids,
        history: history.map((raid) => ({
          id: raid.id,
          baseName: raid.name,
          won: raid.status === "won",
          at: new Date(raid.strikes_at).toISOString(),
        })),
      };
    });
  }

  async saveRules(
    playerId: string,
    input: {
      readonly respond: string;
      readonly maxCostMinorUnits: string;
      readonly guards: number;
      /** Fleets that may leave for a defence without a further command. */
      readonly fleetIds: readonly string[];
    },
  ): Promise<void> {
    const { respond, maxCostMinorUnits, guards } = input;
    const valid =
      ["never", "needed", "always"].includes(respond) &&
      /^[0-9]{1,15}$/.test(maxCostMinorUnits) &&
      Number.isInteger(guards) &&
      guards >= 0 &&
      guards <= defenseConfig.maxGuards;
    if (!valid) throw new AppError("Invalid defence rules", 400, "VALIDATION_FAILED");
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "defense_rules");
      const crewId = actor.crew.id;
      await tx`INSERT INTO crew_defense_rules (crew_id, respond, max_cost_minor_units, guards)
        VALUES (${crewId}::uuid, ${respond}, ${maxCostMinorUnits}, ${guards})
        ON CONFLICT (crew_id) DO UPDATE SET respond = EXCLUDED.respond,
          max_cost_minor_units = EXCLUDED.max_cost_minor_units, guards = EXCLUDED.guards`;
      await tx`UPDATE crew_fleets SET defends = id = ANY(${[...input.fleetIds]}::uuid[])
        WHERE crew_id = ${crewId}::uuid`;
      await this.crews.log(tx, crewId, "decision", "defense.rules", actor.name);
    });
  }

  /** Sends any fleet by hand, whatever the rules say. */
  async send(
    playerId: string,
    input: {
      readonly raidId: string;
      readonly fleetId: string;
      readonly maxCostMinorUnits: string;
    },
  ): Promise<void> {
    if (!/^[0-9]{1,18}$/.test(input.maxCostMinorUnits)) {
      throw new AppError("Invalid maxCostMinorUnits", 400, "VALIDATION_FAILED");
    }
    await this.crews.act(playerId, async (tx, actor) => {
      assertRight(actor, "defense");
      const crewId = actor.crew.id;
      const raid = (await this.raids(tx, crewId)).find((entry) => entry.id === input.raidId);
      if (!raid) throw new AppError("The raid is over", 409, "RAID_OVER");
      const maxCost = BigInt(input.maxCostMinorUnits);
      const by = { id: playerId, name: actor.name };
      await this.operations.defend(tx, crewId, input.fleetId, raid, maxCost, by);
    });
  }

  /** Reacts to all announced raids. Runs again until the attack, as fleets may become free. */
  async settle(): Promise<void> {
    const crews = await this.sql<
      Array<{ crew_id: string }>
    >`SELECT DISTINCT claim.owner_id AS crew_id
      FROM base_raids raid JOIN bases base ON base.id = raid.base_id
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      JOIN crew_defense_rules rules ON rules.crew_id::text = claim.owner_id
      WHERE raid.status = 'announced' AND claim.owner_type = 'crew'
        AND (rules.respond <> 'never' OR rules.guards > 0) ORDER BY crew_id`;
    await eachDue(
      this.sql,
      "crew-defense",
      crews,
      (crew) => crew.crew_id,
      async ({ crew_id: crewId }) => {
        await this.sql.begin(async (tx) => {
          await tx`SELECT 1 FROM crews WHERE id = ${crewId}::uuid FOR UPDATE`;
          const rules = await this.rules(tx, crewId);
          for (const raid of await this.raids(tx, crewId))
            await this.react(tx, crewId, rules, raid);
        });
      },
    );
  }

  private async react(
    tx: TransactionSql,
    crewId: string,
    rules: Rules,
    raid: OpenRaid,
  ): Promise<void> {
    const limit = BigInt(rules.max_cost);
    let defense = await this.defense(tx, crewId, raid);
    const price = guardPrice(rules.guards);
    if (defense.total < certain(raid) && rules.guards > defense.guards && price <= limit) {
      if (price <= (await this.balance(tx, crewId))) {
        await tx`SELECT 1 FROM bases WHERE id = ${raid.base_id}::uuid FOR UPDATE`;
        await hireGuards(tx, raid.base_id, rules.guards, this.now());
        const key = `raid-guards:${raid.id}:${rules.guards}`;
        await this.crews.pay(tx, crewId, null, price.toString(), key, "base");
        await this.crews.log(tx, crewId, "decision", "defense.guards", "", raid.base_name);
        defense = await this.defense(tx, crewId, raid);
      }
    }
    if (rules.respond === "never") return;
    const fleets = await tx<Array<{ id: string }>>`SELECT id FROM crew_fleets
      WHERE crew_id = ${crewId}::uuid AND defends ORDER BY id`;
    const ready = [];
    for (const { id } of fleets) {
      const quote = await this.operations.defenseQuote(tx, crewId, id, raid);
      if (quote && quote.problem === null) ready.push({ id, ...quote });
    }
    let total = defense.total;
    // The strongest first, so as few fleets as possible leave their posts.
    for (const fleet of ready.sort((left, right) => right.strength - left.strength)) {
      if (rules.respond === "needed" && total >= certain(raid)) break;
      const cost = BigInt(fleet.costMinorUnits);
      if (cost > limit || cost > (await this.balance(tx, crewId))) continue;
      await this.operations.defend(tx, crewId, fleet.id, raid, cost, null);
      total += fleet.strength;
    }
  }

  private defense(tx: TransactionSql, crewId: string, raid: OpenRaid): Promise<Defense> {
    const target = { baseId: raid.base_id, systemId: raid.system_id, ownerId: crewId };
    return defenseOf(tx, { ...target, ownerType: "crew" }, this.now());
  }

  private async raids(tx: TransactionSql, crewId: string): Promise<OpenRaid[]> {
    const rows = await tx<Array<Omit<OpenRaid, "danger">>>`SELECT raid.id, raid.base_id,
        base.name AS base_name, raid.strength, raid.strikes_at, claim.system_id, claim.location
      FROM base_raids raid JOIN bases base ON base.id = raid.base_id
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE claim.owner_type = 'crew' AND claim.owner_id = ${crewId}
        AND raid.status = 'announced' AND raid.strikes_at > ${this.now().toISOString()}
      ORDER BY raid.strikes_at, raid.id`;
    return rows.map((row) => {
      const { npcPresence } = this.galaxy.getSystem(row.location.sector, row.system_id);
      return { ...row, danger: dangerOf(row.location, npcPresence) };
    });
  }

  private async rules(tx: TransactionSql, crewId: string): Promise<Rules> {
    const [rules] = await tx<Rules[]>`SELECT respond, max_cost_minor_units::text AS max_cost, guards
      FROM crew_defense_rules WHERE crew_id = ${crewId}::uuid`;
    return rules ?? noRules;
  }

  private async balance(tx: TransactionSql, crewId: string): Promise<bigint> {
    const [account] = await tx<Array<{ balance: string }>>`
      SELECT balance_minor_units::text AS balance FROM currency_accounts
      WHERE owner_type = 'crew' AND owner_id = ${crewId}`;
    return BigInt(account!.balance);
  }
}

/** For the whole contract, in the smallest unit of the currency. */
export const guardPrice = (guards: number): bigint =>
  BigInt(guards * defenseConfig.guardCredits) * 10n ** BigInt(tradeConfig.currency.fractionDigits);

function assertRight(actor: CrewActor, right: CrewRight): void {
  if (!actor.rights.has(right)) throw new AppError("Missing crew right", 403, "CREW_FORBIDDEN");
}

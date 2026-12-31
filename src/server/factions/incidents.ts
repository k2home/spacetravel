import { createHash } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import type { RegionService } from "../economy/regions.js";
import { economyConfig, goods, type CrisisKind } from "../economy/simulation.js";
import { AppError } from "../errors.js";
import type { InventoryService } from "../inventory/service.js";
import type { PlayerStorageService } from "../inventory/storage.js";
import { tradeConfig, type TradeService } from "../market/trade.js";
import { distanceBetween, type SystemLocation, type TravelService } from "../navigation/travel.js";
import type { PersonalShipService } from "../ships/service.js";
import type { SectorCoordinates } from "../world/generator.js";
import type { GalaxyWorldService } from "../world/service.js";
import { factionById } from "./factions.js";
import {
  advancePolitics,
  forcedWar,
  incident,
  initialPolitics,
  initialRelations,
  politicsConfig,
  sectorKey,
  type Fleet,
  type Impulse,
  type Incident,
  type IncidentDetails,
  type IncidentKind,
  type Relations,
} from "./politics.js";
import type { FactionService } from "./service.js";
import { eachDue } from "../dueWork.js";

/** So long a gap is worked off in several transactions. */
const ticksPerStep = 24;
const minorPerCredit = 10 ** tradeConfig.currency.fractionDigits;

/** Provisional values (roadmap section 23) for what players contribute and receive. */
export const incidentConfig = {
  /** Shared bonus in credits. Each player receives the share of the goal they achieved. */
  bonusCredits: { war: 1_000, raid: 800, aid: 500, anomaly: 400 },
  bonusReputation: 15,
  /** Delivered goods pay this multiple of their average price. */
  deliveryFactor: 1.2,
  /** Value of the goods that end a crisis. */
  aidCredits: 300,
  aidUnits: { minimum: 8, maximum: 60 },
  aidItems: {
    strike: "resource.iron-ore",
    energy: "resource.deuterium",
    water: "resource.water-ice",
    blockade: "component.metal-plate",
    epidemic: "component.circuit",
  } satisfies Record<CrisisKind, string>,
  /** A player can examine the same anomaly again after this time. */
  researchHours: 8,
  listSize: 100,
} as const;

interface IncidentRow {
  id: string;
  kind: IncidentKind;
  location: SystemLocation;
  status: Incident["status"];
  progress: number;
  goal: number;
  details: IncidentDetails;
  started_at: Date | string;
  ends_at: Date | string | null;
}

export interface IncidentView {
  readonly id: string;
  readonly kind: IncidentKind;
  readonly location: SystemLocation;
  readonly progress: number;
  readonly goal: number;
  readonly crisis: CrisisKind | null;
  readonly itemId: string | null;
  readonly itemName: string | null;
  readonly payMinorUnits: string | null;
  /** The parties of a war, the attacker first. */
  readonly sides: ReadonlyArray<{ readonly id: string; readonly name: string }>;
  readonly factionName: string;
  readonly startedAt: string;
  /** Null for open developments. */
  readonly endsAt: string | null;
  /** To the closest of the player's ships. */
  readonly distance: number;
  readonly ownContributions: ReadonlyArray<{ readonly side: string; readonly amount: number }>;
  /** Waiting time before the player can examine an anomaly again. */
  readonly nextContributionAt: string | null;
  readonly bonusMinorUnits: string;
  /** Idle ships in the system and how many of the wanted goods they carry. */
  readonly ships: ReadonlyArray<{
    readonly id: string;
    readonly name: string;
    readonly carried: number;
  }>;
}

const iso = (value: Date | string) => new Date(value).toISOString();
const tickTime = (tick: number) => new Date(tick * politicsConfig.tickMs).toISOString();
const payFor = (itemId: string, quantity: number) =>
  String(Math.max(1, Math.round(goods[itemId]!.price * quantity * incidentConfig.deliveryFactor)));

/** Keeps the development of the factions and the incidents that all players can influence. */
export class IncidentService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly ships: PersonalShipService,
    private readonly travel: TravelService,
    private readonly storage: PlayerStorageService,
    private readonly inventory: InventoryService,
    private readonly trade: TradeService,
    private readonly factions: FactionService,
    private readonly regions: RegionService,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /** Lives through all hours that have passed. Safe to run in several processes. */
  async settle(): Promise<void> {
    while ((await this.step()) === ticksPerStep);
    await this.followCrises();
    await this.payBonuses();
  }

  /** Every active incident, the closest first. */
  async overview(playerId: string): Promise<{
    readonly currency: { code: string; name: string; fractionDigits: number };
    readonly incidents: readonly IncidentView[];
  }> {
    const { ships } = await this.travel.overview(playerId);
    const rows = await this.sql<IncidentRow[]>`SELECT id, kind, location, status, progress, goal,
        details, started_at, ends_at FROM world_incidents
      WHERE status = 'active' ORDER BY started_at DESC, id LIMIT ${incidentConfig.listSize}`;
    const contributions = await this.sql<
      Array<{ incident_id: string; side: string; amount: number; last_at: Date | string }>
    >`SELECT incident_id, side, amount, last_at FROM incident_contributions
      WHERE player_id = ${playerId} AND incident_id = ANY(${rows.map((row) => row.id)}::text[])
      ORDER BY side`;
    const items = await this.sql<Array<{ item_id: string; display_name: string }>>`
      SELECT DISTINCT ON (item_id) item_id, display_name FROM item_definitions
      ORDER BY item_id, version DESC`;
    const holds = (
      await this.storage.list(playerId, (await this.ships.overview(playerId)).ships)
    ).filter((entry) => entry.ownerType === "ship");
    const controller = await this.factions.territories(rows.map((row) => row.location.sector));
    const incidents = rows.map((row): IncidentView => {
      const { attackerId, defenderId, itemId } = row.details;
      const own = contributions.filter((entry) => entry.incident_id === row.id);
      const next = own[0]
        ? new Date(own[0].last_at).getTime() + incidentConfig.researchHours * 3_600_000
        : 0;
      return {
        id: row.id,
        kind: row.kind,
        location: row.location,
        progress: Number(row.progress),
        goal: row.goal,
        crisis: row.details.crisis ?? null,
        itemId: itemId ?? null,
        itemName: items.find((item) => item.item_id === itemId)?.display_name ?? null,
        payMinorUnits: itemId ? payFor(itemId, 1) : null,
        sides: [attackerId, defenderId].flatMap((id) =>
          id ? [{ id, name: factionById(id).name }] : [],
        ),
        factionName: controller(row.location).name,
        startedAt: iso(row.started_at),
        endsAt: row.ends_at === null ? null : iso(row.ends_at),
        distance: Number(
          Math.min(...ships.map((ship) => distanceBetween(ship.location, row.location))).toFixed(1),
        ),
        ownContributions: own.map(({ side, amount }) => ({ side, amount })),
        nextContributionAt:
          row.kind === "anomaly" && next > this.now().getTime()
            ? new Date(next).toISOString()
            : null,
        bonusMinorUnits: String(incidentConfig.bonusCredits[row.kind] * minorPerCredit),
        ships: ships
          .filter((ship) => !ship.trip && ship.location.systemId === row.location.systemId)
          .map((ship) => ({
            id: ship.shipId,
            name: ship.name,
            carried: (holds.find((entry) => entry.ownerId === ship.shipId)?.stacks ?? [])
              .filter((stack) => stack.itemId === itemId)
              .reduce((sum, stack) => sum + stack.quantity, 0),
          })),
      };
    });
    return {
      currency: tradeConfig.currency,
      incidents: incidents.sort((a, b) => a.distance - b.distance),
    };
  }

  /** Delivers goods or examines an anomaly. Repeating a request with its key changes nothing. */
  async contribute(input: {
    readonly playerId: string;
    readonly incidentId: string;
    readonly shipId: string;
    readonly quantity: number;
    readonly side: string;
    readonly idempotencyKey: string;
  }): Promise<void> {
    const { playerId, incidentId, shipId, idempotencyKey } = input;
    // Completes due journeys and opens the wallet.
    await this.trade.overview(playerId);
    const hold = (
      await this.storage.list(playerId, (await this.ships.overview(playerId)).ships)
    ).find((entry) => entry.ownerType === "ship" && entry.ownerId === shipId);
    if (!hold) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    const now = this.now();
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM player_states WHERE player_id = ${playerId} FOR UPDATE`;
      const [incident] = await tx<IncidentRow[]>`SELECT * FROM world_incidents
        WHERE id = ${incidentId} FOR UPDATE`;
      if (!incident) throw new AppError("Event not found", 404, "INCIDENT_NOT_FOUND");
      const { kind, location, details, goal } = incident;
      const side = kind === "war" ? input.side : "";
      const [own] = await tx<Array<{ last_key: string; last_at: Date | string }>>`
        SELECT last_key, last_at FROM incident_contributions WHERE incident_id = ${incidentId}
          AND player_id = ${playerId} AND side = ${side}`;
      if (own?.last_key === idempotencyKey) return;
      const progress = Number(incident.progress);
      if (incident.status !== "active" || Math.abs(progress) >= goal) {
        throw new AppError("This event is already decided", 409, "INCIDENT_FINISHED");
      }
      if (kind === "raid") {
        throw new AppError("Defeat pirates in this sector to help", 409, "INCIDENT_NEEDS_FIGHT");
      }
      if (kind === "war" && side !== details.attackerId && side !== details.defenderId) {
        throw new AppError("Choose one of the parties", 400, "VALIDATION_FAILED");
      }
      if (!(await this.travel.shipsInSystem(tx, playerId, location.systemId)).includes(shipId)) {
        throw new AppError("Your ship must be in this system", 409, "NOT_AT_DESTINATION");
      }
      if (kind === "anomaly") {
        const again = own
          ? new Date(own.last_at).getTime() + incidentConfig.researchHours * 3_600_000
          : 0;
        if (again > this.now().getTime()) {
          throw new AppError("You have just examined this anomaly", 409, "INCIDENT_COOLDOWN");
        }
        await tx`UPDATE world_incidents SET progress = progress + 1 WHERE id = ${incidentId}`;
        await recordContribution(tx, incidentId, playerId, side, 1, idempotencyKey, now);
        return;
      }

      const itemId = details.itemId!;
      const direction = side !== "" && side === details.defenderId ? -1 : 1;
      const wanted = Math.ceil(goal - direction * progress);
      // Nobody loses goods that no longer count.
      const quantity = Math.min(input.quantity, wanted);
      const delivered = await this.inventory.take(tx, {
        containerId: hold.id,
        actor: { type: "player", id: playerId },
        itemId,
        quantity,
        operationKey: `incident:${idempotencyKey}`,
        eventType: "incident.delivered",
        personal: true,
        metadata: { incidentId },
      });
      if (!delivered) {
        throw new AppError("The ship carries too few of these goods", 409, "INSUFFICIENT_ITEMS");
      }
      const next = Math.max(-goal, Math.min(goal, progress + direction * quantity));
      const relieved = kind === "aid" && next >= goal;
      if (kind === "aid") {
        await this.regions.relieve(
          tx,
          location.sector,
          itemId,
          quantity,
          relieved ? details.crisis! : null,
        );
      }
      await tx`UPDATE world_incidents SET progress = ${next},
          status = ${relieved ? "succeeded" : "active"},
          finished_at = ${relieved ? this.now().toISOString() : null}
        WHERE id = ${incidentId}`;
      await recordContribution(tx, incidentId, playerId, side, quantity, idempotencyKey, now);
      await this.trade.payReward(
        tx,
        playerId,
        payFor(itemId, quantity),
        `incident:${idempotencyKey}:pay`,
      );
      const factionId = side || (await this.factions.controller(location, tx)).id;
      await this.factions.supported(tx, playerId, factionId, Math.ceil(quantity / 4), side !== "");
    });
  }

  private async step(): Promise<number> {
    const current = Math.floor(this.now().getTime() / politicsConfig.tickMs);
    return this.sql.begin(async (tx) => {
      await tx`INSERT INTO politics_clock (id, last_tick, relations)
        VALUES (1, ${current}, ${JSON.stringify(initialRelations())}::text::jsonb)
        ON CONFLICT (id) DO NOTHING`;
      const [clock] = await tx<Array<{ last_tick: string; relations: Relations }>>`
        SELECT last_tick::text, relations FROM politics_clock WHERE id = 1 FOR UPDATE`;
      await this.addSectors(tx);
      const last = Math.max(Number(clock!.last_tick), current - politicsConfig.maxCatchUpTicks);
      const tick = Math.min(current, last + ticksPerStep);
      if (tick <= last) return 0;
      const sectors = await tx<
        Array<{ x: number; y: number; z: number; owners: string[]; fleets: Fleet[] }>
      >`SELECT sector_x AS x, sector_y AS y, sector_z AS z, owners, fleets FROM sector_politics
        ORDER BY sector_x, sector_y, sector_z FOR UPDATE`;
      const active = await tx<IncidentRow[]>`SELECT * FROM world_incidents
        WHERE status = 'active' AND kind <> 'aid' ORDER BY id FOR UPDATE`;
      const impulses = await tx<
        Array<{ x: number; y: number; z: number; faction_id: string; points: number }>
      >`DELETE FROM politics_impulses
        RETURNING sector_x AS x, sector_y AS y, sector_z AS z, faction_id, points`;
      const toTick = (value: Date | string) =>
        Math.round(new Date(value).getTime() / politicsConfig.tickMs);
      const world = advancePolitics(
        this.galaxy.rootSeed,
        {
          relations: clock!.relations,
          sectors: sectors.map(({ x, y, z, owners, fleets }) => ({
            sector: { x, y, z },
            owners,
            fleets,
          })),
          incidents: active.map((row) => ({
            id: row.id,
            kind: row.kind,
            location: row.location,
            status: row.status,
            progress: Number(row.progress),
            goal: row.goal,
            details: row.details,
            startedTick: toTick(row.started_at),
            endsTick: row.ends_at === null ? null : toTick(row.ends_at),
            finishedTick: null,
          })),
        },
        impulses.map(({ x, y, z, faction_id: factionId, points }): Impulse => ({
          sector: { x, y, z },
          factionId,
          points,
        })),
        this.places(),
        last,
        tick,
      );
      const values = world.sectors.map(({ sector, owners, fleets }) => ({
        ...sector,
        owners,
        fleets,
      }));
      await tx`UPDATE sector_politics politics SET owners = next.owners, fleets = next.fleets,
          updated_at = now()
        FROM jsonb_to_recordset(${JSON.stringify(values)}::text::jsonb)
          AS next(x integer, y integer, z integer, owners jsonb, fleets jsonb)
        WHERE politics.sector_x = next.x AND politics.sector_y = next.y
          AND politics.sector_z = next.z`;
      for (const incident of world.incidents) await this.save(tx, incident);
      await tx`UPDATE politics_clock SET last_tick = ${tick},
        relations = ${JSON.stringify(world.relations)}::text::jsonb WHERE id = 1`;
      return tick - last;
    });
  }

  /** Starts an incident at once. Only one of a kind can run in a sector. */
  async trigger(
    tx: TransactionSql,
    kind: Exclude<IncidentKind, "aid">,
    sector: SectorCoordinates,
  ): Promise<string> {
    const { x, y, z } = sector;
    const [clock] = await tx<Array<{ last_tick: string; relations: Relations }>>`
      SELECT last_tick::text, relations FROM politics_clock WHERE id = 1 FOR UPDATE`;
    if (!clock) throw new AppError("The world has not started yet", 409, "WORLD_NOT_READY");
    const tick = Number(clock.last_tick);
    await this.addSector(tx, sector);
    const id = `${kind}:${sectorKey(sector)}:${tick}`;
    const [running] = await tx`SELECT 1 FROM world_incidents WHERE id = ${id}
      OR (status = 'active' AND kind = ${kind}
        AND sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z})`;
    if (running) {
      throw new AppError("Such an event is already running there", 409, "INCIDENT_RUNNING");
    }
    const places = this.places();
    let created: Incident | null = null;
    if (kind === "war") {
      const [row] = await tx<Array<{ owners: string[]; fleets: Fleet[] }>>`SELECT owners, fleets
        FROM sector_politics WHERE sector_x = ${x} AND sector_y = ${y} AND sector_z = ${z}`;
      const politics = { sector, ...row! };
      created = forcedWar(this.galaxy.rootSeed, politics, clock.relations, places, tick);
    } else {
      const options = places(sector).filter((place) => place.inhabited || kind === "anomaly");
      const place = options[tick % Math.max(1, options.length)];
      const { goal, ticks } = politicsConfig[kind];
      if (place) {
        const { location } = place;
        created = incident(kind, sectorKey(sector), location, goal, {}, tick, tick + ticks);
      }
    }
    if (!created) throw new AppError("No suitable place there", 409, "INCIDENT_IMPOSSIBLE");
    await this.save(tx, created);
    return id;
  }

  /** Ends an incident as failed. A crisis has to end in the economy as well. */
  async stop(tx: TransactionSql, id: string): Promise<void> {
    await tx`SELECT 1 FROM politics_clock WHERE id = 1 FOR UPDATE`;
    const [row] = await tx<IncidentRow[]>`UPDATE world_incidents SET status = 'failed',
        finished_at = ${this.now().toISOString()}
      WHERE id = ${id} AND status = 'active' RETURNING *`;
    if (!row) throw new AppError("Event not found", 404, "INCIDENT_NOT_FOUND");
    const { crisis } = row.details;
    if (crisis) await this.regions.endCrisis(tx, row.location.sector, crisis);
  }

  private async save(tx: TransactionSql, incident: Incident): Promise<void> {
    const { x, y, z } = incident.location.sector;
    const { endsTick, finishedTick } = incident;
    await tx`INSERT INTO world_incidents (id, kind, sector_x, sector_y, sector_z, location, status,
        progress, goal, details, started_at, ends_at, finished_at)
      VALUES (${incident.id}, ${incident.kind}, ${x}, ${y}, ${z},
        ${JSON.stringify(incident.location)}::text::jsonb, ${incident.status},
        ${incident.progress}, ${incident.goal}, ${JSON.stringify(incident.details)}::text::jsonb,
        ${tickTime(incident.startedTick)}, ${endsTick === null ? null : tickTime(endsTick)},
        ${finishedTick === null ? null : tickTime(finishedTick)})
      ON CONFLICT (id) DO UPDATE SET status = excluded.status, progress = excluded.progress,
        finished_at = excluded.finished_at`;
  }

  /** Only sectors matter in which players have ships or have traded. Others stay as generated. */
  private async addSectors(tx: TransactionSql): Promise<void> {
    const missing = await tx<Array<SectorCoordinates>>`SELECT x, y, z FROM (
        SELECT DISTINCT (location->'sector'->>'x')::int AS x, (location->'sector'->>'y')::int AS y,
          (location->'sector'->>'z')::int AS z FROM ship_positions
        UNION SELECT sector_x, sector_y, sector_z FROM market_regions
      ) needed
      WHERE NOT EXISTS (SELECT 1 FROM sector_politics known WHERE known.sector_x = needed.x
        AND known.sector_y = needed.y AND known.sector_z = needed.z)
      ORDER BY x, y, z`;
    for (const sector of missing) await this.addSector(tx, sector);
  }

  private async addSector(tx: TransactionSql, sector: SectorCoordinates): Promise<void> {
    const { x, y, z } = sector;
    const { owners, fleets } = initialPolitics(this.galaxy.rootSeed, sector);
    await tx`INSERT INTO sector_politics (sector_x, sector_y, sector_z, owners, fleets)
      VALUES (${x}, ${y}, ${z}, ${JSON.stringify(owners)}::text::jsonb,
        ${JSON.stringify(fleets)}::text::jsonb) ON CONFLICT DO NOTHING`;
  }

  /** Every economic crisis is an occasion to help. */
  private async followCrises(): Promise<void> {
    const places = this.places();
    await this.sql.begin(async (tx) => {
      await tx`SELECT 1 FROM politics_clock WHERE id = 1 FOR UPDATE`;
      const regions = await tx<
        Array<
          SectorCoordinates & {
            crises: Array<{ kind: CrisisKind; startedTick: number; endsTick: number }>;
          }
        >
      >`SELECT sector_x AS x, sector_y AS y, sector_z AS z, crises FROM market_regions
        ORDER BY sector_x, sector_y, sector_z`;
      const running = new Set<string>();
      for (const { x, y, z, crises } of regions) {
        for (const crisis of crises) {
          const key = sectorKey({ x, y, z });
          const id = `aid:${key}:${crisis.kind}:${crisis.startedTick}`;
          running.add(id);
          const settled = places({ x, y, z }).filter((place) => place.inhabited);
          const place = settled[crisis.startedTick % settled.length];
          if (!place) continue;
          const itemId = incidentConfig.aidItems[crisis.kind];
          const { minimum, maximum } = incidentConfig.aidUnits;
          const units = (incidentConfig.aidCredits * minorPerCredit) / goods[itemId]!.price;
          await tx`INSERT INTO world_incidents (id, kind, sector_x, sector_y, sector_z, location,
              goal, details, started_at, ends_at)
            VALUES (${id}, 'aid', ${x}, ${y}, ${z}, ${JSON.stringify(place.location)}::text::jsonb,
              ${Math.round(Math.max(minimum, Math.min(maximum, units)))},
              ${JSON.stringify({ itemId, crisis: crisis.kind })}::text::jsonb,
              ${new Date(crisis.startedTick * economyConfig.tickMs).toISOString()},
              ${new Date(crisis.endsTick * economyConfig.tickMs).toISOString()})
            ON CONFLICT (id) DO NOTHING`;
        }
      }
      // The crisis is over without enough help.
      await tx`UPDATE world_incidents SET status = 'failed', finished_at = ${this.now().toISOString()}
        WHERE status = 'active' AND kind = 'aid' AND NOT (id = ANY(${[...running]}::text[]))`;
    });
  }

  /** Also reaches players who are offline. Each contribution is settled exactly once. */
  private async payBonuses(): Promise<void> {
    const open = await this.sql<Array<{ incident_id: string; player_id: string; side: string }>>`
      SELECT part.incident_id, part.player_id, part.side FROM incident_contributions part
      JOIN world_incidents incident ON incident.id = part.incident_id
      WHERE part.settled_at IS NULL AND incident.status <> 'active'
      ORDER BY incident.finished_at, part.incident_id, part.player_id LIMIT 500`;
    await eachDue(
      this.sql,
      "incident-bonus",
      open,
      (part) => `${part.incident_id}:${part.player_id}:${part.side}`,
      async ({ incident_id: id, player_id: playerId, side }) => {
        await this.sql.begin(async (tx) => {
          const [part] = await tx<Array<{ amount: number }>>`UPDATE incident_contributions
          SET settled_at = ${this.now().toISOString()}
          WHERE incident_id = ${id} AND player_id = ${playerId} AND side = ${side}
            AND settled_at IS NULL RETURNING amount`;
          if (!part) return;
          const [incident] = await tx<
            IncidentRow[]
          >`SELECT * FROM world_incidents WHERE id = ${id}`;
          const { kind, status, location, details, goal } = incident!;
          const won =
            kind === "war"
              ? side === (status === "succeeded" ? details.attackerId : details.defenderId)
              : status === "succeeded";
          let bonus = 0;
          if (won) {
            const [all] = await tx<Array<{ total: number }>>`SELECT sum(amount)::int AS total
            FROM incident_contributions WHERE incident_id = ${id} AND side = ${side}`;
            const share = part.amount / Math.max(goal, all!.total);
            bonus = Math.round(incidentConfig.bonusCredits[kind] * share * minorPerCredit);
            if (bonus > 0) {
              // The money module only accepts short keys without commas.
              const digest = createHash("sha256").update(`${id}|${side}|${playerId}`).digest("hex");
              const key = "incident-bonus:" + digest;
              await this.trade.payReward(tx, playerId, String(bonus), key);
            }
            const factionId = side || (await this.factions.controller(location, tx)).id;
            await this.factions.supported(
              tx,
              playerId,
              factionId,
              incidentConfig.bonusReputation,
              side !== "",
            );
          }
          const payload = {
            kind,
            won,
            bonusMinorUnits: String(bonus),
            systemId: location.systemId,
            systemName: location.name,
            sector: location.sector,
          };
          await tx`INSERT INTO world_events
          (aggregate_type, aggregate_id, event_type, payload, idempotency_key, occurred_at)
          VALUES ('player', ${playerId}, 'incident.finished',
            ${JSON.stringify(payload)}::text::jsonb,
            ${`incident.finished:${id}:${side}:${playerId}`}, ${this.now().toISOString()})
          ON CONFLICT (idempotency_key) DO NOTHING`;
        });
      },
    );
  }

  /** Generates each sector only once per run. */
  private places() {
    const known = new Map<
      string,
      Array<{ readonly location: SystemLocation; readonly inhabited: boolean }>
    >();
    return (sector: SectorCoordinates) => {
      const key = sectorKey(sector);
      const found = known.get(key) ?? systemsOf(this.galaxy, sector);
      known.set(key, found);
      return found;
    };
  }
}

export const systemsOf = (galaxy: GalaxyWorldService, sector: SectorCoordinates) =>
  galaxy.previewSector(sector).systems.map((system) => ({
    inhabited: system.npcPresence,
    location: {
      systemId: system.id,
      name: system.name,
      generatorVersion: system.generatorVersion,
      sector: { x: sector.x, y: sector.y, z: sector.z },
      localX: system.localX,
      localY: system.localY,
      localZ: system.localZ,
    },
  }));

async function recordContribution(
  tx: TransactionSql,
  incidentId: string,
  playerId: string,
  side: string,
  amount: number,
  key: string,
  now: Date,
): Promise<void> {
  await tx`INSERT INTO incident_contributions
      (incident_id, player_id, side, amount, last_key, last_at)
    VALUES (${incidentId}, ${playerId}, ${side}, ${amount}, ${key}, ${now.toISOString()})
    ON CONFLICT (incident_id, player_id, side) DO UPDATE
      SET amount = incident_contributions.amount + excluded.amount,
        last_key = excluded.last_key, last_at = excluded.last_at`;
}

/** A won fight weakens the raid in its sector, if there is one. */
export async function recordVictory(
  tx: TransactionSql,
  /** Null for ships of a crew on a route. They help, but nobody gets reputation for it. */
  playerId: string | null,
  { x, y, z }: SectorCoordinates,
  encounterId: string,
  now: Date,
): Promise<void> {
  const [raid] = await tx<Array<{ id: string; goal: number; progress: number }>>`
    SELECT id, goal, progress FROM world_incidents
    WHERE status = 'active' AND kind = 'raid' AND sector_x = ${x} AND sector_y = ${y}
      AND sector_z = ${z} ORDER BY id LIMIT 1 FOR UPDATE`;
  if (!raid || Number(raid.progress) >= raid.goal) return;
  const amount = politicsConfig.raid.perVictory;
  await tx`UPDATE world_incidents SET progress = LEAST(goal, progress + ${amount}::int)
    WHERE id = ${raid.id}`;
  if (playerId === null) return;
  await recordContribution(tx, raid.id, playerId, "", amount, encounterId, now);
}

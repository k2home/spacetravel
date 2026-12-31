import { randomInt } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { AppError } from "../errors.js";
import type { SystemLocation } from "../navigation/space.js";
import type { SectorCoordinates } from "./generator.js";
import { givenName } from "./names.js";
import type { GalaxyWorldService } from "./service.js";

const suggestionCount = 5;

/** Stored places that contain the name of a system next to its identity. */
const places: ReadonlyArray<readonly [table: string, column: string]> = [
  ["crew_operations", "destination"],
  ["lost_cargo", "location"],
  ["missions", "origin"],
  ["missions", "target"],
  ["planet_claims", "location"],
  ["sector_politics", "fleets"],
  ["ship_encounters", "state"],
  ["ship_orders", "steps"],
  ["ship_positions", "heading"],
  ["ship_positions", "location"],
  ["ship_trips", "destination"],
  ["ship_trips", "origin"],
  ["ship_trips", "stops"],
  ["system_bookmarks", "location"],
  ["system_names", "location"],
  ["system_surveys", "location"],
  ["world_incidents", "details"],
  ["world_incidents", "location"],
];

export interface PendingName {
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SectorCoordinates;
  readonly suggestions: readonly string[];
}

/** Whoever builds the first base in an uninhabited system chooses its name. */
export class NamingService {
  constructor(
    private readonly sql: Sql,
    private readonly galaxy: GalaxyWorldService,
    private readonly now: () => Date = () => new Date(),
    /** Between 0 and 1, like Math.random. */
    private readonly random: () => number = () => randomInt(2 ** 32) / 2 ** 32,
  ) {}

  /** Tells the galaxy all given names. Runs before the server answers the first request. */
  async load(): Promise<void> {
    await this.upgrade();
    const rows = await this.sql<Array<{ system_id: string; name: string }>>`
      SELECT system_id, name FROM system_names WHERE name IS NOT NULL`;
    this.galaxy.giveNames(rows.map((row) => [row.system_id, row.name] as const));
  }

  /** Records the founder. The caller has just built a base there. */
  async founded(tx: TransactionSql, playerId: string, location: SystemLocation): Promise<void> {
    if (this.galaxy.getSystem(location.sector, location.systemId).npcPresence) return;
    await tx`INSERT INTO system_names (system_id, location, founder_id, founded_at)
      VALUES (${location.systemId}, ${JSON.stringify(location)}::text::jsonb, ${playerId},
        ${this.now().toISOString()}) ON CONFLICT DO NOTHING`;
  }

  /** Systems that wait for a name from this player, each with suggestions. */
  async pending(playerId: string): Promise<{ systems: PendingName[] }> {
    const rows = await this.sql<
      Array<{ system_id: string; location: SystemLocation; suggestions: string[] }>
    >`SELECT system_id, location, suggestions FROM system_names
      WHERE founder_id = ${playerId} AND name IS NULL ORDER BY founded_at, system_id`;
    const systems: PendingName[] = [];
    for (const { system_id: systemId, location, suggestions } of rows) {
      // Rows from before this rule may belong to systems with inhabitants.
      if (this.galaxy.getSystem(location.sector, systemId).npcPresence) continue;
      systems.push({
        systemId,
        systemName: location.name,
        sector: location.sector,
        suggestions: suggestions.length ? suggestions : await this.suggest(playerId, systemId),
      });
    }
    return { systems };
  }

  /** Draws new suggestions for a system that has no name yet. */
  async suggest(playerId: string, systemId: string): Promise<string[]> {
    const drawn = new Set<string>();
    while (drawn.size < suggestionCount * 4) drawn.add(givenName(this.random));
    const taken = await this.sql<Array<{ name: string }>>`SELECT name FROM system_names
      WHERE name = ANY(${[...drawn]}::text[])`;
    const free = [...drawn].filter((name) => !taken.some((row) => row.name === name));
    // Once nearly all names are given, a number makes the rest different.
    for (let index = 0; free.length < suggestionCount; index += 1) {
      free.push(`${[...drawn][index]!} ${10 + Math.floor(this.random() * 9_990)}`);
    }
    const suggestions = free.slice(0, suggestionCount);
    const rows = await this.sql`UPDATE system_names SET suggestions = ${suggestions}::text[]
      WHERE system_id = ${systemId} AND founder_id = ${playerId} AND name IS NULL RETURNING 1`;
    if (rows.length === 0) throw notAllowed();
    return suggestions;
  }

  async choose(playerId: string, systemId: string, name: string): Promise<void> {
    const changed = await this.sql.begin(async (tx) => {
      const [row] = await tx<
        Array<{ location: SystemLocation; suggestions: string[]; name: string | null }>
      >`SELECT location, suggestions, name FROM system_names
        WHERE system_id = ${systemId} AND founder_id = ${playerId} FOR UPDATE`;
      // A repeated request changes nothing.
      if (row?.name === name) return false;
      if (!row || row.name !== null) throw notAllowed();
      const system = this.galaxy.getSystem(row.location.sector, systemId);
      if (system.npcPresence) throw notAllowed();
      if (!row.suggestions.includes(name)) {
        throw new AppError("Choose one of the suggested names", 400, "VALIDATION_FAILED");
      }
      const named = await tx`UPDATE system_names SET name = ${name},
          named_at = ${this.now().toISOString()}
        WHERE system_id = ${systemId} AND NOT EXISTS
          (SELECT 1 FROM system_names other WHERE other.name = ${name}) RETURNING 1`;
      if (named.length === 0) {
        throw new AppError("Another system already has this name", 409, "NAME_TAKEN");
      }
      await this.rename(tx, systemId, row.location.name, name);
      return true;
    });
    if (changed) this.galaxy.giveNames([[systemId, name]]);
  }

  /** Reports of the past keep the old name, everything else shows the new one. */
  private async rename(tx: TransactionSql, systemId: string, from: string, to: string) {
    for (const [table, column] of places) {
      await tx`UPDATE ${tx(table)}
        SET ${tx(column)} = renamed_places(${tx(column)}, ${systemId}, ${from}, ${to})
        WHERE strpos(${tx(column)}::text, ${systemId}) > 0
          AND strpos(${tx(column)}::text, ${from}) > 0`;
    }
    await tx`UPDATE world_systems SET state = jsonb_set(state, '{name}', to_jsonb(${to}::text))
      WHERE system_id = ${systemId}`;
    await tx`UPDATE lost_ships SET system_name = ${to} WHERE system_name = ${from}`;
    await tx`UPDATE direct_trades SET system_name = ${to} WHERE system_name = ${from}`;
  }

  /** Before there were speaking names, every system was called "System-" and a code. */
  private async upgrade(): Promise<void> {
    const old = new Map<string, { sector: SectorCoordinates; name: string }>();
    for (const [table, column] of places) {
      const rows = await this.sql<
        Array<{ system_id: string; sector: SectorCoordinates | null; name: string }>
      >`SELECT DISTINCT found.spot->>'systemId' AS system_id, found.spot->'sector' AS sector,
          found.spot->>'name' AS name
        FROM ${this.sql(table)} stored, LATERAL jsonb_path_query(stored.${this.sql(column)},
          'strict $.** ? (@.name starts with "System-")', '{}', true) AS found(spot)`;
      for (const row of rows) {
        if (row.sector) old.set(row.system_id, { sector: row.sector, name: row.name });
      }
    }
    const stored = await this.sql<
      Array<{ system_id: string; x: number; y: number; z: number; name: string }>
    >`SELECT system_id, sector_x AS x, sector_y AS y, sector_z AS z, state->>'name' AS name
      FROM world_systems WHERE state->>'name' LIKE 'System-%'`;
    for (const { system_id: id, name, x, y, z } of stored) {
      old.set(id, { sector: { x: Number(x), y: Number(y), z: Number(z) }, name });
    }
    for (const [systemId, { sector, name }] of old) {
      const system = this.galaxy
        .previewSector(sector)
        .systems.find((entry) => entry.id === systemId);
      if (!system) continue;
      await this.sql.begin((tx) => this.rename(tx, systemId, name, system.name));
    }
  }
}

const notAllowed = () =>
  new AppError("You cannot name this system", 403, "SYSTEM_NAME_NOT_ALLOWED");

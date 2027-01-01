import type { Sql } from "postgres";
import type { CrisisKind } from "../economy/simulation.js";
import { factionById } from "../factions/factions.js";
import type { IncidentDetails, IncidentKind } from "../factions/politics.js";
import type { SystemLocation } from "../navigation/travel.js";
import type { SectorCoordinates } from "./generator.js";

/** Provisional values (roadmap section 23). */
export const newsConfig = {
  days: 7,
  /** Entries that a player sees at most. */
  entries: 40,
} as const;

interface NewsBase {
  readonly id: string;
  readonly at: string;
}
interface NewsPlace {
  readonly systemId: string;
  readonly systemName: string;
  readonly sector: SectorCoordinates;
}
export type NewsView = NewsBase &
  (
    | ({
        readonly kind: "incident";
        readonly incident: IncidentKind;
        readonly phase: "started" | "succeeded" | "failed";
        readonly crisis: CrisisKind | null;
        readonly attackerName: string | null;
        readonly defenderName: string | null;
      } & NewsPlace)
    /** Players who do not want to be listed stay without a name. */
    | ({ readonly kind: "named"; readonly playerName: string | null } & NewsPlace)
    | {
        readonly kind: "relic";
        readonly itemName: string;
        readonly systemName: string | null;
        readonly playerName: string | null;
      }
    | { readonly kind: "crew"; readonly crewName: string }
    /** All discoveries of one day together. */
    | { readonly kind: "discoveries"; readonly count: number }
  );

/** News for everybody. They follow from what the world has recorded anyway. */
export class NewsService {
  constructor(
    private readonly sql: Sql,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async latest(): Promise<{ days: number; news: NewsView[] }> {
    const since = new Date(this.now().getTime() - newsConfig.days * 86_400_000).toISOString();
    const limit = newsConfig.entries;
    const [incidents, names, relics, crews, discoveries] = await Promise.all([
      this.sql<
        Array<{
          id: string;
          kind: IncidentKind;
          status: "succeeded" | "failed";
          phase: "started" | "finished";
          location: SystemLocation;
          given: string | null;
          details: IncidentDetails;
          at: Date | string;
        }>
      >`SELECT incident.id, incident.kind, incident.status, step.phase, incident.location,
          named.name AS given, incident.details, step.at
        FROM world_incidents incident
        CROSS JOIN LATERAL (VALUES ('started', incident.started_at),
          ('finished', incident.finished_at)) AS step(phase, at)
        LEFT JOIN system_names named ON named.system_id = incident.location->>'systemId'
        WHERE step.at > ${since} ORDER BY step.at DESC, incident.id LIMIT ${limit}`,
      this.sql<
        Array<{
          system_id: string;
          name: string;
          location: SystemLocation;
          player_name: string | null;
          named_at: Date | string;
        }>
      >`SELECT named.system_id, named.name, named.location, named.named_at,
          CASE WHEN NOT COALESCE(profile.unlisted, false) THEN account.player_name END AS player_name
        FROM system_names named LEFT JOIN accounts account ON account.id::text = named.founder_id
        LEFT JOIN player_profiles profile ON profile.account_id = account.id
        WHERE named.name IS NOT NULL AND named.named_at > ${since}
        ORDER BY named.named_at DESC LIMIT ${limit}`,
      this.sql<
        Array<{
          item_id: string;
          item_name: string;
          system_name: string | null;
          player_name: string | null;
          found_at: Date | string;
        }>
      >`SELECT relic.item_id, item.display_name AS item_name, relic.found_at,
          COALESCE(named.name, system.state->>'name') AS system_name,
          CASE WHEN NOT COALESCE(profile.unlisted, false) THEN account.player_name END AS player_name
        FROM unique_discoveries relic
        JOIN LATERAL (SELECT display_name FROM item_definitions
          WHERE item_id = relic.item_id ORDER BY version DESC LIMIT 1) item ON true
        LEFT JOIN system_names named ON named.system_id = relic.system_id
        LEFT JOIN world_systems system ON system.system_id = relic.system_id
        LEFT JOIN accounts account ON account.id::text = relic.player_id
        LEFT JOIN player_profiles profile ON profile.account_id = account.id
        WHERE relic.found_at > ${since} ORDER BY relic.found_at DESC LIMIT ${limit}`,
      this.sql<Array<{ id: string; name: string; created_at: Date | string }>>`
        SELECT id, name, created_at FROM crews WHERE created_at > ${since}
        ORDER BY created_at DESC LIMIT ${limit}`,
      this.sql<Array<{ day: string; count: number; at: Date | string }>>`
        SELECT to_char(discovered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
          count(*)::int AS count, max(discovered_at) AS at
        FROM system_discoveries WHERE first_discoverer AND discovered_at > ${since}
        GROUP BY 1 ORDER BY 1 DESC`,
    ]);
    const nameOf = (id: string | undefined) => (id ? factionById(id).name : null);
    const news: NewsView[] = [
      ...incidents.map((row) => ({
        id: `incident:${row.id}:${row.phase}`,
        at: iso(row.at),
        kind: "incident" as const,
        incident: row.kind,
        phase: row.phase === "started" ? row.phase : row.status,
        crisis: row.details.crisis ?? null,
        attackerName: nameOf(row.details.attackerId),
        defenderName: nameOf(row.details.defenderId),
        systemId: row.location.systemId,
        systemName: row.given ?? row.location.name,
        sector: row.location.sector,
      })),
      ...names.map((row) => ({
        id: `named:${row.system_id}`,
        at: iso(row.named_at),
        kind: "named" as const,
        playerName: row.player_name,
        systemId: row.system_id,
        systemName: row.name,
        sector: row.location.sector,
      })),
      ...relics.map((row) => ({
        id: `relic:${row.item_id}`,
        at: iso(row.found_at),
        kind: "relic" as const,
        itemName: row.item_name,
        systemName: row.system_name,
        playerName: row.player_name,
      })),
      ...crews.map((row) => ({
        id: `crew:${row.id}`,
        at: iso(row.created_at),
        kind: "crew" as const,
        crewName: row.name,
      })),
      ...discoveries.map((row) => ({
        id: `discoveries:${row.day}`,
        at: iso(row.at),
        kind: "discoveries" as const,
        count: row.count,
      })),
    ];
    return {
      days: newsConfig.days,
      news: news
        .sort((a, b) => b.at.localeCompare(a.at) || a.id.localeCompare(b.id))
        .slice(0, limit),
    };
  }
}

const iso = (value: Date | string) => new Date(value).toISOString();

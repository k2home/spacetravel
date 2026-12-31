import { randomUUID } from "node:crypto";
import type { Sql } from "postgres";
import { AppError } from "../errors.js";

export type StationType = "orbital" | "planetary" | "outpost" | "shipyard";
export type StationOperatorType = "npc" | "faction" | "player" | "crew";
export type StationStatus = "operational" | "under_construction" | "disabled";
export type StationServiceType =
  "trade" | "storage" | "repair" | "refuel" | "crafting" | "shipyard";

export interface CreateStationInput {
  readonly systemId: string;
  readonly name: string;
  readonly type: StationType;
  readonly operatorType: StationOperatorType;
  readonly operatorId?: string;
  readonly status?: StationStatus;
  readonly services?: readonly StationServiceType[];
}

export interface StationView {
  readonly id: string;
  readonly systemId: string;
  readonly name: string;
  readonly type: StationType;
  readonly operatorType: StationOperatorType;
  readonly operatorId: string | null;
  readonly status: StationStatus;
  readonly services: readonly StationServiceType[];
  readonly createdAt: string;
}

interface StationRow {
  id: string;
  system_id: string;
  name: string;
  station_type: StationType;
  operator_type: StationOperatorType;
  operator_id: string | null;
  status: StationStatus;
  created_at: Date | string;
}

const stationTypes = new Set<StationType>(["orbital", "planetary", "outpost", "shipyard"]);
const operatorTypes = new Set<StationOperatorType>(["npc", "faction", "player", "crew"]);
const statuses = new Set<StationStatus>(["operational", "under_construction", "disabled"]);
const serviceTypes = new Set<StationServiceType>([
  "trade",
  "storage",
  "repair",
  "refuel",
  "crafting",
  "shipyard",
]);

function requiredText(value: string, field: string, max: number): string {
  const normalized = value.trim();
  if (!normalized || normalized.length > max) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return normalized;
}

export class StationService {
  constructor(private readonly sql: Sql) {}

  async create(input: CreateStationInput): Promise<string> {
    const systemId = requiredText(input.systemId, "systemId", 64);
    const name = requiredText(input.name, "name", 96);
    if (!stationTypes.has(input.type) || !operatorTypes.has(input.operatorType)) {
      throw new AppError("Invalid station type or operator", 400, "VALIDATION_FAILED");
    }
    const status = input.status ?? "operational";
    if (!statuses.has(status)) {
      throw new AppError("Invalid station status", 400, "VALIDATION_FAILED");
    }
    const operatorId =
      input.operatorType === "npc" ? null : requiredText(input.operatorId ?? "", "operatorId", 128);
    const services = [...new Set(input.services ?? [])];
    if (services.some((service) => !serviceTypes.has(service))) {
      throw new AppError("Invalid station service", 400, "VALIDATION_FAILED");
    }

    const id = randomUUID();
    try {
      await this.sql.begin(async (tx) => {
        await tx`
          INSERT INTO stations
            (id, system_id, name, station_type, operator_type, operator_id, status)
          VALUES
            (
              ${id}::uuid,
              ${systemId},
              ${name},
              ${input.type},
              ${input.operatorType},
              ${operatorId},
              ${status}
            )
        `;
        for (const service of services) {
          await tx`
            INSERT INTO station_services (station_id, service_type, enabled)
            VALUES (${id}::uuid, ${service}, ${status === "operational"})
          `;
        }
      });
    } catch (error) {
      const code =
        typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
      if (code === "23505") {
        throw new AppError("Station name already exists in this system", 409, "STATION_EXISTS");
      }
      if (code === "23503") {
        throw new AppError("System does not exist", 404, "SYSTEM_NOT_FOUND");
      }
      throw error;
    }
    return id;
  }

  async update(
    idInput: string,
    operatorIdInput: string,
    input: { readonly status?: StationStatus; readonly services?: readonly StationServiceType[] },
  ): Promise<StationView> {
    const id = requiredText(idInput, "stationId", 64);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new AppError("Invalid stationId", 400, "VALIDATION_FAILED");
    }
    const operatorId = requiredText(operatorIdInput, "operatorId", 128);
    if (input.status !== undefined && !statuses.has(input.status)) {
      throw new AppError("Invalid station status", 400, "VALIDATION_FAILED");
    }
    const services = input.services === undefined ? undefined : [...new Set(input.services)];
    if (services?.some((service) => !serviceTypes.has(service))) {
      throw new AppError("Invalid station service", 400, "VALIDATION_FAILED");
    }

    await this.sql.begin(async (tx) => {
      const [station] = await tx<StationRow[]>`
        SELECT id, system_id, name, station_type, operator_type, operator_id, status, created_at
        FROM stations
        WHERE id = ${id}::uuid
        FOR UPDATE
      `;
      if (!station) throw new AppError("Station not found", 404, "STATION_NOT_FOUND");
      if (
        !["player", "crew"].includes(station.operator_type) ||
        station.operator_id !== operatorId
      ) {
        throw new AppError("Only the station operator can manage it", 403, "FORBIDDEN");
      }

      const known = await tx<Array<{ service_type: StationServiceType }>>`
        SELECT service_type FROM station_services WHERE station_id = ${id}::uuid`;
      // Operators switch what the station has. New services need construction.
      if (services?.some((service) => !known.some((entry) => entry.service_type === service))) {
        throw new AppError(
          "The station does not have this service",
          409,
          "STATION_SERVICE_UNAVAILABLE",
        );
      }
      const status = input.status ?? station.status;

      if (
        input.status === "under_construction" ||
        (station.status === "under_construction" && input.status !== undefined)
      ) {
        throw new AppError(
          "Construction status can only be changed by the construction workflow",
          409,
          "CONSTRUCTION_INCOMPLETE",
        );
      }
      if (input.status !== undefined) {
        await tx`UPDATE stations SET status = ${status}, updated_at = now() WHERE id = ${id}::uuid`;
      }
      if (services !== undefined) {
        await tx`UPDATE station_services SET enabled = false WHERE station_id = ${id}::uuid`;
        for (const service of services) {
          await tx`
            INSERT INTO station_services (station_id, service_type, enabled, updated_at)
            VALUES (${id}::uuid, ${service}, ${status === "operational"}, now())
            ON CONFLICT (station_id, service_type)
            DO UPDATE SET enabled = EXCLUDED.enabled, updated_at = now()
          `;
        }
      } else if (input.status !== undefined) {
        await tx`
          UPDATE station_services
          SET enabled = ${status === "operational"}, updated_at = now()
          WHERE station_id = ${id}::uuid
        `;
      }
    });
    return this.get(id);
  }

  async get(idInput: string): Promise<StationView> {
    const id = requiredText(idInput, "stationId", 64);
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)) {
      throw new AppError("Invalid stationId", 400, "VALIDATION_FAILED");
    }
    const [row] = await this.sql<StationRow[]>`
      SELECT id, system_id, name, station_type, operator_type, operator_id, status, created_at
      FROM stations WHERE id = ${id}::uuid
    `;
    if (!row) throw new AppError("Station not found", 404, "STATION_NOT_FOUND");
    return this.toView(row);
  }

  async listInSystem(systemIdInput: string): Promise<StationView[]> {
    const systemId = requiredText(systemIdInput, "systemId", 64);
    const rows = await this.sql<StationRow[]>`
      SELECT id, system_id, name, station_type, operator_type, operator_id, status, created_at
      FROM stations WHERE system_id = ${systemId}
      ORDER BY name, id
    `;
    return Promise.all(rows.map((row) => this.toView(row)));
  }

  private async toView(row: StationRow): Promise<StationView> {
    const services = await this.sql<Array<{ service_type: StationServiceType }>>`
      SELECT service_type FROM station_services
      WHERE station_id = ${row.id}::uuid AND enabled = true
      ORDER BY service_type
    `;
    return {
      id: row.id,
      systemId: row.system_id,
      name: row.name,
      type: row.station_type,
      operatorType: row.operator_type,
      operatorId: row.operator_id,
      status: row.status,
      services: services.map((service) => service.service_type),
      createdAt:
        row.created_at instanceof Date
          ? row.created_at.toISOString()
          : new Date(row.created_at).toISOString(),
    };
  }
}

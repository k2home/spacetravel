import type { Sql } from "postgres";
import { AppError } from "../errors.js";

export interface ResourceDefinitionInput {
  readonly id: string;
  readonly version: number;
  readonly itemId: string;
  readonly itemVersion: number;
  readonly family: string;
  readonly regionTags?: readonly string[];
  readonly bodyTypes?: readonly string[];
  readonly extractionProfile?: Record<string, unknown>;
}

export interface ResourceDefinitionView {
  readonly id: string;
  readonly version: number;
  readonly itemId: string;
  readonly itemVersion: number;
  readonly family: string;
  readonly regionTags: readonly string[];
  readonly bodyTypes: readonly string[];
  readonly extractionProfile: Record<string, unknown>;
  readonly active: boolean;
}

interface ResourceRow {
  resource_id: string;
  version: number;
  item_id: string;
  item_version: number;
  resource_family: string;
  region_tags: string[];
  body_types: string[];
  extraction_profile: Record<string, unknown>;
  active: boolean;
}

function identifier(value: string, field: string): string {
  const normalized = value.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9._-]{1,63}$/.test(normalized)) {
    throw new AppError("Invalid " + field, 400, "VALIDATION_FAILED");
  }
  return normalized;
}

function tags(values: readonly string[] | undefined, field: string): string[] {
  const result = [...new Set((values ?? []).map((value) => identifier(value, field)))].sort();
  if (result.length > 64) {
    throw new AppError(field + " cannot contain more than 64 values", 400, "VALIDATION_FAILED");
  }
  return result;
}

function toView(row: ResourceRow): ResourceDefinitionView {
  return {
    id: row.resource_id,
    version: row.version,
    itemId: row.item_id,
    itemVersion: row.item_version,
    family: row.resource_family,
    regionTags: row.region_tags,
    bodyTypes: row.body_types,
    extractionProfile: row.extraction_profile,
    active: row.active,
  };
}

export class ResourceCatalogService {
  constructor(private readonly sql: Sql) {}

  async define(input: ResourceDefinitionInput): Promise<void> {
    const id = identifier(input.id, "resource id");
    const itemId = identifier(input.itemId, "item id");
    const family = identifier(input.family, "resource family");
    if (
      !Number.isSafeInteger(input.version) ||
      input.version < 1 ||
      !Number.isSafeInteger(input.itemVersion) ||
      input.itemVersion < 1
    ) {
      throw new AppError("Invalid resource or item version", 400, "VALIDATION_FAILED");
    }
    const regionTags = tags(input.regionTags, "region tag");
    const bodyTypes = tags(input.bodyTypes, "body type");
    const profile = input.extractionProfile ?? {};
    if (profile === null || Array.isArray(profile) || typeof profile !== "object") {
      throw new AppError("Extraction profile must be an object", 400, "VALIDATION_FAILED");
    }
    let serialized: string | undefined;
    try {
      serialized = JSON.stringify(profile);
    } catch {
      throw new AppError("Extraction profile must be JSON serializable", 400, "VALIDATION_FAILED");
    }
    if (serialized === undefined || serialized.length > 16_384) {
      throw new AppError("Extraction profile is invalid or too large", 400, "VALIDATION_FAILED");
    }

    await this.sql.begin(async (tx) => {
      const [item] = await tx`SELECT category FROM item_definitions
        WHERE item_id = ${itemId} AND version = ${input.itemVersion}`;
      if (!item) throw new AppError("Resource item definition not found", 404, "ITEM_NOT_FOUND");
      if (item.category !== "resource") {
        throw new AppError(
          "Resource catalog entries must reference resource items",
          409,
          "ITEM_CATEGORY_MISMATCH",
        );
      }
      const [latest] = await tx`SELECT COALESCE(MAX(version), 0) AS version
        FROM resource_definitions WHERE resource_id = ${id}`;
      if (input.version <= Number(latest?.version ?? 0)) {
        throw new AppError(
          "Resource versions must increase monotonically",
          409,
          "RESOURCE_VERSION_EXISTS",
        );
      }
      await tx`UPDATE resource_definitions SET active = false
        WHERE resource_id = ${id} AND active = true`;
      await tx`INSERT INTO resource_definitions
        (resource_id, version, item_id, item_version, resource_family, region_tags, body_types, extraction_profile, active)
        VALUES (${id}, ${input.version}, ${itemId}, ${input.itemVersion}, ${family},
          ${regionTags}, ${bodyTypes}, ${serialized}::text::jsonb, true)`;
    });
  }

  async get(idInput: string, version?: number): Promise<ResourceDefinitionView> {
    const id = identifier(idInput, "resource id");
    if (version !== undefined && (!Number.isSafeInteger(version) || version < 1)) {
      throw new AppError("Invalid resource version", 400, "VALIDATION_FAILED");
    }
    const rows =
      version === undefined
        ? await this.sql<ResourceRow[]>`SELECT resource_id, version, item_id, item_version,
          resource_family, region_tags, body_types, extraction_profile, active
          FROM resource_definitions WHERE resource_id = ${id} AND active = true`
        : await this.sql<ResourceRow[]>`SELECT resource_id, version, item_id, item_version,
          resource_family, region_tags, body_types, extraction_profile, active
          FROM resource_definitions WHERE resource_id = ${id} AND version = ${version}`;
    if (!rows[0]) throw new AppError("Resource definition not found", 404, "RESOURCE_NOT_FOUND");
    return toView(rows[0]);
  }

  async list(
    filters: {
      readonly family?: string;
      readonly regionTag?: string;
      readonly bodyType?: string;
    } = {},
  ): Promise<ResourceDefinitionView[]> {
    const family =
      filters.family === undefined ? null : identifier(filters.family, "resource family");
    const regionTag =
      filters.regionTag === undefined ? null : identifier(filters.regionTag, "region tag");
    const bodyType =
      filters.bodyType === undefined ? null : identifier(filters.bodyType, "body type");
    const rows = await this.sql<ResourceRow[]>`SELECT resource_id, version, item_id, item_version,
      resource_family, region_tags, body_types, extraction_profile, active
      FROM resource_definitions
      WHERE active = true
        AND (${family}::text IS NULL OR resource_family = ${family})
        AND (${regionTag}::text IS NULL OR ${regionTag} = ANY(region_tags))
        AND (${bodyType}::text IS NULL OR ${bodyType} = ANY(body_types))
      ORDER BY resource_family, resource_id`;
    return rows.map(toView);
  }
}

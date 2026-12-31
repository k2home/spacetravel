import { createHash, randomUUID } from "node:crypto";
import type { Sql, TransactionSql } from "postgres";
import { crewCargo, crewOfHold, hasCrewRight } from "../crews/rights.js";
import { AppError } from "../errors.js";

export type InventoryOwnerType = "player" | "ship" | "crew" | "station" | "base";
export type InventoryPrincipalType = "player" | "crew";
export type ItemCategory =
  "resource" | "material" | "component" | "equipment" | "consumable" | "commodity";

export interface ItemDefinitionInput {
  readonly id: string;
  readonly version: number;
  readonly name: string;
  readonly category: ItemCategory;
  readonly stackLimit: number;
  readonly unitWeightGrams: number;
  readonly unitVolumeCm3: number;
  readonly attributes?: Record<string, unknown>;
}

export interface InventoryActor {
  readonly type: InventoryPrincipalType;
  readonly id: string;
}

/** Whose rights apply. A base owns its storage, but only players and crews act. */
export interface InventoryParty {
  readonly type: InventoryOwnerType;
  readonly id: string;
}

export interface InventoryContainerView {
  readonly id: string;
  readonly ownerType: InventoryOwnerType;
  readonly ownerId: string;
  readonly capacityWeightGrams: number;
  readonly capacityVolumeCm3: number;
  readonly usedWeightGrams: number;
  readonly usedVolumeCm3: number;
  readonly revision: number;
  readonly stacks: readonly InventoryStackView[];
}

export interface InventoryStackView {
  readonly id: string;
  readonly itemId: string;
  readonly definitionVersion: number;
  readonly name: string;
  readonly category: ItemCategory;
  readonly quantity: number;
  readonly stackLimit: number;
  readonly unitWeightGrams: number;
  readonly unitVolumeCm3: number;
  readonly attributes: Record<string, unknown>;
}

interface ContainerRow {
  id: string;
  owner_type: InventoryOwnerType;
  owner_id: string;
  capacity_weight_grams: string;
  capacity_volume_cm3: string;
  revision: string;
}

interface DefinitionRow {
  item_id: string;
  version: number;
  display_name: string;
  category: ItemCategory;
  stack_limit: number;
  unit_weight_grams: string;
  unit_volume_cm3: string;
}

interface StackRow {
  id: string;
  container_id: string;
  item_id: string;
  definition_version: number;
  quantity: number;
  attributes: Record<string, unknown>;
  display_name: string;
  category: ItemCategory;
  stack_limit: number;
  unit_weight_grams: string;
  unit_volume_cm3: string;
}

function safeInteger(
  value: number,
  label: string,
  minimum = 0,
  maximum = Number.MAX_SAFE_INTEGER,
): number {
  if (!Number.isSafeInteger(value) || value < minimum || value > maximum) {
    throw new AppError(
      label + " must be a safe integer between " + minimum + " and " + maximum,
      400,
      "INVALID_INVENTORY_VALUE",
    );
  }
  return value;
}

function validateId(value: string, label: string): string {
  const normalized = value.trim();
  if (
    normalized.length < 2 ||
    normalized.length > 64 ||
    !/^[a-z0-9][a-z0-9._-]+$/.test(normalized)
  ) {
    throw new AppError("Invalid " + label, 400, "VALIDATION_FAILED");
  }
  return normalized;
}

function numberFromBigint(value: string, label: string): number {
  const parsed = BigInt(value);
  if (parsed > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw new AppError(label + " exceeds supported safe range", 500, "INVENTORY_VALUE_OVERFLOW");
  }
  return Number(parsed);
}

export class InventoryService {
  constructor(private readonly sql: Sql) {}

  async defineItem(input: ItemDefinitionInput): Promise<void> {
    const id = validateId(input.id, "item id");
    if (!Number.isSafeInteger(input.version) || input.version < 1)
      throw new AppError("Invalid item definition version", 400, "VALIDATION_FAILED");
    const name = input.name.trim();
    if (!name || name.length > 96)
      throw new AppError("Item name must contain 1 to 96 characters", 400, "VALIDATION_FAILED");
    safeInteger(input.stackLimit, "Stack limit", 1);
    safeInteger(input.unitWeightGrams, "Unit weight");
    safeInteger(input.unitVolumeCm3, "Unit volume");
    await this.sql.begin(async (tx) => {
      const serialized = JSON.stringify(input.attributes ?? {});
      if (
        serialized === undefined ||
        (input.attributes !== undefined &&
          (input.attributes === null ||
            Array.isArray(input.attributes) ||
            typeof input.attributes !== "object"))
      ) {
        throw new AppError("Item attributes must be a JSON object", 400, "VALIDATION_FAILED");
      }
      const existing =
        await tx`SELECT COALESCE(MAX(version), 0) AS latest FROM item_definitions WHERE item_id=${id}`;
      if (input.version <= Number(existing[0]?.latest ?? 0)) {
        throw new AppError(
          "Item definition versions must increase monotonically",
          409,
          "ITEM_VERSION_EXISTS",
        );
      }
      await tx`UPDATE item_definitions SET active = false WHERE item_id = ${id} AND active = true`;
      await tx`INSERT INTO item_definitions(item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3, attributes, active)
        VALUES(${id}, ${input.version}, ${name}, ${input.category}, ${input.stackLimit},
          ${String(input.unitWeightGrams)}, ${String(input.unitVolumeCm3)}, ${serialized}::text::jsonb, true)`;
    });
  }

  async createContainer(input: {
    ownerType: InventoryOwnerType;
    ownerId: string;
    capacityWeightGrams: number;
    capacityVolumeCm3: number;
  }): Promise<string> {
    const ownerId = input.ownerId.trim();
    if (!ownerId || ownerId.length > 128)
      throw new AppError("Invalid inventory owner", 400, "VALIDATION_FAILED");
    safeInteger(input.capacityWeightGrams, "Weight capacity");
    safeInteger(input.capacityVolumeCm3, "Volume capacity");
    const id = randomUUID();
    try {
      await this
        .sql`INSERT INTO inventory_containers(id, owner_type, owner_id, capacity_weight_grams, capacity_volume_cm3)
        VALUES(${id}, ${input.ownerType}, ${ownerId}, ${String(input.capacityWeightGrams)}, ${String(input.capacityVolumeCm3)})`;
    } catch (error) {
      if (
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        error.code === "23505"
      ) {
        throw new AppError(
          "An inventory already exists for this owner",
          409,
          "INVENTORY_ALREADY_EXISTS",
        );
      }
      throw error;
    }
    return id;
  }

  async grantAccess(
    containerId: string,
    actor: InventoryActor,
    grant: {
      principal: InventoryActor;
      canView: boolean;
      canDeposit: boolean;
      canWithdraw: boolean;
    },
  ): Promise<void> {
    if (!actor.id.trim() || !grant.principal.id.trim())
      throw new AppError("Invalid inventory principal", 400, "VALIDATION_FAILED");
    await this.sql.begin(async (tx) => {
      const [container] = await tx<
        ContainerRow[]
      >`SELECT * FROM inventory_containers WHERE id = ${containerId} FOR UPDATE`;
      if (!container) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
      if (container.owner_type !== actor.type || container.owner_id !== actor.id) {
        throw new AppError("Only the inventory owner can grant access", 403, "FORBIDDEN");
      }
      await tx`INSERT INTO inventory_access(container_id, principal_type, principal_id, can_view, can_deposit, can_withdraw, granted_by)
        VALUES(${containerId}, ${grant.principal.type}, ${grant.principal.id}, ${grant.canView}, ${grant.canDeposit}, ${grant.canWithdraw}, ${actor.id})
        ON CONFLICT(container_id, principal_type, principal_id) DO UPDATE SET
          can_view = EXCLUDED.can_view, can_deposit = EXCLUDED.can_deposit,
          can_withdraw = EXCLUDED.can_withdraw, granted_by = EXCLUDED.granted_by`;
    });
  }

  async get(containerId: string, actor: InventoryActor): Promise<InventoryContainerView> {
    return this.sql.begin((tx) => this.getWithin(tx, containerId, actor));
  }

  /** Like `get`, as part of the caller's transaction. */
  async getWithin(
    tx: TransactionSql,
    containerId: string,
    actor: InventoryParty,
  ): Promise<InventoryContainerView> {
    const container = await this.authorize(tx, containerId, actor, "view", false);
    const rows = await tx<
      StackRow[]
    >`SELECT s.id, s.container_id, s.item_id, s.definition_version, s.quantity, s.attributes,
      d.display_name, d.category, d.stack_limit, d.unit_weight_grams, d.unit_volume_cm3
      FROM inventory_stacks s JOIN item_definitions d ON d.item_id=s.item_id AND d.version=s.definition_version
      WHERE s.container_id=${containerId} ORDER BY s.item_id, s.id`;
    let usedWeight = 0n;
    let usedVolume = 0n;
    const stacks = rows.map((row) => {
      usedWeight += BigInt(row.unit_weight_grams) * BigInt(row.quantity);
      usedVolume += BigInt(row.unit_volume_cm3) * BigInt(row.quantity);
      return this.toStack(row);
    });
    return {
      id: container.id,
      ownerType: container.owner_type,
      ownerId: container.owner_id,
      capacityWeightGrams: numberFromBigint(container.capacity_weight_grams, "Weight capacity"),
      capacityVolumeCm3: numberFromBigint(container.capacity_volume_cm3, "Volume capacity"),
      usedWeightGrams: numberFromBigint(usedWeight.toString(), "Used weight"),
      usedVolumeCm3: numberFromBigint(usedVolume.toString(), "Used volume"),
      revision: numberFromBigint(container.revision, "Inventory revision"),
      stacks,
    };
  }

  async add(
    containerId: string,
    actor: InventoryActor,
    itemId: string,
    quantity: number,
    idempotencyKey: string,
    attributes: Record<string, unknown> = {},
  ): Promise<void> {
    safeInteger(quantity, "Quantity", 1, 10_000);
    await this.sql.begin(async (tx) => {
      const container = await this.authorize(tx, containerId, actor, "deposit", true);
      if (
        !(await this.claimOperation(tx, idempotencyKey, "items.added", actor, {
          containerId,
          itemId,
          quantity,
          attributes,
        }))
      )
        return;
      const [definition] = await tx<
        DefinitionRow[]
      >`SELECT item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3
        FROM item_definitions WHERE item_id=${itemId} AND active=true ORDER BY version DESC LIMIT 1`;
      if (!definition) throw new AppError("Item definition not found", 404, "ITEM_NOT_FOUND");
      await this.assertCapacity(tx, container, definition, quantity);
      await this.addStacks(tx, containerId, definition, quantity, attributes);
      await this.touch(tx, containerId);
      await this.recordEvent(
        tx,
        idempotencyKey,
        "items.added",
        containerId,
        actor,
        itemId,
        quantity,
        { attributes },
      );
    });
  }

  /**
   * Adds as many units as fit, inside the caller's transaction, and returns that number.
   * `operationKey` must be unique per call; the caller guards against repetition.
   */
  async addFitting(
    tx: TransactionSql,
    input: {
      readonly containerId: string;
      readonly actor: InventoryActor;
      readonly itemId: string;
      readonly quantity: number;
      readonly operationKey: string;
      readonly eventType: string;
      readonly metadata: Record<string, unknown>;
      /** The owner of the storage, if it is not the actor. */
      readonly authorizedAs?: InventoryParty;
    },
  ): Promise<number> {
    const { containerId, actor, itemId, operationKey } = input;
    const container = await this.authorize(
      tx,
      containerId,
      input.authorizedAs ?? actor,
      "deposit",
      true,
    );
    const [definition] = await tx<
      DefinitionRow[]
    >`SELECT item_id, version, display_name, category, stack_limit, unit_weight_grams, unit_volume_cm3
      FROM item_definitions WHERE item_id=${itemId} AND active=true`;
    if (!definition) throw new AppError("Item definition not found", 404, "ITEM_NOT_FOUND");
    const { weight, volume } = await this.usage(tx, containerId);
    const fitting = (
      capacity: string | number | bigint,
      used: bigint,
      unit: string | number | bigint,
    ) => {
      if (BigInt(unit) === 0n) return input.quantity;
      const free = BigInt(capacity) - used;
      return free <= 0n ? 0 : Math.min(input.quantity, Number(free / BigInt(unit)));
    };
    const quantity = Math.min(
      fitting(container.capacity_weight_grams, weight, definition.unit_weight_grams),
      fitting(container.capacity_volume_cm3, volume, definition.unit_volume_cm3),
    );
    if (quantity <= 0) return 0;
    await this.claimOperation(tx, operationKey, input.eventType, actor, { containerId, quantity });
    await this.addStacks(tx, containerId, definition, quantity, {});
    await this.touch(tx, containerId);
    await this.recordEvent(
      tx,
      operationKey,
      input.eventType,
      containerId,
      actor,
      itemId,
      quantity,
      input.metadata,
    );
    return quantity;
  }

  async transfer(
    sourceId: string,
    targetId: string,
    actor: InventoryActor,
    stackId: string,
    quantity: number,
    idempotencyKey: string,
  ): Promise<void> {
    await this.sql.begin((tx) =>
      this.transferWithin(tx, {
        sourceId,
        targetId,
        actor,
        sourceActor: actor,
        targetActor: actor,
        stackId,
        quantity,
        idempotencyKey,
      }),
    );
  }

  /**
   * Moves items as part of the caller's transaction. The caller may name another authorized
   * party for one side, for example the crew. The operation stays recorded under `actor`.
   */
  async transferWithin(
    tx: TransactionSql,
    input: {
      readonly sourceId: string;
      readonly targetId: string;
      readonly actor: InventoryActor;
      readonly sourceActor: InventoryParty;
      readonly targetActor: InventoryParty;
      readonly stackId: string;
      readonly quantity: number;
      readonly idempotencyKey: string;
    },
  ): Promise<void> {
    const { sourceId, targetId, actor, stackId, quantity, idempotencyKey } = input;
    if (sourceId === targetId)
      throw new AppError("Source and target inventory must differ", 400, "INVALID_TRANSFER");
    safeInteger(quantity, "Quantity", 1, 10_000);
    const ids = [sourceId, targetId].sort();
    const locked: ContainerRow[] = [];
    for (const id of ids) {
      const [row] = await tx<
        ContainerRow[]
      >`SELECT * FROM inventory_containers WHERE id=${id} FOR UPDATE`;
      if (!row) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
      locked.push(row);
    }
    const target = locked.find((row) => row.id === targetId)!;
    await this.authorize(tx, sourceId, input.sourceActor, "withdraw", true);
    await this.authorize(tx, targetId, input.targetActor, "deposit", true);
    await this.assertCrewCargo(tx, sourceId, target, actor);
    if (
      !(await this.claimOperation(tx, idempotencyKey, "items.transferred", actor, {
        sourceId,
        targetId,
        stackId,
        quantity,
      }))
    )
      return;
    const [stack] = await tx<
      StackRow[]
    >`SELECT s.id, s.container_id, s.item_id, s.definition_version, s.quantity, s.attributes,
      d.display_name, d.category, d.stack_limit, d.unit_weight_grams, d.unit_volume_cm3
      FROM inventory_stacks s JOIN item_definitions d ON d.item_id=s.item_id AND d.version=s.definition_version
      WHERE s.id=${stackId} AND s.container_id=${sourceId} FOR UPDATE OF s`;
    if (!stack) throw new AppError("Inventory stack not found", 404, "STACK_NOT_FOUND");
    if (quantity > stack.quantity)
      throw new AppError("Transfer quantity exceeds stack quantity", 409, "INSUFFICIENT_ITEMS");
    const definition: DefinitionRow = {
      item_id: stack.item_id,
      version: stack.definition_version,
      display_name: stack.display_name,
      category: stack.category,
      stack_limit: stack.stack_limit,
      unit_weight_grams: stack.unit_weight_grams,
      unit_volume_cm3: stack.unit_volume_cm3,
    };
    await this.assertCapacity(tx, target, definition, quantity);
    if (quantity === stack.quantity) {
      await tx`DELETE FROM inventory_stacks WHERE id=${stackId}`;
    } else {
      await tx`UPDATE inventory_stacks SET quantity=quantity-${quantity}, updated_at=now() WHERE id=${stackId}`;
    }
    await this.addStacks(tx, targetId, definition, quantity, stack.attributes);
    await this.touch(tx, sourceId);
    await this.touch(tx, targetId);
    await this.recordEvent(
      tx,
      idempotencyKey,
      "items.transferred.out",
      sourceId,
      actor,
      stack.item_id,
      quantity,
      { targetId, stackId },
      "source",
    );
    await this.recordEvent(
      tx,
      idempotencyKey,
      "items.transferred.in",
      targetId,
      actor,
      stack.item_id,
      quantity,
      { sourceId, stackId },
      "target",
    );
  }

  async split(
    containerId: string,
    actor: InventoryActor,
    stackId: string,
    quantity: number,
    idempotencyKey: string,
  ): Promise<string> {
    safeInteger(quantity, "Quantity", 1, 10_000);
    return this.sql.begin(async (tx) => {
      await this.authorize(tx, containerId, actor, "withdraw", true);
      if (
        !(await this.claimOperation(tx, idempotencyKey, "stack.split", actor, {
          containerId,
          stackId,
          quantity,
        }))
      ) {
        const [existing] = await tx`SELECT metadata->>'newStackId' AS stack_id FROM inventory_events
          WHERE operation_key=${idempotencyKey} AND event_type='stack.split' LIMIT 1`;
        if (!existing?.stack_id)
          throw new AppError(
            "Inventory operation result is unavailable",
            409,
            "IDEMPOTENCY_RESULT_UNAVAILABLE",
          );
        return String(existing.stack_id);
      }
      const [stack] = await tx`SELECT id, item_id, definition_version, quantity, attributes
        FROM inventory_stacks WHERE id=${stackId} AND container_id=${containerId} FOR UPDATE`;
      if (!stack) throw new AppError("Inventory stack not found", 404, "STACK_NOT_FOUND");
      if (quantity >= stack.quantity)
        throw new AppError("Split quantity must be smaller than the stack", 400, "INVALID_SPLIT");
      const [definition] = await tx`SELECT stack_limit FROM item_definitions
        WHERE item_id=${stack.item_id} AND version=${stack.definition_version}`;
      if (!definition || quantity > definition.stack_limit)
        throw new AppError("Invalid split quantity", 400, "INVALID_SPLIT");
      const id = randomUUID();
      await tx`UPDATE inventory_stacks SET quantity=quantity-${quantity}, updated_at=now() WHERE id=${stackId}`;
      await tx`INSERT INTO inventory_stacks(id, container_id, item_id, definition_version, quantity, attributes)
        VALUES(${id}, ${containerId}, ${stack.item_id}, ${stack.definition_version}, ${quantity}, ${JSON.stringify(stack.attributes)}::text::jsonb)`;
      await this.touch(tx, containerId);
      await this.recordEvent(
        tx,
        idempotencyKey,
        "stack.split",
        containerId,
        actor,
        String(stack.item_id),
        quantity,
        { sourceStackId: stackId, newStackId: id },
      );
      return id;
    });
  }

  async resize(
    containerId: string,
    actor: InventoryActor,
    capacityWeightGrams: number,
    capacityVolumeCm3: number,
  ): Promise<void> {
    safeInteger(capacityWeightGrams, "Weight capacity");
    safeInteger(capacityVolumeCm3, "Volume capacity");
    await this.sql.begin(async (tx) => {
      const container = await this.authorize(tx, containerId, actor, "deposit", true);
      if (container.owner_type !== actor.type || container.owner_id !== actor.id) {
        throw new AppError("Only the inventory owner can resize storage", 403, "FORBIDDEN");
      }
      const [used] = await tx`SELECT
        COALESCE(SUM(s.quantity::numeric * d.unit_weight_grams::numeric),0)::text AS weight,
        COALESCE(SUM(s.quantity::numeric * d.unit_volume_cm3::numeric),0)::text AS volume
        FROM inventory_stacks s JOIN item_definitions d ON d.item_id=s.item_id AND d.version=s.definition_version
        WHERE s.container_id=${containerId}`;
      if (
        BigInt(String(used?.weight ?? "0")) > BigInt(capacityWeightGrams) ||
        BigInt(String(used?.volume ?? "0")) > BigInt(capacityVolumeCm3)
      ) {
        throw new AppError(
          "New capacity is below current inventory usage",
          409,
          "CAPACITY_EXCEEDED",
        );
      }
      await tx`UPDATE inventory_containers SET capacity_weight_grams=${String(capacityWeightGrams)},
        capacity_volume_cm3=${String(capacityVolumeCm3)}, revision=revision+1, updated_at=now()
        WHERE id=${container.id}`;
    });
  }

  async revokeAccess(
    containerId: string,
    actor: InventoryActor,
    principal: InventoryActor,
  ): Promise<void> {
    await this.sql.begin(async (tx) => {
      const container = await this.authorize(tx, containerId, actor, "deposit", true);
      if (container.owner_type !== actor.type || container.owner_id !== actor.id) {
        throw new AppError("Only the inventory owner can revoke access", 403, "FORBIDDEN");
      }
      await tx`DELETE FROM inventory_access WHERE container_id=${containerId}
        AND principal_type=${principal.type} AND principal_id=${principal.id}`;
    });
  }

  async consume(
    containerId: string,
    actor: InventoryActor,
    stackId: string,
    quantity: number,
    idempotencyKey: string,
  ): Promise<void> {
    safeInteger(quantity, "Quantity", 1, 10_000);
    await this.sql.begin(async (tx) => {
      await this.authorize(tx, containerId, actor, "withdraw", true);
      if (
        !(await this.claimOperation(tx, idempotencyKey, "items.consumed", actor, {
          containerId,
          stackId,
          quantity,
        }))
      )
        return;
      const [stack] =
        await tx`SELECT id, item_id, quantity FROM inventory_stacks WHERE id=${stackId} AND container_id=${containerId} FOR UPDATE`;
      if (!stack) throw new AppError("Inventory stack not found", 404, "STACK_NOT_FOUND");
      if (quantity > stack.quantity)
        throw new AppError("Consume quantity exceeds stack quantity", 409, "INSUFFICIENT_ITEMS");
      if (quantity === stack.quantity) await tx`DELETE FROM inventory_stacks WHERE id=${stackId}`;
      else
        await tx`UPDATE inventory_stacks SET quantity=quantity-${quantity}, updated_at=now() WHERE id=${stackId}`;
      await this.touch(tx, containerId);
      await this.recordEvent(
        tx,
        idempotencyKey,
        "items.consumed",
        containerId,
        actor,
        String(stack.item_id),
        quantity,
        { stackId },
      );
    });
  }

  /**
   * Removes interchangeable items, across several stacks if needed, as part of the caller's
   * transaction. Returns false and changes nothing if there are too few.
   */
  async take(
    tx: TransactionSql,
    input: {
      readonly containerId: string;
      readonly actor: InventoryActor;
      readonly itemId: string;
      readonly quantity: number;
      readonly operationKey: string;
      readonly eventType: string;
      readonly metadata: Record<string, unknown>;
      /** The owner of the storage, if it is not the actor. */
      readonly authorizedAs?: InventoryParty;
      /** The player alone benefits, so cargo of a crew ship must not be used. */
      readonly personal?: boolean;
    },
  ): Promise<boolean> {
    const { containerId, actor, itemId, quantity, operationKey, eventType } = input;
    await this.authorize(tx, containerId, input.authorizedAs ?? actor, "withdraw", true);
    if (input.personal && (await crewOfHold(tx, containerId))) throw crewCargo();
    const stacks = await tx`SELECT id, quantity FROM inventory_stacks
      WHERE container_id=${containerId} AND item_id=${itemId} AND attributes = '{}'::jsonb
      ORDER BY quantity, created_at, id FOR UPDATE`;
    if (stacks.reduce((sum, stack) => sum + Number(stack.quantity), 0) < quantity) return false;
    await this.claimOperation(tx, operationKey, eventType, actor, {
      containerId,
      itemId,
      quantity,
    });
    let remaining = quantity;
    for (const stack of stacks) {
      if (remaining === 0) break;
      const taken = Math.min(remaining, Number(stack.quantity));
      if (taken === Number(stack.quantity))
        await tx`DELETE FROM inventory_stacks WHERE id=${stack.id}`;
      else
        await tx`UPDATE inventory_stacks SET quantity=quantity-${taken}, updated_at=now()
          WHERE id=${stack.id}`;
      remaining -= taken;
    }
    await this.touch(tx, containerId);
    await this.recordEvent(
      tx,
      operationKey,
      eventType,
      containerId,
      actor,
      itemId,
      quantity,
      input.metadata,
    );
    return true;
  }

  private async claimOperation(
    tx: TransactionSql,
    key: string,
    action: string,
    actor: InventoryActor,
    input: unknown,
  ): Promise<boolean> {
    if (!/^[A-Za-z0-9._:-]{8,128}$/.test(key)) {
      throw new AppError("A valid idempotency key is required", 400, "INVALID_IDEMPOTENCY_KEY");
    }
    const fingerprint = createHash("sha256")
      .update(JSON.stringify({ action, actor, input }))
      .digest("hex");
    const inserted =
      await tx`INSERT INTO inventory_operations(idempotency_key, fingerprint, action, actor_type, actor_id)
      VALUES(${key}, ${fingerprint}, ${action}, ${actor.type}, ${actor.id})
      ON CONFLICT(idempotency_key) DO NOTHING RETURNING idempotency_key`;
    if (inserted.length) return true;
    const [existing] =
      await tx`SELECT fingerprint, action, actor_type, actor_id FROM inventory_operations
      WHERE idempotency_key=${key}`;
    if (
      !existing ||
      existing.fingerprint !== fingerprint ||
      existing.action !== action ||
      existing.actor_type !== actor.type ||
      existing.actor_id !== actor.id
    ) {
      throw new AppError(
        "Idempotency key was already used for a different operation",
        409,
        "IDEMPOTENCY_CONFLICT",
      );
    }
    return false;
  }

  private async recordEvent(
    tx: TransactionSql,
    operationKey: string,
    eventType: string,
    containerId: string,
    actor: InventoryActor,
    itemId: string | null,
    quantity: number | null,
    metadata: Record<string, unknown>,
    suffix = "event",
  ): Promise<void> {
    await tx`INSERT INTO inventory_events(event_key, operation_key, container_id, actor_type, actor_id, event_type, item_id, quantity, metadata)
      VALUES(${operationKey + ":" + suffix}, ${operationKey}, ${containerId}, ${actor.type}, ${actor.id},
        ${eventType}, ${itemId}, ${quantity}, ${JSON.stringify(metadata)}::text::jsonb)`;
  }

  /** Cargo of a crew ship leaves the crew only through members who may take its goods. */
  private async assertCrewCargo(
    tx: TransactionSql,
    sourceId: string,
    target: ContainerRow,
    actor: InventoryActor,
  ): Promise<void> {
    const crewId = await crewOfHold(tx, sourceId);
    if (!crewId || (target.owner_type === "crew" && target.owner_id === crewId)) return;
    if ((await crewOfHold(tx, target.id)) === crewId) return;
    const [base] = await tx`SELECT 1 FROM bases base
      JOIN planet_claims claim ON claim.planet_id = base.planet_id
      WHERE ${target.owner_type} = 'base' AND base.id::text = ${target.owner_id}
        AND claim.owner_type = 'crew' AND claim.owner_id = ${crewId}`;
    if (base || (await hasCrewRight(tx, crewId, actor.id, "storage_goods"))) return;
    throw crewCargo();
  }

  private async authorize(
    tx: TransactionSql,
    id: string,
    actor: InventoryParty,
    action: "view" | "deposit" | "withdraw",
    lock: boolean,
  ): Promise<ContainerRow> {
    const [container] = lock
      ? await tx<ContainerRow[]>`SELECT * FROM inventory_containers WHERE id=${id} FOR UPDATE`
      : await tx<ContainerRow[]>`SELECT * FROM inventory_containers WHERE id=${id}`;
    if (!container) throw new AppError("Inventory not found", 404, "INVENTORY_NOT_FOUND");
    if (container.owner_type === actor.type && container.owner_id === actor.id) return container;
    const rows =
      action === "view"
        ? await tx`SELECT 1 FROM inventory_access WHERE container_id=${id} AND principal_type=${actor.type} AND principal_id=${actor.id} AND can_view=true`
        : action === "deposit"
          ? await tx`SELECT 1 FROM inventory_access WHERE container_id=${id} AND principal_type=${actor.type} AND principal_id=${actor.id} AND can_deposit=true`
          : await tx`SELECT 1 FROM inventory_access WHERE container_id=${id} AND principal_type=${actor.type} AND principal_id=${actor.id} AND can_withdraw=true`;
    if (rows.length === 0) throw new AppError("Inventory access denied", 403, "FORBIDDEN");
    return container;
  }

  /** Units of an item that still fit into a storage. */
  async room(containerId: string, itemId: string): Promise<number> {
    const [row] = await this.sql<Array<{ units: number }>>`
      SELECT GREATEST(0, LEAST(
        COALESCE((hold.capacity_weight_grams - used.weight) / NULLIF(item.unit_weight_grams, 0),
          2147483647),
        COALESCE((hold.capacity_volume_cm3 - used.volume) / NULLIF(item.unit_volume_cm3, 0),
          2147483647)))::float8 AS units
      FROM inventory_containers hold, item_definitions item, LATERAL (
        SELECT COALESCE(sum(stack.quantity * stored.unit_weight_grams), 0) AS weight,
          COALESCE(sum(stack.quantity * stored.unit_volume_cm3), 0) AS volume
        FROM inventory_stacks stack JOIN item_definitions stored
          ON stored.item_id = stack.item_id AND stored.version = stack.definition_version
        WHERE stack.container_id = hold.id) used
      WHERE hold.id = ${containerId}::uuid AND item.item_id = ${itemId} AND item.active`;
    return Math.floor(row?.units ?? 0);
  }

  private async usage(
    tx: TransactionSql,
    containerId: string,
  ): Promise<{ weight: bigint; volume: bigint }> {
    const [used] = await tx`SELECT
      COALESCE(SUM(s.quantity::numeric * d.unit_weight_grams::numeric),0)::text AS weight,
      COALESCE(SUM(s.quantity::numeric * d.unit_volume_cm3::numeric),0)::text AS volume
      FROM inventory_stacks s JOIN item_definitions d ON d.item_id=s.item_id AND d.version=s.definition_version
      WHERE s.container_id=${containerId}`;
    return {
      weight: BigInt(String(used?.weight ?? "0")),
      volume: BigInt(String(used?.volume ?? "0")),
    };
  }

  private async assertCapacity(
    tx: TransactionSql,
    container: ContainerRow,
    definition: DefinitionRow,
    quantity: number,
  ): Promise<void> {
    const used = await this.usage(tx, container.id);
    const weight = used.weight + BigInt(definition.unit_weight_grams) * BigInt(quantity);
    const volume = used.volume + BigInt(definition.unit_volume_cm3) * BigInt(quantity);
    if (
      weight > BigInt(container.capacity_weight_grams) ||
      volume > BigInt(container.capacity_volume_cm3)
    ) {
      throw new AppError("Inventory capacity exceeded", 409, "CAPACITY_EXCEEDED");
    }
  }

  private async addStacks(
    tx: TransactionSql,
    containerId: string,
    definition: DefinitionRow,
    quantity: number,
    attributes: Record<string, unknown>,
  ): Promise<void> {
    let remaining = quantity;
    const matches = await tx`SELECT id, quantity FROM inventory_stacks
      WHERE container_id=${containerId} AND item_id=${definition.item_id}
        AND definition_version=${definition.version} AND attributes=${JSON.stringify(attributes)}::text::jsonb
      ORDER BY created_at, id FOR UPDATE`;
    for (const match of matches) {
      if (remaining === 0) break;
      const available = definition.stack_limit - Number(match.quantity);
      if (available <= 0) continue;
      const amount = Math.min(remaining, available);
      await tx`UPDATE inventory_stacks SET quantity=quantity+${amount}, updated_at=now() WHERE id=${match.id}`;
      remaining -= amount;
    }
    while (remaining > 0) {
      const amount = Math.min(remaining, definition.stack_limit);
      await tx`INSERT INTO inventory_stacks(id, container_id, item_id, definition_version, quantity, attributes)
        VALUES(${randomUUID()}, ${containerId}, ${definition.item_id}, ${definition.version}, ${amount}, ${JSON.stringify(attributes)}::text::jsonb)`;
      remaining -= amount;
    }
  }

  private async touch(tx: TransactionSql, containerId: string): Promise<void> {
    await tx`UPDATE inventory_containers SET revision=revision+1, updated_at=now() WHERE id=${containerId}`;
  }

  private toStack(row: StackRow): InventoryStackView {
    return {
      id: row.id,
      itemId: row.item_id,
      definitionVersion: row.definition_version,
      name: row.display_name,
      category: row.category,
      quantity: row.quantity,
      stackLimit: row.stack_limit,
      unitWeightGrams: numberFromBigint(row.unit_weight_grams, "Unit weight"),
      unitVolumeCm3: numberFromBigint(row.unit_volume_cm3, "Unit volume"),
      attributes: row.attributes,
    };
  }
}

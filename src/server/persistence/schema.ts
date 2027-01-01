import {
  bigserial,
  boolean,
  foreignKey,
  bigint,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
  uniqueIndex,
} from "drizzle-orm/pg-core";

export const playerStates = pgTable("player_states", {
  playerId: uuid("player_id").primaryKey(),
  state: jsonb("state").$type<Record<string, unknown>>().notNull(),
  version: integer("version").notNull().default(1),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const worldSectors = pgTable(
  "world_sectors",
  {
    x: integer("x").notNull(),
    y: integer("y").notNull(),
    z: integer("z").notNull(),
    seed: text("seed").notNull(),
    generatorVersion: integer("generator_version").notNull(),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    generatedAt: timestamp("generated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.x, table.y, table.z] })],
);

export const worldEvents = pgTable("world_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  aggregateType: text("aggregate_type").notNull(),
  aggregateId: text("aggregate_id").notNull(),
  eventType: text("event_type").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const entityOwnership = pgTable(
  "entity_ownership",
  {
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.entityType, table.entityId] })],
);

export const idempotencyRecords = pgTable("idempotency_records", {
  key: text("idempotency_key").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  status: text("status").notNull(),
  leaseToken: uuid("lease_token"),
  leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true, mode: "date" }),
  result: jsonb("result"),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }),
});

export const auditEvents = pgTable("audit_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
  actorId: text("actor_id").notNull(),
  action: text("action").notNull(),
  targetType: text("target_type").notNull(),
  targetId: text("target_id").notNull(),
  metadata: jsonb("metadata").$type<Record<string, string | number | boolean>>().notNull(),
});

export const accounts = pgTable("accounts", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  playerName: text("player_name").notNull(),
  passwordHash: text("password_hash").notNull(),
  status: text("status").notNull(),
  totpSecretEncrypted: text("totp_secret_encrypted"),
  totpEnabledAt: timestamp("totp_enabled_at", { withTimezone: true, mode: "date" }),
  lastTotpStep: bigint("last_totp_step", { mode: "number" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  emailVerifiedAt: timestamp("email_verified_at", { withTimezone: true, mode: "date" }),
});

export const accountRoles = pgTable(
  "account_roles",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.role] })],
);

export const accountInvites = pgTable("account_invites", {
  id: uuid("id").primaryKey(),
  email: text("email").notNull(),
  role: text("role").notNull(),
  tokenHash: text("token_hash").notNull().unique(),
  createdBy: uuid("created_by").references(() => accounts.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
});

export const abuseReports = pgTable("abuse_reports", {
  id: uuid("id").primaryKey(),
  reporterId: uuid("reporter_id").references(() => accounts.id, { onDelete: "set null" }),
  playerId: uuid("player_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  note: text("note").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  decision: text("decision"),
  handledBy: uuid("handled_by").references(() => accounts.id, { onDelete: "set null" }),
  handledAt: timestamp("handled_at", { withTimezone: true, mode: "date" }),
});

/** What players think about the game, with the answer of the administration. */
export const playerFeedback = pgTable("player_feedback", {
  id: uuid("id").primaryKey(),
  playerId: uuid("player_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  body: text("body").notNull(),
  page: text("page").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  answer: text("answer"),
  handledBy: uuid("handled_by").references(() => accounts.id, { onDelete: "set null" }),
  handledAt: timestamp("handled_at", { withTimezone: true, mode: "date" }),
});

/** Also a tombstone: the row stays when the account is gone. */
export const accountDeletions = pgTable("account_deletions", {
  accountId: uuid("account_id").primaryKey(),
  requestedAt: timestamp("requested_at", { withTimezone: true, mode: "date" }).notNull(),
  dueAt: timestamp("due_at", { withTimezone: true, mode: "date" }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true, mode: "date" }),
});

export const accountSessions = pgTable("account_sessions", {
  id: uuid("id").primaryKey(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  csrfHash: text("csrf_hash").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true, mode: "date" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true, mode: "date" }),
});

export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: uuid("id").primaryKey(),
  accountId: uuid("account_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
});

export const accountRecoveryCodes = pgTable(
  "account_recovery_codes",
  {
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [primaryKey({ columns: [table.accountId, table.codeHash] })],
);

export const worldSystems = pgTable(
  "world_systems",
  {
    systemId: text("system_id").primaryKey(),
    sectorX: integer("sector_x").notNull(),
    sectorY: integer("sector_y").notNull(),
    sectorZ: integer("sector_z").notNull(),
    seed: text("seed").notNull(),
    generatorVersion: integer("generator_version").notNull(),
    state: jsonb("state").$type<Record<string, unknown>>().notNull(),
    materializedAt: timestamp("materialized_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.sectorX, table.sectorY, table.sectorZ],
      foreignColumns: [worldSectors.x, worldSectors.y, worldSectors.z],
    }),
  ],
);
export const systemDiscoveries = pgTable(
  "system_discoveries",
  {
    systemId: text("system_id")
      .primaryKey()
      .references(() => worldSystems.systemId, { onDelete: "restrict" }),
    sectorX: integer("sector_x").notNull(),
    sectorY: integer("sector_y").notNull(),
    sectorZ: integer("sector_z").notNull(),
    discovererId: text("discoverer_id").notNull(),
    discoveredAt: timestamp("discovered_at", { withTimezone: true, mode: "date" }).notNull(),
    firstDiscoverer: boolean("first_discoverer").notNull().default(false),
  },
  (table) => [
    foreignKey({
      columns: [table.sectorX, table.sectorY, table.sectorZ],
      foreignColumns: [worldSectors.x, worldSectors.y, worldSectors.z],
    }),
  ],
);

export const stations = pgTable("stations", {
  id: uuid("id").primaryKey(),
  systemId: text("system_id")
    .notNull()
    .references(() => worldSystems.systemId, { onDelete: "restrict" }),
  name: text("name").notNull(),
  stationType: text("station_type").notNull(),
  operatorType: text("operator_type").notNull(),
  operatorId: text("operator_id"),
  status: text("status").notNull().default("operational"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const stationServices = pgTable(
  "station_services",
  {
    stationId: uuid("station_id")
      .notNull()
      .references(() => stations.id, { onDelete: "cascade" }),
    serviceType: text("service_type").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    configuration: jsonb("configuration").$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.stationId, table.serviceType] })],
);

export const itemDefinitions = pgTable(
  "item_definitions",
  {
    itemId: text("item_id").notNull(),
    version: integer("version").notNull(),
    displayName: text("display_name").notNull(),
    category: text("category").notNull(),
    stackLimit: integer("stack_limit").notNull(),
    unitWeightGrams: bigint("unit_weight_grams", { mode: "number" }).notNull(),
    unitVolumeCm3: bigint("unit_volume_cm3", { mode: "number" }).notNull(),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.itemId, table.version] })],
);

export const resourceDefinitions = pgTable(
  "resource_definitions",
  {
    resourceId: text("resource_id").notNull(),
    version: integer("version").notNull(),
    itemId: text("item_id").notNull(),
    itemVersion: integer("item_version").notNull(),
    resourceFamily: text("resource_family").notNull(),
    regionTags: text("region_tags").array().notNull().default([]),
    bodyTypes: text("body_types").array().notNull().default([]),
    extractionProfile: jsonb("extraction_profile")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.resourceId, table.version] }),
    foreignKey({
      columns: [table.itemId, table.itemVersion],
      foreignColumns: [itemDefinitions.itemId, itemDefinitions.version],
    }),
  ],
);

export const inventoryContainers = pgTable("inventory_containers", {
  id: uuid("id").primaryKey(),
  ownerType: text("owner_type").notNull(),
  ownerId: text("owner_id").notNull(),
  capacityWeightGrams: bigint("capacity_weight_grams", { mode: "number" }).notNull(),
  capacityVolumeCm3: bigint("capacity_volume_cm3", { mode: "number" }).notNull(),
  revision: bigint("revision", { mode: "number" }).notNull().default(1),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const inventoryAccess = pgTable(
  "inventory_access",
  {
    containerId: uuid("container_id")
      .notNull()
      .references(() => inventoryContainers.id, { onDelete: "cascade" }),
    principalType: text("principal_type").notNull(),
    principalId: text("principal_id").notNull(),
    canView: boolean("can_view").notNull().default(true),
    canDeposit: boolean("can_deposit").notNull().default(false),
    canWithdraw: boolean("can_withdraw").notNull().default(false),
    grantedBy: text("granted_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.containerId, table.principalType, table.principalId] })],
);

export const inventoryStacks = pgTable(
  "inventory_stacks",
  {
    id: uuid("id").primaryKey(),
    containerId: uuid("container_id")
      .notNull()
      .references(() => inventoryContainers.id, { onDelete: "restrict" }),
    itemId: text("item_id").notNull(),
    definitionVersion: integer("definition_version").notNull(),
    quantity: integer("quantity").notNull(),
    attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.itemId, table.definitionVersion],
      foreignColumns: [itemDefinitions.itemId, itemDefinitions.version],
    }),
  ],
);

export const inventoryOperations = pgTable("inventory_operations", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  action: text("action").notNull(),
  actorType: text("actor_type").notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const inventoryEvents = pgTable("inventory_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  eventKey: text("event_key").notNull().unique(),
  operationKey: text("operation_key")
    .notNull()
    .references(() => inventoryOperations.idempotencyKey, { onDelete: "restrict" }),
  containerId: uuid("container_id").notNull(),
  actorType: text("actor_type").notNull(),
  actorId: text("actor_id").notNull(),
  eventType: text("event_type").notNull(),
  itemId: text("item_id"),
  quantity: integer("quantity"),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const currencies = pgTable("currencies", {
  currencyCode: text("currency_code").primaryKey(),
  displayName: text("display_name").notNull(),
  currencyKind: text("currency_kind").notNull(),
  scopeId: text("scope_id"),
  fractionDigits: integer("fraction_digits").notNull().default(2),
  enabled: boolean("enabled").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const currencyAccounts = pgTable(
  "currency_accounts",
  {
    id: uuid("id").primaryKey(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    currencyCode: text("currency_code")
      .notNull()
      .references(() => currencies.currencyCode, { onDelete: "restrict" }),
    balanceMinorUnits: bigint("balance_minor_units", { mode: "bigint" }).notNull().default(0n),
    revision: bigint("revision", { mode: "bigint" }).notNull().default(1n),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("currency_accounts_owner_currency_uq").on(
      table.ownerType,
      table.ownerId,
      table.currencyCode,
    ),
    uniqueIndex("currency_accounts_id_currency_uq").on(table.id, table.currencyCode),
  ],
);

export const moneyOperations = pgTable("money_operations", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  action: text("action").notNull(),
  actorType: text("actor_type").notNull(),
  actorId: text("actor_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const moneyLedgerEntries = pgTable(
  "money_ledger_entries",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    operationKey: text("operation_key")
      .notNull()
      .references(() => moneyOperations.idempotencyKey, { onDelete: "restrict" }),
    accountId: uuid("account_id").notNull(),
    currencyCode: text("currency_code").notNull(),
    entryType: text("entry_type").notNull(),
    amountMinorUnits: bigint("amount_minor_units", { mode: "bigint" }).notNull(),
    balanceAfterMinorUnits: bigint("balance_after_minor_units", { mode: "bigint" }).notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.accountId, table.currencyCode],
      foreignColumns: [currencyAccounts.id, currencyAccounts.currencyCode],
    }),
  ],
);

export const currencyExchangeRates = pgTable(
  "currency_exchange_rates",
  {
    sourceCurrencyCode: text("source_currency_code")
      .notNull()
      .references(() => currencies.currencyCode, { onDelete: "restrict" }),
    targetCurrencyCode: text("target_currency_code")
      .notNull()
      .references(() => currencies.currencyCode, { onDelete: "restrict" }),
    numerator: bigint("numerator", { mode: "bigint" }).notNull(),
    denominator: bigint("denominator", { mode: "bigint" }).notNull(),
    effectiveFrom: timestamp("effective_from", { withTimezone: true, mode: "date" }).notNull(),
    createdBy: text("created_by").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.sourceCurrencyCode, table.targetCurrencyCode, table.effectiveFrom],
    }),
  ],
);

export const marketShops = pgTable("market_shops", {
  id: uuid("id").primaryKey(),
  stationId: uuid("station_id")
    .notNull()
    .references(() => stations.id, { onDelete: "restrict" }),
  ownerType: text("owner_type").notNull(),
  ownerId: text("owner_id").notNull(),
  shopName: text("shop_name").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const marketOperations = pgTable("market_operations", {
  idempotencyKey: text("idempotency_key").primaryKey(),
  fingerprint: text("fingerprint").notNull(),
  action: text("action").notNull(),
  actorType: text("actor_type").notNull(),
  actorId: text("actor_id").notNull(),
  result: jsonb("result").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const marketOffers = pgTable(
  "market_offers",
  {
    id: uuid("id").primaryKey(),
    shopId: uuid("shop_id")
      .notNull()
      .references(() => marketShops.id, { onDelete: "restrict" }),
    offerSide: text("offer_side").notNull(),
    itemId: text("item_id").notNull(),
    definitionVersion: integer("definition_version").notNull(),
    currencyCode: text("currency_code")
      .notNull()
      .references(() => currencies.currencyCode, { onDelete: "restrict" }),
    unitPriceMinorUnits: bigint("unit_price_minor_units", { mode: "bigint" }).notNull(),
    initialQuantity: integer("initial_quantity").notNull(),
    remainingQuantity: integer("remaining_quantity").notNull(),
    status: text("status").notNull().default("open"),
    revision: bigint("revision", { mode: "bigint" }).notNull().default(1n),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      columns: [table.itemId, table.definitionVersion],
      foreignColumns: [itemDefinitions.itemId, itemDefinitions.version],
    }),
  ],
);

export const marketOfferEscrow = pgTable("market_offer_escrow", {
  offerId: uuid("offer_id")
    .primaryKey()
    .references(() => marketOffers.id, { onDelete: "restrict" }),
  attributes: jsonb("attributes").$type<Record<string, unknown>>().notNull().default({}),
  quantity: integer("quantity").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const marketTransactions = pgTable("market_transactions", {
  id: uuid("id").primaryKey(),
  idempotencyKey: text("idempotency_key")
    .notNull()
    .unique()
    .references(() => marketOperations.idempotencyKey, { onDelete: "restrict" }),
  offerId: uuid("offer_id")
    .notNull()
    .references(() => marketOffers.id, { onDelete: "restrict" }),
  buyerType: text("buyer_type").notNull(),
  buyerId: text("buyer_id").notNull(),
  sellerType: text("seller_type").notNull(),
  sellerId: text("seller_id").notNull(),
  itemId: text("item_id").notNull(),
  quantity: integer("quantity").notNull(),
  currencyCode: text("currency_code")
    .notNull()
    .references(() => currencies.currencyCode, { onDelete: "restrict" }),
  unitPriceMinorUnits: bigint("unit_price_minor_units", { mode: "bigint" }).notNull(),
  totalPriceMinorUnits: bigint("total_price_minor_units", { mode: "bigint" }).notNull(),
  feeMinorUnits: bigint("fee_minor_units", { mode: "bigint" }).notNull(),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const shipPositions = pgTable("ship_positions", {
  shipId: text("ship_id").primaryKey(),
  playerId: text("player_id").notNull(),
  location: jsonb("location").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  place: jsonb("place"),
  heading: jsonb("heading"),
});

export const shipTrips = pgTable("ship_trips", {
  id: uuid("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  requestFingerprint: text("request_fingerprint").notNull(),
  shipId: text("ship_id")
    .notNull()
    .references(() => shipPositions.shipId, { onDelete: "restrict" }),
  playerId: text("player_id").notNull(),
  origin: jsonb("origin").notNull(),
  destination: jsonb("destination").notNull(),
  route: jsonb("route").notNull(),
  graphRevision: text("graph_revision").notNull(),
  fuelReserved: doublePrecision("fuel_reserved").notNull(),
  status: text("status").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  arrivesAt: timestamp("arrives_at", { withTimezone: true, mode: "date" }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }),
  pausedAt: timestamp("paused_at", { withTimezone: true, mode: "date" }),
  departedAt: timestamp("departed_at", { withTimezone: true, mode: "date" }),
  stops: jsonb("stops").notNull(),
  refuel: boolean("refuel").notNull().default(false),
  speedFactor: doublePrecision("speed_factor").notNull().default(1),
  convoyId: uuid("convoy_id"),
  fleetId: text("fleet_id"),
  halted: boolean("halted").notNull().default(false),
  upkeepDue: boolean("upkeep_due").notNull().default(true),
});

export const shipOrders = pgTable("ship_orders", {
  shipId: text("ship_id")
    .primaryKey()
    .references(() => shipPositions.shipId, { onDelete: "cascade" }),
  id: uuid("id").notNull().unique(),
  playerId: uuid("player_id").notNull(),
  steps: jsonb("steps").notNull(),
  repeating: boolean("repeating").notNull(),
  autoCombat: boolean("auto_combat").notNull(),
  status: text("status").notNull(),
  step: integer("step").notNull().default(0),
  run: integer("run").notNull().default(0),
  attempts: integer("attempts").notNull().default(0),
  problem: text("problem"),
  nextAt: timestamp("next_at", { withTimezone: true, mode: "date" }).notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const shipCosts = pgTable("ship_costs", {
  tripId: uuid("trip_id")
    .primaryKey()
    .references(() => shipTrips.id, { onDelete: "cascade" }),
  shipId: text("ship_id").notNull(),
  payerType: text("payer_type").notNull(),
  payerId: uuid("payer_id").notNull(),
  amountMinorUnits: bigint("amount_minor_units", { mode: "bigint" }).notNull(),
  paid: boolean("paid").notNull(),
  chargedAt: timestamp("charged_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const lostShips = pgTable("lost_ships", {
  id: uuid("id").primaryKey(),
  shipId: text("ship_id").notNull(),
  playerId: uuid("player_id"),
  crewId: uuid("crew_id"),
  state: jsonb("state").notNull(),
  systemName: text("system_name").notNull(),
  costMinorUnits: bigint("cost_minor_units", { mode: "bigint" }).notNull(),
  lostAt: timestamp("lost_at", { withTimezone: true, mode: "date" }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const gameSettings = pgTable("game_settings", {
  key: text("key").primaryKey(),
  value: doublePrecision("value").notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const failedWork = pgTable(
  "failed_work",
  {
    job: text("job").notNull(),
    itemId: text("item_id").notNull(),
    attempts: integer("attempts").notNull().default(1),
    details: jsonb("details").notNull(),
    firstFailedAt: timestamp("first_failed_at", { withTimezone: true }).notNull().defaultNow(),
    lastFailedAt: timestamp("last_failed_at", { withTimezone: true }).notNull().defaultNow(),
    retryAt: timestamp("retry_at", { withTimezone: true }),
  },
  (table) => [primaryKey({ columns: [table.job, table.itemId] })],
);

export const shipConfigurations = pgTable(
  "ship_configurations",
  {
    shipId: text("ship_id").notNull(),
    version: integer("version").notNull(),
    modules: jsonb("modules").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.shipId, table.version] })],
);

export const lostCargo = pgTable(
  "lost_cargo",
  {
    id: uuid("id").primaryKey(),
    ownerType: text("owner_type").notNull(),
    ownerId: text("owner_id").notNull(),
    systemId: text("system_id").notNull(),
    location: jsonb("location").notNull(),
    goods: jsonb("goods").notNull(),
    lostAt: timestamp("lost_at", { withTimezone: true, mode: "date" }).notNull(),
    protectedUntil: timestamp("protected_until", { withTimezone: true, mode: "date" }).notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
    salvagerId: text("salvager_id"),
    custodyUntil: timestamp("custody_until", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    index("lost_cargo_system_idx").on(table.systemId),
    index("lost_cargo_owner_idx").on(table.ownerType, table.ownerId),
    index("lost_cargo_expiry_idx").on(table.expiresAt),
  ],
);

export const lostShipPayments = pgTable(
  "lost_ship_payments",
  {
    lostShipId: uuid("lost_ship_id")
      .notNull()
      .references(() => lostShips.id, { onDelete: "cascade" }),
    playerId: uuid("player_id").notNull(),
    amountMinorUnits: bigint("amount_minor_units", { mode: "bigint" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.lostShipId, table.playerId] })],
);

export const economyClock = pgTable("economy_clock", {
  id: integer("id").primaryKey(),
  lastTick: bigint("last_tick", { mode: "number" }).notNull(),
});

export const marketRegions = pgTable(
  "market_regions",
  {
    sectorX: integer("sector_x").notNull(),
    sectorY: integer("sector_y").notNull(),
    sectorZ: integer("sector_z").notNull(),
    stocks: jsonb("stocks").notNull(),
    crises: jsonb("crises").notNull(),
    shipments: jsonb("shipments").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.sectorX, table.sectorY, table.sectorZ] })],
);

export const politicsClock = pgTable("politics_clock", {
  id: integer("id").primaryKey(),
  lastTick: bigint("last_tick", { mode: "number" }).notNull(),
  relations: jsonb("relations").notNull(),
});

export const sectorPolitics = pgTable(
  "sector_politics",
  {
    sectorX: integer("sector_x").notNull(),
    sectorY: integer("sector_y").notNull(),
    sectorZ: integer("sector_z").notNull(),
    owners: jsonb("owners").notNull(),
    fleets: jsonb("fleets").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.sectorX, table.sectorY, table.sectorZ] })],
);

export const politicsImpulses = pgTable("politics_impulses", {
  id: bigint("id", { mode: "number" }).primaryKey().generatedAlwaysAsIdentity(),
  sectorX: integer("sector_x").notNull(),
  sectorY: integer("sector_y").notNull(),
  sectorZ: integer("sector_z").notNull(),
  factionId: text("faction_id").notNull(),
  points: integer("points").notNull(),
});

export const worldIncidents = pgTable("world_incidents", {
  id: text("id").primaryKey(),
  kind: text("kind").notNull(),
  sectorX: integer("sector_x").notNull(),
  sectorY: integer("sector_y").notNull(),
  sectorZ: integer("sector_z").notNull(),
  location: jsonb("location").notNull(),
  status: text("status").notNull().default("active"),
  progress: doublePrecision("progress").notNull().default(0),
  goal: integer("goal").notNull(),
  details: jsonb("details").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }),
  finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }),
});

export const incidentContributions = pgTable(
  "incident_contributions",
  {
    incidentId: text("incident_id")
      .notNull()
      .references(() => worldIncidents.id, { onDelete: "cascade" }),
    playerId: text("player_id").notNull(),
    side: text("side").notNull().default(""),
    amount: integer("amount").notNull(),
    lastKey: text("last_key").notNull(),
    lastAt: timestamp("last_at", { withTimezone: true, mode: "date" }).notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [primaryKey({ columns: [table.incidentId, table.playerId, table.side] })],
);

export const stationStorages = pgTable("station_storages", {
  containerId: uuid("container_id")
    .primaryKey()
    .references(() => inventoryContainers.id, { onDelete: "restrict" }),
  stationId: uuid("station_id")
    .notNull()
    .references(() => stations.id, { onDelete: "restrict" }),
  playerId: text("player_id").notNull(),
  expansions: integer("expansions").notNull().default(0),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
});

export const directTrades = pgTable("direct_trades", {
  id: uuid("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  proposerId: text("proposer_id").notNull(),
  partnerId: text("partner_id").notNull(),
  containerId: uuid("container_id")
    .notNull()
    .references(() => inventoryContainers.id, { onDelete: "cascade" }),
  systemId: text("system_id").notNull(),
  systemName: text("system_name").notNull(),
  giveItemId: text("give_item_id"),
  giveQuantity: integer("give_quantity"),
  giveMinorUnits: bigint("give_minor_units", { mode: "bigint" }).notNull(),
  wantItemId: text("want_item_id"),
  wantQuantity: integer("want_quantity"),
  wantMinorUnits: bigint("want_minor_units", { mode: "bigint" }).notNull(),
  status: text("status").notNull().default("open"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
  closedAt: timestamp("closed_at", { withTimezone: true, mode: "date" }),
});

export const tripEvents = pgTable("trip_events", {
  id: uuid("id").primaryKey(),
  tripId: uuid("trip_id")
    .notNull()
    .references(() => shipTrips.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  status: text("status").notNull().default("planned"),
  detail: jsonb("detail").notNull(),
  happensAt: timestamp("happens_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const resourceDeposits = pgTable(
  "resource_deposits",
  {
    planetId: text("planet_id").notNull(),
    resourceId: text("resource_id").notNull(),
    available: doublePrecision("available").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.planetId, table.resourceId] })],
);

export const miningOperations = pgTable(
  "mining_operations",
  {
    id: uuid("id").primaryKey(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    playerId: text("player_id").notNull(),
    shipId: text("ship_id").notNull(),
    planetId: text("planet_id").notNull(),
    resourceId: text("resource_id").notNull(),
    unitsPerHour: doublePrecision("units_per_hour").notNull(),
    bare: boolean("bare").notNull().default(false),
    capacity: doublePrecision("capacity").notNull(),
    regenerationPerHour: doublePrecision("regeneration_per_hour").notNull(),
    minedUnits: bigint("mined_units", { mode: "bigint" }).notNull().default(0n),
    status: text("status").notNull().default("running"),
    finishReason: text("finish_reason"),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true, mode: "date" }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    foreignKey({
      columns: [table.planetId, table.resourceId],
      foreignColumns: [resourceDeposits.planetId, resourceDeposits.resourceId],
    }).onDelete("restrict"),
  ],
);

export const craftingJobs = pgTable("crafting_jobs", {
  id: uuid("id").primaryKey(),
  idempotencyKey: text("idempotency_key").notNull().unique(),
  playerId: text("player_id").notNull(),
  shipId: text("ship_id").notNull(),
  recipeId: text("recipe_id").notNull(),
  place: text("place").notNull(),
  itemId: text("item_id").notNull(),
  quantity: integer("quantity").notNull(),
  delivered: integer("delivered").notNull().default(0),
  status: text("status").notNull().default("running"),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }).notNull(),
  results: jsonb("results"),
  materials: jsonb("materials"),
  units: integer("units"),
});

export const playerBlueprints = pgTable(
  "player_blueprints",
  {
    playerId: uuid("player_id").notNull(),
    recipeId: text("recipe_id").notNull(),
    learnedAt: timestamp("learned_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.recipeId] })],
);

export const playerResearch = pgTable(
  "player_research",
  {
    playerId: uuid("player_id").notNull(),
    technology: text("technology").notNull(),
    level: integer("level").notNull(),
    idempotencyKey: text("idempotency_key").notNull().unique(),
    startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
    finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }).notNull(),
    completed: boolean("completed").notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.technology, table.level] })],
);

export const playerResearchFocus = pgTable("player_research_focus", {
  playerId: uuid("player_id").primaryKey(),
  branch: text("branch").notNull(),
});

export const missions = pgTable(
  "missions",
  {
    id: uuid("id").primaryKey(),
    playerId: text("player_id").notNull(),
    offerKey: text("offer_key").notNull(),
    missionType: text("mission_type").notNull(),
    origin: jsonb("origin").notNull(),
    target: jsonb("target").notNull(),
    itemId: text("item_id"),
    quantity: integer("quantity").notNull(),
    rewardMinorUnits: bigint("reward_minor_units", { mode: "bigint" }).notNull(),
    status: text("status").notNull().default("active"),
    acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "date" }).notNull(),
    finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [
    uniqueIndex("missions_player_id_offer_key_key").on(table.playerId, table.offerKey),
    index("missions_player_status_idx").on(table.playerId, table.status, table.acceptedAt.desc()),
  ],
);

export const playerReputations = pgTable(
  "player_reputations",
  {
    playerId: text("player_id").notNull(),
    factionId: text("faction_id").notNull(),
    points: integer("points").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.factionId] })],
);

export const shipEncounters = pgTable("ship_encounters", {
  id: uuid("id").primaryKey(),
  tripId: uuid("trip_id")
    .notNull()
    .unique()
    .references(() => shipTrips.id, { onDelete: "cascade" }),
  playerId: text("player_id").notNull(),
  shipId: text("ship_id").notNull(),
  danger: text("danger").notNull(),
  status: text("status").notNull().default("pending"),
  round: integer("round").notNull().default(0),
  state: jsonb("state").notNull(),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  finishedAt: timestamp("finished_at", { withTimezone: true, mode: "date" }),
});

export const systemSurveys = pgTable(
  "system_surveys",
  {
    playerId: text("player_id").notNull(),
    systemId: text("system_id").notNull(),
    location: jsonb("location").notNull(),
    level: integer("level").notNull(),
    soldLevel: integer("sold_level").notNull().default(0),
    scannedAt: timestamp("scanned_at", { withTimezone: true, mode: "date" }).notNull(),
    ownLevel: integer("own_level").notNull().default(1),
    sourceId: text("source_id"),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.systemId] })],
);

export const publishedSurveys = pgTable("published_surveys", {
  systemId: text("system_id").primaryKey(),
  level: integer("level").notNull(),
  playerId: text("player_id"),
  scannedAt: timestamp("scanned_at", { withTimezone: true, mode: "date" }).notNull(),
  publishedAt: timestamp("published_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const uniqueDiscoveries = pgTable("unique_discoveries", {
  itemId: text("item_id").primaryKey(),
  locationId: text("location_id").notNull().unique(),
  systemId: text("system_id").notNull(),
  playerId: text("player_id"),
  foundAt: timestamp("found_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const locationVisits = pgTable(
  "location_visits",
  {
    playerId: text("player_id").notNull(),
    locationId: text("location_id").notNull(),
    systemId: text("system_id").notNull(),
    locationType: text("location_type").notNull(),
    reward: jsonb("reward").notNull(),
    visitedAt: timestamp("visited_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.playerId, table.locationId] }),
    foreignKey({
      columns: [table.playerId, table.systemId],
      foreignColumns: [systemSurveys.playerId, systemSurveys.systemId],
    }),
  ],
);

export const playerProfiles = pgTable("player_profiles", {
  accountId: uuid("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  avatar: text("avatar").notNull(),
  hideOnline: boolean("hide_online").notNull().default(false),
  title: text("title"),
  unlisted: boolean("unlisted").notNull().default(false),
});

export const playerAchievements = pgTable(
  "player_achievements",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    achievement: text("achievement").notNull(),
    tier: integer("tier").notNull(),
    reachedAt: timestamp("reached_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.achievement, table.tier] })],
);

export const alertSettings = pgTable("alert_settings", {
  accountId: uuid("account_id")
    .primaryKey()
    .references(() => accounts.id, { onDelete: "cascade" }),
  language: text("language").notNull(),
  pushKinds: text("push_kinds").array().notNull().default([]),
  mailKinds: text("mail_kinds").array().notNull().default([]),
  pushEventId: bigint("push_event_id", { mode: "number" }).notNull().default(0),
  mailEventId: bigint("mail_event_id", { mode: "number" }).notNull().default(0),
  mailedAt: timestamp("mailed_at", { withTimezone: true }),
  codeHash: text("code_hash"),
  codeSentAt: timestamp("code_sent_at", { withTimezone: true }),
  codeAttempts: integer("code_attempts").notNull().default(0),
});

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    endpoint: text("endpoint").primaryKey(),
    accountId: uuid("account_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => accountSessions.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  },
  (table) => [index("push_subscriptions_account_idx").on(table.accountId)],
);

export const pushKeys = pgTable("push_keys", {
  id: integer("id").primaryKey(),
  privateKey: text("private_key").notNull(),
});

export const friendships = pgTable(
  "friendships",
  {
    requesterId: uuid("requester_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    addresseeId: uuid("addressee_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    requestedAt: timestamp("requested_at", { withTimezone: true, mode: "date" }).notNull(),
    acceptedAt: timestamp("accepted_at", { withTimezone: true, mode: "date" }),
  },
  (table) => [primaryKey({ columns: [table.requesterId, table.addresseeId] })],
);

export const playerBlocks = pgTable(
  "player_blocks",
  {
    blockerId: uuid("blocker_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    blockedId: uuid("blocked_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    blockedAt: timestamp("blocked_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.blockerId, table.blockedId] })],
);

export const planetClaims = pgTable("planet_claims", {
  planetId: text("planet_id").primaryKey(),
  ownerType: text("owner_type").notNull(),
  ownerId: text("owner_id").notNull(),
  systemId: text("system_id").notNull(),
  location: jsonb("location").notNull(),
  planetType: text("planet_type").notNull(),
  orbitalIndex: integer("orbital_index").notNull(),
  moonIndex: integer("moon_index"),
  status: text("status").notNull(),
  attemptId: uuid("attempt_id").notNull().unique(),
  pilotId: text("pilot_id").notNull(),
  shipId: text("ship_id").notNull(),
  feeMinorUnits: bigint("fee_minor_units", { mode: "bigint" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  completesAt: timestamp("completes_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const bases = pgTable("bases", {
  id: uuid("id").primaryKey(),
  planetId: text("planet_id")
    .notNull()
    .references(() => planetClaims.planetId, { onDelete: "restrict" }),
  site: text("site").notNull(),
  siteKind: text("site_kind").notNull(),
  name: text("name").notNull(),
  operating: boolean("operating").notNull().default(true),
  settledAt: timestamp("settled_at", { withTimezone: true, mode: "date" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  raidCheckAt: timestamp("raid_check_at", { withTimezone: true, mode: "date" }).notNull(),
  guards: integer("guards").notNull().default(0),
  guardsUntil: timestamp("guards_until", { withTimezone: true, mode: "date" }),
  protectedUntil: timestamp("protected_until", { withTimezone: true, mode: "date" }),
  protectorId: text("protector_id"),
});

export const baseRaids = pgTable("base_raids", {
  id: uuid("id").primaryKey(),
  baseId: uuid("base_id")
    .notNull()
    .references(() => bases.id, { onDelete: "cascade" }),
  strength: integer("strength").notNull(),
  status: text("status").notNull().default("announced"),
  announcedAt: timestamp("announced_at", { withTimezone: true, mode: "date" }).notNull(),
  strikesAt: timestamp("strikes_at", { withTimezone: true, mode: "date" }).notNull(),
  outcome: jsonb("outcome").$type<Record<string, unknown>>(),
  alarmAt: timestamp("alarm_at", { withTimezone: true, mode: "date" }),
});

export const baseModules = pgTable("base_modules", {
  id: uuid("id").primaryKey(),
  baseId: uuid("base_id")
    .notNull()
    .references(() => bases.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }).notNull(),
  completed: boolean("completed").notNull().default(false),
});

export const baseJobs = pgTable("base_jobs", {
  id: uuid("id").primaryKey(),
  baseId: uuid("base_id")
    .notNull()
    .references(() => bases.id, { onDelete: "cascade" }),
  recipeId: text("recipe_id").notNull(),
  itemId: text("item_id").notNull(),
  runs: integer("runs").notNull(),
  quantity: integer("quantity").notNull(),
  delivered: integer("delivered").notNull().default(0),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const crews = pgTable("crews", {
  id: uuid("id").primaryKey(),
  name: text("name").notNull(),
  emblem: text("emblem").notNull(),
  description: text("description").notNull().default(""),
  leaderId: uuid("leader_id")
    .notNull()
    .references(() => accounts.id),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  payrollAt: timestamp("payroll_at", { withTimezone: true, mode: "date" }).notNull().defaultNow(),
  staffResting: boolean("staff_resting").notNull().default(false),
  financeWarned: boolean("finance_warned").notNull().default(false),
  internalRules: text("internal_rules").notNull().default(""),
  acceptsApplications: boolean("accepts_applications").notNull().default(true),
});

export const crewPositions = pgTable("crew_positions", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull(),
  rights: text("rights").array().notNull().default([]),
  dailyLimitMinorUnits: bigint("daily_limit_minor_units", { mode: "bigint" }).notNull(),
  researchLimitMinorUnits: bigint("research_limit_minor_units", { mode: "bigint" })
    .notNull()
    .default(0n),
  share: integer("share").notNull().default(1),
});

export const crewMembers = pgTable(
  "crew_members",
  {
    playerId: uuid("player_id")
      .primaryKey()
      .references(() => accounts.id, { onDelete: "cascade" }),
    crewId: uuid("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    rankId: uuid("rank_id").notNull(),
    statusText: text("status_text").notNull().default(""),
    joinedAt: timestamp("joined_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [
    foreignKey({
      columns: [table.crewId, table.rankId],
      foreignColumns: [crewPositions.crewId, crewPositions.id],
    }),
  ],
);

export const crewMemberRoles = pgTable(
  "crew_member_roles",
  {
    playerId: uuid("player_id")
      .notNull()
      .references(() => crewMembers.playerId, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => crewPositions.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.playerId, table.roleId] })],
);

export const crewRequests = pgTable(
  "crew_requests",
  {
    crewId: uuid("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    kind: text("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.crewId, table.playerId] })],
);

export const crewExclusions = pgTable("crew_exclusions", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  playerId: uuid("player_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  reason: text("reason").notNull(),
  excludedAt: timestamp("excluded_at", { withTimezone: true, mode: "date" }).notNull(),
  appeal: text("appeal"),
  decision: text("decision"),
});

export const crewTransactions = pgTable("crew_transactions", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  playerId: uuid("player_id").references(() => accounts.id, { onDelete: "set null" }),
  amountMinorUnits: bigint("amount_minor_units", { mode: "bigint" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  kind: text("kind").notNull().default("cash"),
});

export const crewLog = pgTable("crew_log", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  eventType: text("event_type").notNull(),
  actorName: text("actor_name").notNull(),
  subject: text("subject").notNull().default(""),
  occurredAt: timestamp("occurred_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const crewSettlements = pgTable("crew_settlements", {
  id: uuid("id").primaryKey(),
  crewName: text("crew_name").notNull(),
  dissolvedAt: timestamp("dissolved_at", { withTimezone: true, mode: "date" }).notNull(),
  payouts: jsonb("payouts").notNull(),
  goodsMinorUnits: bigint("goods_minor_units", { mode: "bigint" }).notNull().default(0n),
  basesMinorUnits: bigint("bases_minor_units", { mode: "bigint" }).notNull().default(0n),
  shipsMinorUnits: bigint("ships_minor_units", { mode: "bigint" }).notNull().default(0n),
  projectsMinorUnits: bigint("projects_minor_units", { mode: "bigint" }).notNull().default(0n),
});

export const crewTasks = pgTable("crew_tasks", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  creatorId: uuid("creator_id").notNull(),
  assigneeId: uuid("assignee_id").notNull(),
  title: text("title").notNull(),
  note: text("note").notNull().default(""),
  dueAt: timestamp("due_at", { withTimezone: true, mode: "date" }),
  reminded: boolean("reminded").notNull().default(false),
  status: text("status").notNull(),
  changedAt: timestamp("changed_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const crewResearch = pgTable("crew_research", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  technology: text("technology").notNull(),
  level: integer("level").notNull(),
  baseId: uuid("base_id").references(() => bases.id, { onDelete: "set null" }),
  costMinorUnits: bigint("cost_minor_units", { mode: "bigint" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }).notNull(),
  finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }).notNull(),
  completed: boolean("completed").notNull().default(false),
});

export const crewProjects = pgTable("crew_projects", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  level: integer("level").notNull(),
  managerId: uuid("manager_id"),
  costMinorUnits: bigint("cost_minor_units", { mode: "bigint" }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }),
  finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }),
  completed: boolean("completed").notNull().default(false),
});

export const crewProjectTasks = pgTable(
  "crew_project_tasks",
  {
    projectId: uuid("project_id")
      .notNull()
      .references(() => crewProjects.id, { onDelete: "cascade" }),
    crewId: uuid("crew_id").notNull(),
    itemId: text("item_id").notNull(),
    required: integer("required").notNull(),
    delivered: integer("delivered").notNull().default(0),
    assigneeId: uuid("assignee_id"),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.itemId] })],
);

export const crewStaff = pgTable("crew_staff", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  name: text("name").notNull(),
  hiredAt: timestamp("hired_at", { withTimezone: true, mode: "date" }).notNull(),
  baseId: uuid("base_id").references(() => bases.id, { onDelete: "set null" }),
  shipId: text("ship_id").references(() => crewShips.shipId, { onDelete: "set null" }),
  projectId: uuid("project_id").references(() => crewProjects.id, { onDelete: "set null" }),
});

export const crewEvents = pgTable("crew_events", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  note: text("note").notNull().default(""),
  startsAt: timestamp("starts_at", { withTimezone: true, mode: "date" }).notNull(),
  reminded: boolean("reminded").notNull().default(false),
});

export const crewEventAnswers = pgTable(
  "crew_event_answers",
  {
    eventId: uuid("event_id").notNull(),
    crewId: uuid("crew_id").notNull(),
    playerId: uuid("player_id").notNull(),
    attending: boolean("attending").notNull(),
  },
  (table) => [primaryKey({ columns: [table.eventId, table.playerId] })],
);

export const crewPolls = pgTable("crew_polls", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  creatorName: text("creator_name").notNull(),
  question: text("question").notNull(),
  options: text("options").array().notNull(),
  positionIds: uuid("position_ids").array().notNull(),
  majority: text("majority").notNull(),
  secret: boolean("secret").notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
  tally: integer("tally").array(),
  eligible: integer("eligible"),
  winner: integer("winner"),
});

export const crewVotes = pgTable(
  "crew_votes",
  {
    pollId: uuid("poll_id").notNull(),
    crewId: uuid("crew_id").notNull(),
    playerId: uuid("player_id").notNull(),
    choice: integer("choice").notNull(),
  },
  (table) => [primaryKey({ columns: [table.pollId, table.playerId] })],
);

export const crewDeputies = pgTable("crew_deputies", {
  playerId: uuid("player_id").primaryKey(),
  crewId: uuid("crew_id").notNull(),
  rights: text("rights").array().notNull(),
  endsAt: timestamp("ends_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const crewFleets = pgTable("crew_fleets", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  positionIds: uuid("position_ids").array().notNull(),
  defends: boolean("defends").notNull().default(false),
});

export const crewDefenseRules = pgTable("crew_defense_rules", {
  crewId: uuid("crew_id")
    .primaryKey()
    .references(() => crews.id, { onDelete: "cascade" }),
  respond: text("respond").notNull(),
  maxCostMinorUnits: bigint("max_cost_minor_units", { mode: "bigint" }).notNull(),
  guards: integer("guards").notNull(),
});

export const crewOperations = pgTable("crew_operations", {
  id: uuid("id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "cascade" }),
  fleetId: uuid("fleet_id").references(() => crewFleets.id, { onDelete: "set null" }),
  fleetName: text("fleet_name").notNull(),
  raidId: uuid("raid_id").references(() => baseRaids.id, { onDelete: "set null" }),
  kind: text("kind").notNull(),
  destination: jsonb("destination").$type<Record<string, unknown>>().notNull(),
  danger: text("danger").notNull(),
  status: text("status").notNull().default("planned"),
  createdAt: timestamp("created_at", { withTimezone: true, mode: "date" }).notNull(),
  startedAt: timestamp("started_at", { withTimezone: true, mode: "date" }),
  finishesAt: timestamp("finishes_at", { withTimezone: true, mode: "date" }),
  distance: doublePrecision("distance"),
  costMinorUnits: bigint("cost_minor_units", { mode: "bigint" }),
  outcome: jsonb("outcome").$type<Record<string, unknown>>(),
});

export const crewOperationMembers = pgTable(
  "crew_operation_members",
  {
    operationId: uuid("operation_id")
      .notNull()
      .references(() => crewOperations.id, { onDelete: "cascade" }),
    crewId: uuid("crew_id")
      .notNull()
      .references(() => crews.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => accounts.id, { onDelete: "cascade" }),
    attending: boolean("attending").notNull(),
  },
  (table) => [primaryKey({ columns: [table.operationId, table.playerId] })],
);

export const crewShips = pgTable("crew_ships", {
  shipId: text("ship_id").primaryKey(),
  crewId: uuid("crew_id")
    .notNull()
    .references(() => crews.id, { onDelete: "restrict" }),
  pilotId: uuid("pilot_id"),
  autopilot: boolean("autopilot").notNull().default(false),
  fleetId: uuid("fleet_id").references(() => crewFleets.id, { onDelete: "set null" }),
  operationId: uuid("operation_id").references(() => crewOperations.id, { onDelete: "set null" }),
  state: jsonb("state").$type<Record<string, unknown>>(),
});

export const chatMessages = pgTable("chat_messages", {
  id: uuid("id").primaryKey(),
  position: bigserial("position", { mode: "number" }).notNull().unique(),
  senderId: uuid("sender_id")
    .notNull()
    .references(() => accounts.id, { onDelete: "cascade" }),
  recipientId: uuid("recipient_id").references(() => accounts.id, { onDelete: "cascade" }),
  crewId: uuid("crew_id").references(() => crews.id, { onDelete: "cascade" }),
  pinned: boolean("pinned").notNull().default(false),
  body: text("body").notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true, mode: "date" }).notNull(),
  readAt: timestamp("read_at", { withTimezone: true, mode: "date" }),
  deliveredAt: timestamp("delivered_at", { withTimezone: true, mode: "date" }),
  expiresAt: timestamp("expires_at", { withTimezone: true, mode: "date" }).notNull(),
});

export const schema = {
  playerStates,
  worldSectors,
  worldSystems,
  systemDiscoveries,
  worldEvents,
  entityOwnership,
  idempotencyRecords,
  auditEvents,
  accounts,
  accountRoles,
  accountInvites,
  accountDeletions,
  abuseReports,
  playerFeedback,
  accountSessions,
  passwordResetTokens,
  accountRecoveryCodes,
  itemDefinitions,
  resourceDefinitions,
  inventoryContainers,
  inventoryAccess,
  inventoryStacks,
  inventoryOperations,
  inventoryEvents,
  stations,
  stationServices,
  currencies,
  currencyAccounts,
  moneyOperations,
  moneyLedgerEntries,
  currencyExchangeRates,
  marketShops,
  marketOperations,
  marketOffers,
  marketOfferEscrow,
  marketTransactions,
  shipPositions,
  shipTrips,
  tripEvents,
  stationStorages,
  economyClock,
  marketRegions,
  politicsClock,
  sectorPolitics,
  politicsImpulses,
  worldIncidents,
  incidentContributions,
  directTrades,
  resourceDeposits,
  miningOperations,
  craftingJobs,
  playerBlueprints,
  playerResearch,
  playerResearchFocus,
  missions,
  playerReputations,
  shipEncounters,
  systemSurveys,
  publishedSurveys,
  uniqueDiscoveries,
  locationVisits,
  playerProfiles,
  friendships,
  playerBlocks,
  playerAchievements,
  alertSettings,
  pushSubscriptions,
  pushKeys,
  chatMessages,
  planetClaims,
  bases,
  baseModules,
  baseJobs,
  baseRaids,
  crews,
  crewPositions,
  crewMembers,
  crewMemberRoles,
  crewRequests,
  crewExclusions,
  crewTransactions,
  crewLog,
  crewSettlements,
  crewTasks,
  crewResearch,
  crewProjects,
  crewProjectTasks,
  crewStaff,
  crewEvents,
  crewEventAnswers,
  crewPolls,
  crewVotes,
  crewDeputies,
  crewShips,
  crewFleets,
  crewDefenseRules,
  crewOperations,
  crewOperationMembers,
  shipCosts,
  lostShips,
  shipConfigurations,
  failedWork,
  gameSettings,
  lostCargo,
  lostShipPayments,
  shipOrders,
};

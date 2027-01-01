import { createHash, randomUUID } from "node:crypto";
import { defaultPaint, isPaint, paintFactions, type Paint } from "../../shared/paint.js";
import { AppError } from "../errors.js";

export type ShipClass = "scout" | "courier" | "frigate" | "miner" | "freighter" | "explorer";
/** What fits into a slot. */
export type ModuleSlot = "drive" | "reactor" | "utility" | "cargo" | "weapon" | "computer";
export type ShipSlot = ModuleSlot | "utility2" | "weapon2";
export type ShipDamageZone = "bow" | "port" | "starboard" | "aft";

export interface PersonalShip {
  readonly id: string;
  readonly name: string;
  readonly class: ShipClass;
  readonly hull: number;
  readonly maxHull: number;
  readonly shield: number;
  readonly maxShield: number;
  readonly fuel: number;
  readonly maxFuel: number;
  readonly cargoUsed: number;
  readonly cargoCapacity: number;
  readonly status: "operational" | "damaged" | "critical";
}

export interface ManagedShip extends PersonalShip {
  readonly energy: number;
  readonly maxEnergy: number;
  readonly damageZones: readonly ShipDamageZone[];
  readonly activity: {
    readonly label: string;
    readonly status: "idle" | "in_progress";
    readonly progress: number;
  } | null;
  /** Second slots only exist on classes that have them. */
  readonly modules: Readonly<
    Record<ModuleSlot, string | null> &
      Partial<Record<Exclude<ShipSlot, ModuleSlot>, string | null>>
  >;
  readonly paint?: Paint;
  /** Set while a member controls a ship of this crew. Such a ship cannot be sold or stripped. */
  readonly crewId?: string;
  /** Percent of wear. Maintenance at a station removes it. */
  readonly wear?: number;
}

/** Standing orders for common journeys of a fleet. */
export interface FleetRules {
  readonly speedFactor: number;
  /** Refuel at stops on the way. */
  readonly refuel: boolean;
  /** Ships give fuel to others that would not reach the destination. */
  readonly shareFuel: boolean;
  /** Ships use repair kits and fuel cells of the fleet by themselves. */
  readonly useSupplies?: boolean;
  /** At inhabited systems every ship buys supplies until it carries this many of each kind. */
  readonly restock?: number;
}

/** Provisional values (roadmap section 23). They apply to ships that are built from now on. */
export const shipConfig = {
  classes: {
    // Speed, economy and mining are percent more or less than usual.
    scout: {
      ...{ hull: 100, shield: 100, fuel: 100, energy: 100, cargoCapacity: 20 },
      ...{ speed: 15, economy: 15, mining: 0 },
    },
    courier: {
      ...{ hull: 120, shield: 100, fuel: 120, energy: 100, cargoCapacity: 32 },
      ...{ speed: 0, economy: 0, mining: 0 },
    },
    frigate: {
      ...{ hull: 160, shield: 160, fuel: 130, energy: 120, cargoCapacity: 28 },
      ...{ speed: -5, economy: -15, mining: 0 },
    },
    miner: {
      ...{ hull: 140, shield: 90, fuel: 110, energy: 130, cargoCapacity: 48 },
      ...{ speed: -10, economy: 0, mining: 40 },
    },
    freighter: {
      ...{ hull: 180, shield: 110, fuel: 160, energy: 90, cargoCapacity: 100 },
      ...{ speed: -20, economy: -10, mining: 0 },
    },
    explorer: {
      ...{ hull: 110, shield: 120, fuel: 180, energy: 110, cargoCapacity: 24 },
      ...{ speed: 10, economy: 20, mining: 0 },
    },
  } satisfies Record<ShipClass, object>,
} as const;

export const shipClasses = Object.keys(shipConfig.classes) as ShipClass[];
const largerClasses = shipClasses.filter((entry) => entry !== "scout");

const basicSlots: readonly ShipSlot[] = [
  "drive",
  "reactor",
  "utility",
  "cargo",
  "weapon",
  "computer",
];
const moreSlots: Readonly<Record<ShipClass, readonly ShipSlot[]>> = {
  scout: [],
  courier: [],
  frigate: ["utility2", "weapon2"],
  miner: ["utility2"],
  freighter: ["utility2"],
  explorer: ["utility2"],
};

export const slotsOf = (shipClass: ShipClass): readonly ShipSlot[] => [
  ...basicSlots,
  ...moreSlots[shipClass],
];

/** Which modules a slot takes. */
export const slotKind = (slot: ShipSlot): ModuleSlot => slot.replace("2", "") as ModuleSlot;

export const isShipSlot = (value: string): value is ShipSlot =>
  [...basicSlots, "utility2", "weapon2"].includes(value);

export const defaultFleetRules: FleetRules = { speedFactor: 1, refuel: false, shareFuel: true };

export interface Fleet {
  readonly rules?: FleetRules;
  readonly id: string;
  readonly name: string;
  readonly shipIds: readonly string[];
  readonly leaderShipId: string | null;
  readonly createdAt: string;
}

export interface ShipModule {
  readonly id: string;
  readonly name: string;
  readonly slot: ModuleSlot;
  readonly description: string;
  readonly compatibleClasses: readonly ShipClass[];
  readonly stats: Readonly<Record<string, number>>;
  readonly cost: number;
  /** Shipyards sell only standard modules. The others come from workshops or from a faction. */
  readonly quality: ModuleQuality;
  /** Only stations of this faction sell the module, and only to allies. */
  readonly factionId?: string;
}

export type ModuleQuality = "standard" | "fine" | "superior" | "special" | "faction";

const standardModules: ReadonlyArray<Omit<ShipModule, "quality">> = [
  {
    id: "ion-drive",
    name: "Ion drive",
    slot: "drive",
    description: "Efficient standard propulsion.",
    compatibleClasses: shipClasses,
    stats: { speed: 10, fuelEfficiency: 8 },
    cost: 120,
  },
  {
    id: "fusion-drive",
    name: "Fusion drive",
    slot: "drive",
    description: "High-output propulsion with greater fuel demand.",
    compatibleClasses: largerClasses,
    stats: { speed: 24, fuelEfficiency: -5 },
    cost: 420,
  },
  {
    id: "compact-reactor",
    name: "Compact reactor",
    slot: "reactor",
    description: "More energy for shield boosts, volleys and faster mining.",
    compatibleClasses: shipClasses,
    stats: { energy: 20 },
    cost: 160,
  },
  {
    id: "shield-booster",
    name: "Shield booster",
    slot: "utility",
    description: "Additional shield capacity.",
    compatibleClasses: shipClasses,
    stats: { shield: 25 },
    cost: 210,
  },
  {
    id: "mining-laser",
    name: "Mining laser",
    slot: "utility",
    description: "Extracts ore, ice and crystals. Basic equipment.",
    compatibleClasses: shipClasses,
    stats: {},
    cost: 0,
  },
  {
    id: "gas-collector",
    name: "Gas collector",
    slot: "utility",
    description: "Extracts gases from gas giants and oceans. Basic equipment.",
    compatibleClasses: shipClasses,
    stats: {},
    cost: 0,
  },
  {
    id: "fabricator",
    name: "Workshop",
    slot: "utility",
    description: "Crafts items aboard the ship.",
    compatibleClasses: largerClasses,
    stats: {},
    cost: 600,
  },
  {
    id: "survey-scanner",
    name: "Deep scanner",
    slot: "utility",
    description: "Reveals deposits and anomalies when scanning a system.",
    compatibleClasses: shipClasses,
    stats: {},
    cost: 350,
  },
  {
    id: "rescue-beacon",
    name: "Rescue beacon",
    slot: "utility",
    description: "Calls help early, so a defeated ship is rarely lost.",
    compatibleClasses: shipClasses,
    stats: {},
    cost: 500,
  },
  {
    id: "salvage-arm",
    name: "Salvage arm",
    slot: "utility",
    description: "Recovers drifting cargo from lost ships.",
    compatibleClasses: shipClasses,
    stats: {},
    cost: 400,
  },
  {
    id: "secure-vault",
    name: "Secure vault",
    slot: "cargo",
    description: "Saves equipment, supplies and artifacts if the ship is destroyed.",
    compatibleClasses: shipClasses,
    stats: {},
    cost: 450,
  },
  {
    id: "cargo-expander",
    name: "Cargo expander",
    slot: "cargo",
    description: "Additional cargo capacity.",
    compatibleClasses: largerClasses,
    stats: { cargo: 12 },
    cost: 180,
  },
  {
    id: "pulse-laser",
    name: "Pulse laser",
    slot: "weapon",
    description: "Light all-round weapon.",
    compatibleClasses: shipClasses,
    stats: { attack: 8 },
    cost: 300,
  },
  {
    id: "ion-cannon",
    name: "Ion cannon",
    slot: "weapon",
    description: "Disables enemy weapons and drives more often.",
    compatibleClasses: shipClasses,
    stats: { attack: 5, disable: 35 },
    cost: 450,
  },
  {
    id: "railgun",
    name: "Railgun",
    slot: "weapon",
    description: "Heavy weapon for large hulls.",
    compatibleClasses: largerClasses,
    stats: { attack: 18 },
    cost: 900,
  },
  {
    id: "navigation-computer",
    name: "Navigation computer",
    slot: "computer",
    description: "Calculates exact risks and safer routes.",
    compatibleClasses: shipClasses,
    stats: { navigation: 1 },
    cost: 400,
  },
  {
    id: "expedition-computer",
    name: "Expedition computer",
    slot: "computer",
    description: "Also predicts the risk of each section and events on the way.",
    compatibleClasses: shipClasses,
    stats: { navigation: 2 },
    cost: 1200,
  },
];

/** Provisional values (roadmap section 23): advantages and worth of better modules. */
export const moduleQualities = {
  fine: { stats: 1.25, cost: 1.5 },
  superior: { stats: 1.5, cost: 2.25 },
} as const;

/** Modules whose values gain from a better quality. */
const improvable = [
  "ion-drive",
  "fusion-drive",
  "compact-reactor",
  "shield-booster",
  "cargo-expander",
  "pulse-laser",
  "ion-cannon",
  "railgun",
];

function improve(module: Omit<ShipModule, "quality">, quality: "fine" | "superior"): ShipModule {
  const factor = moduleQualities[quality];
  return {
    ...module,
    id: `${module.id}.${quality}`,
    quality,
    cost: Math.round(module.cost * factor.cost),
    stats: Object.fromEntries(
      Object.entries(module.stats).map(([name, value]) => [
        name,
        // Drawbacks stay as they are.
        value > 0 ? Math.round(value * factor.stats) : value,
      ]),
    ),
  };
}

const improved = (["fine", "superior"] as const).flatMap((quality) =>
  standardModules
    .filter((module) => improvable.includes(module.id))
    .map((module) => improve(module, quality)),
);

export const shipModules: readonly ShipModule[] = [
  ...standardModules.map((module) => ({ ...module, quality: "standard" as const })),
  ...improved,
  {
    id: "phantom-drive",
    name: "Phantom drive",
    slot: "drive",
    description: "Propulsion of unknown origin. Fast and economical.",
    compatibleClasses: shipClasses,
    stats: { speed: 32, fuelEfficiency: 15 },
    cost: 1_500,
    quality: "special",
  },
  {
    id: "aegis-shield",
    name: "Aegis shield",
    slot: "utility",
    description: "Shield technology of unknown origin.",
    compatibleClasses: shipClasses,
    stats: { shield: 70 },
    cost: 1_200,
    quality: "special",
  },
  {
    id: "league-hold",
    name: "League hold",
    slot: "cargo",
    description: "Hold of the Trade League with clever shelves. Fits every ship.",
    compatibleClasses: shipClasses,
    stats: { cargo: 20 },
    cost: 900,
    quality: "faction",
    factionId: "trade-league",
  },
  {
    id: "union-drive",
    name: "Union drive",
    slot: "drive",
    description: "Drive of the Science Union for long expeditions.",
    compatibleClasses: shipClasses,
    stats: { speed: 26, fuelEfficiency: 20 },
    cost: 1_400,
    quality: "faction",
    factionId: "science-union",
  },
  {
    id: "guild-reactor",
    name: "Guild reactor",
    slot: "reactor",
    description: "Reactor of the Miners' Guild that also speeds up mining.",
    compatibleClasses: shipClasses,
    stats: { energy: 25, mining: 25 },
    cost: 1_100,
    quality: "faction",
    factionId: "miners-guild",
  },
  {
    id: "frontier-shield",
    name: "Frontier shield",
    slot: "utility",
    description: "Shield of the Frontier Alliance, proven against pirates.",
    compatibleClasses: shipClasses,
    stats: { shield: 50 },
    cost: 1_100,
    quality: "faction",
    factionId: "frontier-alliance",
  },
];

/** Better modules follow from the standard ones, also after an administrator has changed those. */
export function refreshShipModules(): void {
  for (const module of shipModules) {
    if (module.quality !== "fine" && module.quality !== "superior") continue;
    const standard = shipModules.find((entry) => `${entry.id}.${module.quality}` === module.id)!;
    Object.assign(module, improve(standard, module.quality));
  }
}

/** Percent that a class is better or worse than usual at something. */
export const classStat = (
  ship: Pick<ManagedShip, "class">,
  name: "speed" | "economy" | "mining",
): number => shipConfig.classes[ship.class][name];

/** The free slot for a module, otherwise the first one of its kind. */
export function slotFor(ship: ManagedShip, module: Pick<ShipModule, "slot">): ShipSlot {
  const fitting = slotsOf(ship.class).filter((slot) => slotKind(slot) === module.slot);
  return fitting.find((slot) => !ship.modules[slot]) ?? module.slot;
}

/** Research ships have a deep scanner built in. */
export const hasDeepScanner = (ship: Pick<ManagedShip, "class" | "modules">): boolean =>
  ship.class === "explorer" || Object.values(ship.modules).includes("survey-scanner");

/** Sum of a value over all installed modules. All game systems read module effects here. */
export const moduleStat = (ship: Pick<ManagedShip, "modules">, name: string): number =>
  Object.values(ship.modules).reduce(
    (sum, id) => sum + (shipModules.find((module) => module.id === id)?.stats[name] ?? 0),
    0,
  );

interface StoredPlayerState {
  readonly state: Record<string, unknown>;
  readonly version: number;
}

export interface PlayerStateStore {
  get(playerId: string): Promise<StoredPlayerState | null>;
  save(
    playerId: string,
    state: Record<string, unknown>,
    expectedVersion: number,
  ): Promise<StoredPlayerState>;
  /** Crews control ships on routes, but never get a first ship like a new player. */
  isCrew?(id: string): Promise<boolean>;
}

function isShip(value: unknown): value is PersonalShip {
  if (typeof value !== "object" || value === null) return false;
  const ship = value as Record<string, unknown>;
  return (
    typeof ship.id === "string" &&
    typeof ship.name === "string" &&
    typeof ship.class === "string" &&
    Object.hasOwn(shipConfig.classes, ship.class) &&
    typeof ship.hull === "number" &&
    Number.isFinite(ship.hull) &&
    typeof ship.maxHull === "number" &&
    Number.isFinite(ship.maxHull) &&
    ship.maxHull > 0 &&
    ship.hull >= 0 &&
    ship.hull <= ship.maxHull &&
    typeof ship.shield === "number" &&
    Number.isFinite(ship.shield) &&
    typeof ship.maxShield === "number" &&
    Number.isFinite(ship.maxShield) &&
    ship.maxShield > 0 &&
    ship.shield >= 0 &&
    ship.shield <= ship.maxShield &&
    typeof ship.fuel === "number" &&
    Number.isFinite(ship.fuel) &&
    typeof ship.maxFuel === "number" &&
    Number.isFinite(ship.maxFuel) &&
    ship.maxFuel > 0 &&
    ship.fuel >= 0 &&
    ship.fuel <= ship.maxFuel &&
    typeof ship.cargoUsed === "number" &&
    Number.isFinite(ship.cargoUsed) &&
    typeof ship.cargoCapacity === "number" &&
    Number.isFinite(ship.cargoCapacity) &&
    ship.cargoCapacity >= 0 &&
    ship.cargoUsed >= 0 &&
    ship.cargoUsed <= ship.cargoCapacity &&
    ["operational", "damaged", "critical"].includes(String(ship.status))
  );
}

function createShip(
  playerId: string,
  sequence: number | string,
  shipClass: ShipClass,
  name: string,
): ManagedShip {
  const identity = createHash("sha256")
    .update("spacetravel:ship:")
    .update(playerId)
    .update(":")
    .update(String(sequence))
    .digest("hex")
    .slice(0, 24);
  const { hull, cargoCapacity, shield, fuel, energy } = shipConfig.classes[shipClass];
  return {
    id: "ship_" + identity,
    name,
    class: shipClass,
    hull,
    maxHull: hull,
    shield,
    maxShield: shield,
    fuel,
    maxFuel: fuel,
    cargoUsed: 0,
    cargoCapacity,
    status: "operational",
    energy,
    maxEnergy: energy,
    damageZones: [],
    activity: null,
    modules: {
      drive: null,
      reactor: null,
      utility: null,
      cargo: null,
      weapon: null,
      computer: null,
    },
  };
}

/** Builds an additional ship after checking the fleet limit and the name. */
export function buildShip(
  playerId: string,
  ships: readonly ManagedShip[],
  shipClass: ShipClass,
  requestedName: string,
): ManagedShip {
  const name = validateName(requestedName, "Ship name");
  if (ships.length >= 20) throw new AppError("Fleet ship limit reached", 409, "SHIP_LIMIT");
  if (!Object.hasOwn(shipConfig.classes, shipClass))
    throw new AppError("Invalid ship class", 400, "INVALID_SHIP_CLASS");
  if (ships.some((entry) => entry.name.toLowerCase() === name.toLowerCase()))
    throw new AppError("Ship name already in use", 409, "DUPLICATE_SHIP_NAME");
  return createShip(playerId, randomUUID(), shipClass, name);
}

/** Puts a module into its slot, or empties the slot, and derives the changed ship values. */
export function fitModule(ship: ManagedShip, slot: ShipSlot, moduleId: string | null): ManagedShip {
  const module = shipModules.find((entry) => entry.id === moduleId);
  if (moduleId !== null) {
    if (!module) throw new AppError("Module not found", 404, "MODULE_NOT_FOUND");
    if (!slotsOf(ship.class).includes(slot)) {
      throw new AppError("This ship has no such slot", 409, "MODULE_INCOMPATIBLE");
    }
    if (module.slot !== slotKind(slot) || !module.compatibleClasses.includes(ship.class)) {
      throw new AppError("Module is not compatible with this ship", 409, "MODULE_INCOMPATIBLE");
    }
  }
  const modules = { ...ship.modules, [slot]: moduleId };
  if (moduleId === null && slot !== slotKind(slot)) delete modules[slot];
  // Equipment without values works or does not, so a second piece would only waste the slot.
  if (
    module &&
    Object.keys(module.stats).length === 0 &&
    Object.values(modules).filter((id) => id === moduleId).length > 1
  ) {
    throw new AppError("The ship already carries this module", 409, "MODULE_DUPLICATE");
  }
  // Counted anew, because administrators can change these values while a module is installed.
  const basic = shipConfig.classes[ship.class];
  const maxShield = basic.shield + moduleStat({ modules }, "shield");
  const maxEnergy = basic.energy + moduleStat({ modules }, "energy");
  return {
    ...ship,
    maxShield,
    shield: Math.min(ship.shield, maxShield),
    maxEnergy,
    energy: Math.min(ship.energy, maxEnergy),
    // Other slots leave the hold alone, which may be full.
    cargoCapacity:
      slot === "cargo"
        ? basic.cargoCapacity + moduleStat({ modules }, "cargo")
        : ship.cargoCapacity,
    modules,
  };
}

function isFleet(value: unknown): value is Fleet {
  if (typeof value !== "object" || value === null) return false;
  const fleet = value as Record<string, unknown>;
  return (
    typeof fleet.id === "string" &&
    typeof fleet.name === "string" &&
    Array.isArray(fleet.shipIds) &&
    fleet.shipIds.every((id) => typeof id === "string") &&
    (typeof fleet.leaderShipId === "string" || fleet.leaderShipId === null) &&
    typeof fleet.createdAt === "string"
  );
}

function isManagedShip(value: unknown): value is ManagedShip {
  if (!isShip(value) || typeof value !== "object" || value === null) return false;
  const ship = value as unknown as Record<string, unknown>;
  const validZones = ["bow", "port", "starboard", "aft"];
  const modules = ship.modules;
  const activity = ship.activity;
  return (
    typeof ship.energy === "number" &&
    Number.isFinite(ship.energy) &&
    typeof ship.maxEnergy === "number" &&
    Number.isFinite(ship.maxEnergy) &&
    ship.maxEnergy > 0 &&
    ship.energy >= 0 &&
    ship.energy <= ship.maxEnergy &&
    Array.isArray(ship.damageZones) &&
    ship.damageZones.every((zone) => validZones.includes(String(zone))) &&
    (activity === null ||
      (typeof activity === "object" &&
        activity !== null &&
        typeof (activity as Record<string, unknown>).label === "string" &&
        ["idle", "in_progress"].includes(String((activity as Record<string, unknown>).status)) &&
        typeof (activity as Record<string, unknown>).progress === "number" &&
        Number.isFinite(Number((activity as Record<string, unknown>).progress)) &&
        Number((activity as Record<string, unknown>).progress) >= 0 &&
        Number((activity as Record<string, unknown>).progress) <= 100)) &&
    modules !== null &&
    typeof modules === "object" &&
    !Array.isArray(modules) &&
    ["drive", "reactor", "utility", "cargo"].every((slot) => {
      const moduleId = (modules as Record<string, unknown>)[slot];
      return moduleId === null || typeof moduleId === "string";
    })
  );
}

function normalizeShip(ship: PersonalShip): ManagedShip {
  // Ships stored before weapons and computers existed have no such slots yet.
  if (isManagedShip(ship)) {
    const { weapon = null, computer = null } = ship.modules;
    return { ...ship, modules: { ...ship.modules, weapon, computer } };
  }
  return {
    ...ship,
    energy: 100,
    maxEnergy: 100,
    damageZones: [],
    activity: null,
    modules: {
      drive: null,
      reactor: null,
      utility: null,
      cargo: null,
      weapon: null,
      computer: null,
    },
  };
}

function validateName(value: string, subject: string, code = "INVALID_NAME"): string {
  const name = value.trim();
  if (name.length < 2 || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name))
    throw new AppError(subject + " must contain 2 to 32 printable characters", 400, code);
  return name;
}

export class PersonalShipService {
  /** Factions that regard the player as a friend. They allow their paints. */
  friendlyFactions: ((playerId: string) => Promise<readonly string[]>) | null = null;

  constructor(private readonly states: PlayerStateStore) {}

  private async read(playerId: string) {
    const current = await this.states.get(playerId);
    const raw = current?.state.ships;
    const legacy = current?.state.personalShip;
    const ships = Array.isArray(raw) ? raw.filter(isShip).map(normalizeShip) : [];
    if (ships.length === 0 && isShip(legacy)) ships.push(normalizeShip(legacy));
    if (ships.length === 0 && (await this.states.isCrew?.(playerId))) {
      throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
    }
    if (ships.length === 0) ships.push(createShip(playerId, 0, "scout", "Pioneer"));
    const validShipIds = new Set(ships.map((ship) => ship.id));
    const assignedShipIds = new Set<string>();
    const fleets = Array.isArray(current?.state.fleets)
      ? current!.state.fleets.filter(isFleet).map((fleet) => {
          const shipIds = fleet.shipIds.filter((id) => {
            if (!validShipIds.has(id) || assignedShipIds.has(id)) return false;
            assignedShipIds.add(id);
            return true;
          });
          const leaderShipId =
            shipIds
              .map((id) => ships.find((ship) => ship.id === id))
              .filter((ship): ship is ManagedShip => ship !== undefined)
              .sort(
                (left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id),
              )[0]?.id ?? null;
          return { ...fleet, shipIds, leaderShipId };
        })
      : [];
    return { current, ships, fleets };
  }

  private async mutate<T>(
    playerId: string,
    change: (ships: ManagedShip[], fleets: Fleet[]) => T,
  ): Promise<T> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { current, ships, fleets } = await this.read(playerId);
      const primary = ships[0];
      if (!primary) throw new AppError("No owned ship is available", 409, "SHIP_NOT_FOUND");
      const result = change(ships, fleets);
      try {
        await this.states.save(
          playerId,
          { ...(current?.state ?? {}), personalShip: ships[0] ?? primary, ships, fleets },
          current?.version ?? 0,
        );
        return result;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "PERSISTENCE_CONFLICT" || attempt === 4)
          throw error;
      }
    }
    throw new AppError(
      "Ship state changed concurrently; please retry",
      409,
      "PERSISTENCE_CONFLICT",
    );
  }

  async get(playerId: string): Promise<PersonalShip> {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const { current, ships, fleets } = await this.read(playerId);
      const primary = ships[0];
      if (!primary) throw new AppError("No owned ship is available", 409, "SHIP_NOT_FOUND");
      const storedShips = current?.state.ships;
      const storedFleets = current?.state.fleets;
      const alreadyNormalized =
        Array.isArray(storedShips) &&
        storedShips.length === ships.length &&
        storedShips.every((ship, index) => isManagedShip(ship) && ship.id === ships[index]?.id) &&
        Array.isArray(storedFleets) &&
        storedFleets.length === fleets.length &&
        storedFleets.every(
          (fleet, index) =>
            isFleet(fleet) && JSON.stringify(fleet) === JSON.stringify(fleets[index]),
        );
      if (alreadyNormalized) return primary;
      try {
        await this.states.save(
          playerId,
          { ...(current?.state ?? {}), personalShip: primary, ships, fleets },
          current?.version ?? 0,
        );
        return primary;
      } catch (error) {
        if (!(error instanceof AppError) || error.code !== "PERSISTENCE_CONFLICT" || attempt === 4)
          throw error;
      }
    }
    throw new AppError(
      "Ship state changed concurrently; please retry",
      409,
      "PERSISTENCE_CONFLICT",
    );
  }

  async overview(
    playerId: string,
  ): Promise<{ ships: ManagedShip[]; fleets: Fleet[]; modules: readonly ShipModule[] }> {
    await this.get(playerId);
    const { ships, fleets } = await this.read(playerId);
    return { ships, fleets, modules: shipModules };
  }

  async rename(playerId: string, requestedName: string): Promise<PersonalShip> {
    const primary = await this.get(playerId);
    return this.renameShip(playerId, primary.id, requestedName);
  }

  async renameShip(playerId: string, shipId: string, requestedName: string): Promise<ManagedShip> {
    const name = validateName(requestedName, "Ship name", "INVALID_SHIP_NAME");
    return this.mutate(playerId, (ships) => {
      const index = ships.findIndex((ship) => ship.id === shipId);
      if (index < 0) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      if (
        ships.some((ship) => ship.id !== shipId && ship.name.toLowerCase() === name.toLowerCase())
      )
        throw new AppError("Ship name already in use", 409, "DUPLICATE_SHIP_NAME");
      const ship = ships[index];
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const updated: ManagedShip = { ...ship, name };
      ships[index] = updated;
      return updated;
    });
  }

  async create(
    playerId: string,
    requestedClass: ShipClass,
    requestedName: string,
  ): Promise<ManagedShip> {
    return this.mutate(playerId, (ships) => {
      const ship = buildShip(playerId, ships, requestedClass, requestedName);
      ships.push(ship);
      return ship;
    });
  }

  async createFleet(playerId: string, requestedName: string): Promise<Fleet> {
    const name = validateName(requestedName, "Fleet name", "INVALID_FLEET_NAME");
    return this.mutate(playerId, (_ships, fleets) => {
      if (fleets.length >= 20) throw new AppError("Fleet limit reached", 409, "FLEET_LIMIT");
      if (fleets.some((fleet) => fleet.name.toLowerCase() === name.toLowerCase()))
        throw new AppError("Fleet name already in use", 409, "DUPLICATE_FLEET_NAME");
      const fleet: Fleet = {
        id:
          "fleet_" +
          createHash("sha256")
            .update(playerId + ":" + name + ":" + fleets.length)
            .digest("hex")
            .slice(0, 24),
        name,
        shipIds: [],
        leaderShipId: null,
        createdAt: new Date().toISOString(),
      };
      fleets.push(fleet);
      return fleet;
    });
  }

  async assign(playerId: string, fleetId: string, shipId: string): Promise<Fleet> {
    return this.mutate(playerId, (ships, fleets) => {
      if (!ships.some((ship) => ship.id === shipId))
        throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const fleet = fleets.find((entry) => entry.id === fleetId);
      if (!fleet) throw new AppError("Fleet not found", 404, "FLEET_NOT_FOUND");
      const others = fleets.filter((entry) => entry.id !== fleetId);
      for (const other of others) {
        const original = fleets.findIndex((entry) => entry.id === other.id);
        if (original >= 0) {
          fleets[original] = {
            ...other,
            shipIds: other.shipIds.filter((id) => id !== shipId),
            leaderShipId: other.leaderShipId === shipId ? null : other.leaderShipId,
          };
        }
      }
      const updatedIds = fleet.shipIds.includes(shipId)
        ? [...fleet.shipIds]
        : [...fleet.shipIds, shipId];
      const leaderShipId =
        updatedIds
          .map((id) => ships.find((ship) => ship.id === id))
          .filter((ship): ship is ManagedShip => ship !== undefined)
          .sort((left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id))[0]
          ?.id ?? null;
      const updated = { ...fleet, shipIds: updatedIds, leaderShipId };
      fleets[fleets.findIndex((entry) => entry.id === fleetId)] = updated;
      return updated;
    });
  }

  async unassign(playerId: string, fleetId: string, shipId: string): Promise<Fleet> {
    return this.mutate(playerId, (ships, fleets) => {
      const index = fleets.findIndex((entry) => entry.id === fleetId);
      if (index < 0) throw new AppError("Fleet not found", 404, "FLEET_NOT_FOUND");
      const fleet = fleets[index];
      if (!fleet) throw new AppError("Fleet not found", 404, "FLEET_NOT_FOUND");
      const shipIds = fleet.shipIds.filter((id) => id !== shipId);
      const leaderShipId =
        shipIds
          .map((id) => ships.find((ship) => ship.id === id))
          .filter((ship): ship is ManagedShip => ship !== undefined)
          .sort((left, right) => right.maxHull - left.maxHull || left.id.localeCompare(right.id))[0]
          ?.id ?? null;
      const updated: Fleet = { ...fleet, shipIds, leaderShipId };
      fleets[index] = updated;
      return updated;
    });
  }

  async setFleetRules(playerId: string, fleetId: string, rules: FleetRules): Promise<Fleet> {
    return this.mutate(playerId, (_ships, fleets) => {
      const index = fleets.findIndex((entry) => entry.id === fleetId);
      if (index < 0) throw new AppError("Fleet not found", 404, "FLEET_NOT_FOUND");
      const updated: Fleet = { ...fleets[index]!, rules };
      fleets[index] = updated;
      return updated;
    });
  }

  async paint(playerId: string, shipId: string, paint: Paint): Promise<void> {
    if (!isPaint(paint)) throw new AppError("Unknown paint", 400, "VALIDATION_FAILED");
    // What a ship already wears may stay, also after the friendship has ended.
    const { ships: own } = await this.overview(playerId);
    const before = own.find((ship) => ship.id === shipId)?.paint;
    const wanted = paintFactions({
      colour: paint.colour === before?.colour ? defaultPaint.colour : paint.colour,
      pattern: paint.pattern === before?.pattern ? defaultPaint.pattern : paint.pattern,
    });
    if (wanted.length > 0) {
      const friends = (await this.friendlyFactions?.(playerId)) ?? [];
      if (!wanted.every((id) => friends.includes(id))) {
        throw new AppError("Only friends of this faction may use this paint", 403, "PAINT_LOCKED");
      }
    }
    await this.mutate(playerId, (ships) => {
      const index = ships.findIndex((ship) => ship.id === shipId);
      const ship = ships[index];
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      if (ship.crewId) throw new AppError("This belongs to your crew", 409, "CREW_PROPERTY");
      ships[index] = { ...ship, paint };
    });
  }

  async installModule(playerId: string, shipId: string, moduleId: string): Promise<ManagedShip> {
    return this.mutate(playerId, (ships) => {
      const index = ships.findIndex((ship) => ship.id === shipId);
      if (index < 0) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const module = shipModules.find((entry) => entry.id === moduleId);
      if (!module) throw new AppError("Module not found", 404, "MODULE_NOT_FOUND");
      const ship = ships[index];
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const updated = fitModule(ship, module.slot, module.id);
      ships[index] = updated;
      return updated;
    });
  }

  async removeModule(playerId: string, shipId: string, slot: ShipSlot): Promise<ManagedShip> {
    return this.mutate(playerId, (ships) => {
      const index = ships.findIndex((ship) => ship.id === shipId);
      if (index < 0) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const ship = ships[index];
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const updated = fitModule(ship, slot, null);
      ships[index] = updated;
      return updated;
    });
  }
}

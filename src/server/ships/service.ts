import { createHash } from "node:crypto";
import { AppError } from "../errors.js";

export type ShipClass = "scout" | "courier" | "frigate";
export type ShipSlot = "drive" | "reactor" | "utility" | "cargo";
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
  readonly modules: Readonly<Record<ShipSlot, string | null>>;
}

export interface Fleet {
  readonly id: string;
  readonly name: string;
  readonly shipIds: readonly string[];
  readonly leaderShipId: string | null;
  readonly createdAt: string;
}

export interface ShipModule {
  readonly id: string;
  readonly name: string;
  readonly slot: ShipSlot;
  readonly description: string;
  readonly compatibleClasses: readonly ShipClass[];
  readonly stats: Readonly<Record<string, number>>;
  readonly cost: number;
}

export const shipModules: readonly ShipModule[] = [
  {
    id: "ion-drive",
    name: "Ion drive",
    slot: "drive",
    description: "Efficient standard propulsion.",
    compatibleClasses: ["scout", "courier", "frigate"],
    stats: { speed: 10, fuelEfficiency: 8 },
    cost: 120,
  },
  {
    id: "fusion-drive",
    name: "Fusion drive",
    slot: "drive",
    description: "High-output propulsion with greater fuel demand.",
    compatibleClasses: ["courier", "frigate"],
    stats: { speed: 24, fuelEfficiency: -5 },
    cost: 420,
  },
  {
    id: "compact-reactor",
    name: "Compact reactor",
    slot: "reactor",
    description: "Reliable energy generation.",
    compatibleClasses: ["scout", "courier", "frigate"],
    stats: { energy: 20 },
    cost: 160,
  },
  {
    id: "shield-booster",
    name: "Shield booster",
    slot: "utility",
    description: "Additional shield capacity.",
    compatibleClasses: ["scout", "courier", "frigate"],
    stats: { shield: 25 },
    cost: 210,
  },
  {
    id: "cargo-expander",
    name: "Cargo expander",
    slot: "cargo",
    description: "Additional cargo capacity.",
    compatibleClasses: ["courier", "frigate"],
    stats: { cargo: 12 },
    cost: 180,
  },
];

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
}

function isShip(value: unknown): value is PersonalShip {
  if (typeof value !== "object" || value === null) return false;
  const ship = value as Record<string, unknown>;
  return (
    typeof ship.id === "string" &&
    typeof ship.name === "string" &&
    (ship.class === "scout" || ship.class === "courier" || ship.class === "frigate") &&
    typeof ship.hull === "number" &&
    typeof ship.maxHull === "number" &&
    typeof ship.shield === "number" &&
    typeof ship.maxShield === "number" &&
    typeof ship.fuel === "number" &&
    typeof ship.maxFuel === "number" &&
    typeof ship.cargoUsed === "number" &&
    typeof ship.cargoCapacity === "number" &&
    ["operational", "damaged", "critical"].includes(String(ship.status))
  );
}

function createShip(
  playerId: string,
  sequence: number,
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
  const hull = shipClass === "frigate" ? 160 : shipClass === "courier" ? 120 : 100;
  const cargoCapacity = shipClass === "frigate" ? 40 : shipClass === "courier" ? 32 : 20;
  return {
    id: "ship_" + identity,
    name,
    class: shipClass,
    hull,
    maxHull: hull,
    shield: 100,
    maxShield: 100,
    fuel: 100,
    maxFuel: 100,
    cargoUsed: 0,
    cargoCapacity,
    status: "operational",
    energy: 100,
    maxEnergy: 100,
    damageZones: [],
    activity: null,
    modules: { drive: null, reactor: null, utility: null, cargo: null },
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
  return (
    typeof ship.energy === "number" &&
    typeof ship.maxEnergy === "number" &&
    Array.isArray(ship.damageZones) &&
    ship.modules !== null &&
    typeof ship.modules === "object"
  );
}

function normalizeShip(ship: PersonalShip): ManagedShip {
  if (isManagedShip(ship)) return ship;
  return {
    ...ship,
    energy: 100,
    maxEnergy: 100,
    damageZones: [],
    activity: null,
    modules: { drive: null, reactor: null, utility: null, cargo: null },
  };
}

function validateName(value: string, subject: string): string {
  const name = value.trim();
  if (name.length < 2 || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name))
    throw new AppError(subject + " must contain 2 to 32 printable characters", 400, "INVALID_NAME");
  return name;
}

export class PersonalShipService {
  constructor(private readonly states: PlayerStateStore) {}

  private async read(playerId: string) {
    const current = await this.states.get(playerId);
    const raw = current?.state.ships;
    const legacy = current?.state.personalShip;
    const ships = Array.isArray(raw) ? raw.filter(isShip).map(normalizeShip) : [];
    if (ships.length === 0 && isShip(legacy)) ships.push(normalizeShip(legacy));
    if (ships.length === 0) ships.push(createShip(playerId, 0, "scout", "Pioneer"));
    const validShipIds = new Set(ships.map((ship) => ship.id));
    const fleets = Array.isArray(current?.state.fleets)
      ? current!.state.fleets.filter(isFleet).map((fleet) => {
          const shipIds = fleet.shipIds.filter((id) => validShipIds.has(id));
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
      if (current && Array.isArray(current.state.ships) && Array.isArray(current.state.fleets))
        return primary;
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
    const name = validateName(requestedName, "Ship name");
    return this.mutate(playerId, (ships) => {
      const primary = ships[0];
      if (!primary) throw new AppError("No owned ship is available", 409, "SHIP_NOT_FOUND");
      const updated: ManagedShip = { ...primary, name };
      ships[0] = updated;
      return updated;
    });
  }

  async renameShip(playerId: string, shipId: string, requestedName: string): Promise<ManagedShip> {
    const name = validateName(requestedName, "Ship name");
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
    const name = validateName(requestedName, "Ship name");
    return this.mutate(playerId, (ships) => {
      if (ships.length >= 20) throw new AppError("Fleet ship limit reached", 409, "SHIP_LIMIT");
      if (!["scout", "courier", "frigate"].includes(requestedClass))
        throw new AppError("Invalid ship class", 400, "INVALID_SHIP_CLASS");
      const ship = createShip(playerId, ships.length, requestedClass, name);
      if (ships.some((entry) => entry.name.toLowerCase() === name.toLowerCase()))
        throw new AppError("Ship name already in use", 409, "DUPLICATE_SHIP_NAME");
      ships.push(ship);
      return ship;
    });
  }

  async createFleet(playerId: string, requestedName: string): Promise<Fleet> {
    const name = validateName(requestedName, "Fleet name");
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

  async installModule(playerId: string, shipId: string, moduleId: string): Promise<ManagedShip> {
    return this.mutate(playerId, (ships) => {
      const index = ships.findIndex((ship) => ship.id === shipId);
      if (index < 0) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      const module = shipModules.find((entry) => entry.id === moduleId);
      if (!module) throw new AppError("Module not found", 404, "MODULE_NOT_FOUND");
      const ship = ships[index];
      if (!ship) throw new AppError("Ship not found", 404, "SHIP_NOT_FOUND");
      if (!module.compatibleClasses.includes(ship.class))
        throw new AppError("Module is not compatible with this ship", 409, "MODULE_INCOMPATIBLE");
      const updated: ManagedShip = {
        ...ship,
        modules: { ...ship.modules, [module.slot]: module.id },
      };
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
      const updated: ManagedShip = { ...ship, modules: { ...ship.modules, [slot]: null } };
      ships[index] = updated;
      return updated;
    });
  }
}

import { createHash } from "node:crypto";
import { AppError } from "../errors.js";

export interface PersonalShip {
  readonly id: string;
  readonly name: string;
  readonly class: "scout";
  readonly hull: number;
  readonly maxHull: number;
  readonly shield: number;
  readonly maxShield: number;
  readonly fuel: number;
  readonly maxFuel: number;
  readonly cargoUsed: number;
  readonly cargoCapacity: number;
  readonly status: "operational";
}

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

function isPersonalShip(value: unknown): value is PersonalShip {
  if (typeof value !== "object" || value === null) return false;
  const ship = value as Record<string, unknown>;
  return (
    typeof ship.id === "string" &&
    typeof ship.name === "string" &&
    ship.class === "scout" &&
    typeof ship.hull === "number" &&
    typeof ship.maxHull === "number" &&
    typeof ship.shield === "number" &&
    typeof ship.maxShield === "number" &&
    typeof ship.fuel === "number" &&
    typeof ship.maxFuel === "number" &&
    typeof ship.cargoUsed === "number" &&
    typeof ship.cargoCapacity === "number" &&
    ship.status === "operational"
  );
}

function createStartingShip(playerId: string): PersonalShip {
  const identity = createHash("sha256")
    .update("spacetravel:starter-ship:")
    .update(playerId)
    .digest("hex")
    .slice(0, 24);
  return {
    id: "ship_" + identity,
    name: "Pioneer",
    class: "scout",
    hull: 100,
    maxHull: 100,
    shield: 100,
    maxShield: 100,
    fuel: 100,
    maxFuel: 100,
    cargoUsed: 0,
    cargoCapacity: 20,
    status: "operational",
  };
}

export class PersonalShipService {
  constructor(private readonly states: PlayerStateStore) {}

  async get(playerId: string): Promise<PersonalShip> {
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = await this.states.get(playerId);
      const stored = current?.state.personalShip;
      if (isPersonalShip(stored)) return stored;
      try {
        const ship = createStartingShip(playerId);
        await this.states.save(
          playerId,
          { ...(current?.state ?? {}), personalShip: ship },
          current?.version ?? 0,
        );
        return ship;
      } catch (error) {
        if (
          !(error instanceof AppError) ||
          error.code !== "PERSISTENCE_CONFLICT" ||
          attempt === 2
        ) {
          throw error;
        }
      }
    }
    throw new AppError("Could not initialize the personal ship", 409, "PERSISTENCE_CONFLICT");
  }

  async rename(playerId: string, requestedName: string): Promise<PersonalShip> {
    const name = requestedName.trim();
    if (name.length < 2 || name.length > 32 || /[\u0000-\u001f\u007f]/.test(name)) {
      throw new AppError(
        "Ship name must contain 2 to 32 printable characters",
        400,
        "INVALID_SHIP_NAME",
      );
    }

    for (let attempt = 0; attempt < 3; attempt += 1) {
      const ship = await this.get(playerId);
      const current = await this.states.get(playerId);
      if (!current) continue;
      const latest = isPersonalShip(current.state.personalShip) ? current.state.personalShip : ship;
      const updated = { ...latest, name };
      try {
        await this.states.save(
          playerId,
          { ...current.state, personalShip: updated },
          current.version,
        );
        return updated;
      } catch (error) {
        if (
          !(error instanceof AppError) ||
          error.code !== "PERSISTENCE_CONFLICT" ||
          attempt === 2
        ) {
          throw error;
        }
      }
    }
    throw new AppError(
      "Ship state changed concurrently; please retry",
      409,
      "PERSISTENCE_CONFLICT",
    );
  }
}

import { createHash } from "node:crypto";
import type { GeneratedSector, StarSystem } from "../world/generator.js";
import { bodiesOf } from "../world/moons.js";
import { planetTrait, starTrait, traitConfig } from "../world/traits.js";

type Region = GeneratedSector["galacticRegion"];
type PlanetType = StarSystem["planets"][number]["type"];

export interface MineableResource {
  readonly id: string;
  readonly itemId: string;
  readonly name: string;
  readonly moduleId: string;
  readonly bodyTypes: readonly PlanetType[];
  /** Probability of a deposit on a suitable planet, by galactic region. */
  readonly frequency: Readonly<Record<Region, number>>;
  readonly averageCapacity: number;
  readonly unitsPerHour: number;
}

/** Raising this number redistributes all deposits. It is part of the deterministic seed. */
const DEPOSIT_VERSION = 1;

/** Provisional balancing values (roadmap section 23). */
export const miningConfig = {
  /** A depleted deposit is full again after this time without mining. */
  regenerationHours: 72,
  /** Size of the deposits on a moon compared to a planet. */
  moonCapacity: 0.5,
  sweepMs: 60_000,
} as const;

/** Provisional balancing values (roadmap section 23). All mining tuning belongs here. */
export const mineableResources: readonly MineableResource[] = [
  {
    id: "iron-ore",
    itemId: "resource.iron-ore",
    name: "Eisenerz",
    moduleId: "mining-laser",
    bodyTypes: ["rocky"],
    frequency: { core: 0.9, "spiral-arm": 0.7, cluster: 0.6, sparse: 0.4 },
    averageCapacity: 1_200,
    unitsPerHour: 120,
  },
  {
    id: "titanium-ore",
    itemId: "resource.titanium-ore",
    name: "Titanerz",
    moduleId: "mining-laser",
    bodyTypes: ["rocky"],
    frequency: { core: 0.15, "spiral-arm": 0.3, cluster: 0.6, sparse: 0.1 },
    averageCapacity: 500,
    unitsPerHour: 60,
  },
  {
    id: "water-ice",
    itemId: "resource.water-ice",
    name: "Wassereis",
    moduleId: "mining-laser",
    bodyTypes: ["ice"],
    frequency: { core: 0.6, "spiral-arm": 0.8, cluster: 0.7, sparse: 0.9 },
    averageCapacity: 1_500,
    unitsPerHour: 180,
  },
  {
    id: "crystal",
    itemId: "resource.crystal",
    name: "Resonanzkristall",
    moduleId: "mining-laser",
    bodyTypes: ["ice", "rocky"],
    frequency: { core: 0.02, "spiral-arm": 0.04, cluster: 0.08, sparse: 0.2 },
    averageCapacity: 120,
    unitsPerHour: 15,
  },
  {
    id: "deuterium",
    itemId: "resource.deuterium",
    name: "Deuterium",
    moduleId: "gas-collector",
    bodyTypes: ["gas-giant", "ocean"],
    frequency: { core: 0.5, "spiral-arm": 0.6, cluster: 0.5, sparse: 0.4 },
    averageCapacity: 800,
    unitsPerHour: 90,
  },
  {
    id: "helium-3",
    itemId: "resource.helium-3",
    name: "Helium-3",
    moduleId: "gas-collector",
    bodyTypes: ["gas-giant"],
    frequency: { core: 0.1, "spiral-arm": 0.25, cluster: 0.2, sparse: 0.5 },
    averageCapacity: 300,
    unitsPerHour: 40,
  },
];

export interface Deposit {
  /** Planet or moon. */
  readonly planetId: string;
  readonly planetType: PlanetType;
  readonly orbitalIndex: number;
  readonly moonIndex: number | null;
  readonly resource: MineableResource;
  /** Special stars and planets make mining faster. */
  readonly unitsPerHour: number;
  readonly capacity: number;
  readonly regenerationPerHour: number;
}

/** Deposits follow from stable planet identities; only their depletion is stored. */
export function systemDeposits(
  system: Pick<StarSystem, "id" | "star" | "planets">,
  region: Region,
): Deposit[] {
  const star = starTrait(system);
  return bodiesOf(system).flatMap((planet) => {
    const trait = planetTrait(planet);
    return mineableResources.flatMap((resource) => {
      if (!resource.bodyTypes.includes(planet.type)) return [];
      const digest = createHash("sha256")
        .update(`spacetravel/deposit/v${DEPOSIT_VERSION}/${planet.id}/${resource.id}`)
        .digest("hex");
      const fraction = (start: number) =>
        Number.parseInt(digest.slice(start, start + 8), 16) / 0x100000000;
      const crystals = trait === "crystalline" && resource.id === "crystal";
      if (!crystals && fraction(0) >= resource.frequency[region]) return [];
      const capacity = Math.round(
        resource.averageCapacity *
          (0.5 + fraction(8)) *
          (planet.moonIndex === null ? 1 : miningConfig.moonCapacity) *
          (trait === "ringed" ? traitConfig.ringed.capacityFactor : 1) *
          (crystals ? traitConfig.crystalline.capacityFactor : 1),
      );
      return [
        {
          planetId: planet.id,
          planetType: planet.type,
          orbitalIndex: planet.orbitalIndex,
          moonIndex: planet.moonIndex,
          resource,
          unitsPerHour:
            resource.unitsPerHour *
            (star === "giant" && resource.moduleId === "gas-collector"
              ? traitConfig.giant.gasFactor
              : 1) *
            (trait === "volcanic" && resource.itemId.endsWith("-ore")
              ? traitConfig.volcanic.oreFactor
              : 1),
          capacity,
          regenerationPerHour: capacity / miningConfig.regenerationHours,
        },
      ];
    });
  });
}

/** Units available after regeneration since the last recorded change. */
export function regenerated(
  available: number,
  deposit: Pick<Deposit, "capacity" | "regenerationPerHour">,
  elapsedMs: number,
): number {
  const gained = (Math.max(0, elapsedMs) / 3_600_000) * deposit.regenerationPerHour;
  return Math.min(deposit.capacity, available + gained);
}

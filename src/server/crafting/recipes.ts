export interface Recipe {
  readonly id: string;
  readonly itemId: string;
  /** Units produced by one run. */
  readonly output: number;
  readonly materials: Readonly<Record<string, number>>;
  /** Duration of one run at a station. */
  readonly seconds: number;
}

const ore = "resource.iron-ore";
const plate = "component.metal-plate";
const alloy = "component.titanium-alloy";
const circuit = "component.circuit";

/** Provisional balancing values (roadmap section 23). All crafting tuning belongs here. */
export const craftingConfig = {
  maxRuns: 20,
  /** Jobs of one ship, the running one included. */
  maxJobs: 5,
  /** The workshop aboard a ship is slower than a station. */
  shipDurationFactor: 2,
  workshopModuleId: "fabricator",
  sweepMs: 15_000,
} as const;

/** Fixed recipes. The materials of a module cost about half of its price at a station. */
export const recipes: readonly Recipe[] = [
  { id: "metal-plate", itemId: plate, output: 1, materials: { [ore]: 5 }, seconds: 20 },
  {
    id: "titanium-alloy",
    itemId: alloy,
    output: 1,
    materials: { "resource.titanium-ore": 3, [ore]: 2 },
    seconds: 40,
  },
  {
    id: "circuit",
    itemId: circuit,
    output: 2,
    materials: { "resource.crystal": 1, [ore]: 2 },
    seconds: 60,
  },
  {
    id: "ion-drive",
    itemId: "module.ion-drive",
    output: 1,
    materials: { [plate]: 5, [circuit]: 1 },
    seconds: 300,
  },
  {
    id: "compact-reactor",
    itemId: "module.compact-reactor",
    output: 1,
    materials: { [plate]: 6, [alloy]: 1, [circuit]: 1 },
    seconds: 360,
  },
  {
    id: "cargo-expander",
    itemId: "module.cargo-expander",
    output: 1,
    materials: { [plate]: 7, [alloy]: 1 },
    seconds: 360,
  },
  {
    id: "shield-booster",
    itemId: "module.shield-booster",
    output: 1,
    materials: { [plate]: 3, [circuit]: 4 },
    seconds: 420,
  },
  {
    id: "fusion-drive",
    itemId: "module.fusion-drive",
    output: 1,
    materials: { [plate]: 5, [alloy]: 5, [circuit]: 2 },
    seconds: 900,
  },
  {
    id: "fabricator",
    itemId: "module.fabricator",
    output: 1,
    materials: { [plate]: 8, [alloy]: 4, [circuit]: 6 },
    seconds: 1_200,
  },
  {
    id: "survey-scanner",
    itemId: "module.survey-scanner",
    output: 1,
    materials: { [plate]: 3, [circuit]: 7 },
    seconds: 480,
  },
  {
    id: "pulse-laser",
    itemId: "module.pulse-laser",
    output: 1,
    materials: { [plate]: 5, [alloy]: 1, [circuit]: 4 },
    seconds: 420,
  },
  {
    id: "ion-cannon",
    itemId: "module.ion-cannon",
    output: 1,
    materials: { [plate]: 4, [alloy]: 2, [circuit]: 6 },
    seconds: 600,
  },
  {
    id: "railgun",
    itemId: "module.railgun",
    output: 1,
    materials: { [plate]: 12, [alloy]: 8, [circuit]: 6 },
    seconds: 1_500,
  },
  {
    id: "navigation-computer",
    itemId: "module.navigation-computer",
    output: 1,
    materials: { [plate]: 3, [circuit]: 8 },
    seconds: 540,
  },
  {
    id: "expedition-computer",
    itemId: "module.expedition-computer",
    output: 1,
    materials: { [plate]: 6, [alloy]: 6, [circuit]: 18 },
    seconds: 1_500,
  },
  {
    id: "rescue-beacon",
    itemId: "module.rescue-beacon",
    output: 1,
    materials: { [plate]: 6, [alloy]: 2, [circuit]: 7 },
    seconds: 600,
  },
  {
    id: "salvage-arm",
    itemId: "module.salvage-arm",
    output: 1,
    materials: { [plate]: 8, [alloy]: 2, [circuit]: 5 },
    seconds: 600,
  },
  {
    id: "secure-vault",
    itemId: "module.secure-vault",
    output: 1,
    materials: { [plate]: 12, [alloy]: 6 },
    seconds: 600,
  },
  {
    id: "repair-kit",
    itemId: "consumable.repair-kit",
    output: 2,
    materials: { [plate]: 4, [circuit]: 1 },
    seconds: 120,
  },
  {
    id: "fuel-cell",
    itemId: "consumable.fuel-cell",
    output: 2,
    materials: { "resource.deuterium": 3, [plate]: 1 },
    seconds: 90,
  },
  {
    id: "probe",
    itemId: "consumable.probe",
    output: 2,
    materials: { [plate]: 2, [circuit]: 2 },
    seconds: 180,
  },
  {
    id: "claim-beacon",
    itemId: "consumable.claim-beacon",
    output: 1,
    materials: { [plate]: 4, [alloy]: 1, [circuit]: 4 },
    seconds: 600,
  },
];

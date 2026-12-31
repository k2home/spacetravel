import { describe, expect, it } from "vitest";
import { guideLink, nextStep, type Overview } from "../src/client/views/overviewModel.js";

const location = {
  generatorVersion: 2,
  systemId: "sys-home",
  name: "Heimat",
  sector: { x: 0, y: -1, z: 0 },
  localX: 0,
  localY: 0,
  localZ: 0,
};
const ship = {
  shipId: "ship_1",
  name: "Pioneer",
  hull: 100,
  maxHull: 100,
  fuel: 100,
  maxFuel: 100,
  location,
  trip: null,
};
type Trip = NonNullable<Overview["ships"][number]["trip"]>;
const trip = {
  status: "running",
  destination: { ...location, systemId: "sys-stop" },
  stops: [{ ...location, systemId: "sys-goal" }],
} as unknown as Trip;
const steps = ["mine", "sell", "module", "travel", "scan"] as const;

function overview(change: Partial<Overview> = {}): Overview {
  return {
    serverTime: "2026-12-31T12:00:00.000Z",
    currency: { code: "CREDITS", name: "Credits", fractionDigits: 2 },
    balanceMinorUnits: "100000",
    unreadMessages: 0,
    activeMissions: 1,
    waitingAttacks: 0,
    nextArrival: null,
    ships: [ship],
    activities: [],
    guide: steps.map((step) => ({ step, done: true, claimed: true, rewardMinorUnits: "5000" })),
    ...change,
  };
}

describe("next step on the overview", () => {
  it("puts an attack before everything else and names the ship", () => {
    const attacked = { ...ship, hull: 10, trip: { ...trip, status: "paused" } as Trip };
    expect(nextStep(overview({ waitingAttacks: 1, ships: [ship, attacked] }))).toMatchObject({
      kind: "attack",
      ship: attacked,
      to: expect.stringContaining("systemId=sys-goal") as string,
    });
  });

  it("follows the introduction before it suggests routine work", () => {
    const guide = steps.map((step, index) => ({
      step,
      done: index < 2,
      claimed: false,
      rewardMinorUnits: "5000",
    }));
    expect(nextStep(overview({ guide }))).toEqual({
      kind: "guide",
      step: "module",
      to: "/ships?ship=ship_1&tab=equipment",
    });
  });

  it("looks after ships that stand still", () => {
    expect(nextStep(overview({ ships: [{ ...ship, hull: 40 }] })).kind).toBe("repair");
    expect(nextStep(overview({ ships: [{ ...ship, fuel: 10 }] })).kind).toBe("refuel");
    expect(nextStep(overview({ activeMissions: 0 })).kind).toBe("missions");
    expect(nextStep(overview()).kind).toBe("idle");
  });

  it("suggests research and then rest while all ships are busy", () => {
    const busy = overview({ ships: [{ ...ship, fuel: 10, trip }] });
    expect(nextStep(busy).kind).toBe("research");
    const research = {
      kind: "research" as const,
      shipId: null,
      subject: "materials",
      quantity: 1,
      startedAt: busy.serverTime,
      endsAt: busy.serverTime,
    };
    expect(nextStep({ ...busy, activities: [research] }).kind).toBe("waiting");
  });

  it("leads each step to a place where it can be done", () => {
    const flying = { ...ship, shipId: "ship_0", trip };
    const links = steps.map((step) => guideLink(step, { ships: [flying, ship] }));
    expect(links[0]).toBe("/ships?ship=ship_1&tab=mining");
    expect(links[1]).toBe("/market");
    expect(links[4]).toBe("/system?x=0&y=-1&z=0&systemId=sys-home");
    expect(guideLink("mine", { ships: [] })).toBe("/ships");
  });
});

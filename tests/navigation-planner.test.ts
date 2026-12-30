import { describe, expect, it } from "vitest";
import {
  planRoute,
  planRouteAlternatives,
  type NavigationGraph,
  type NavigationShipProfile,
} from "../src/server/navigation/planner.js";

const ship: NavigationShipProfile = {
  baseSpeed: 10,
  fuelPerDistance: 1,
  fuelEfficiency: 1,
  maxSpeedFactor: 1.5,
  engineDamage: 0,
  navigationLevel: 3,
};

const graph: NavigationGraph = {
  nodes: [
    { id: "A", x: 0, y: 0, z: 0 },
    { id: "B", x: 5, y: 4, z: 0 },
    { id: "C", x: 5, y: 0, z: 0 },
    { id: "D", x: 10, y: 0, z: 0 },
  ],
  edges: [
    {
      from: "A",
      to: "B",
      distance: 8,
      fuelMultiplier: 2.5,
      hazard: 0.1,
      bidirectional: true,
    },
    {
      from: "B",
      to: "D",
      distance: 8,
      fuelMultiplier: 1,
      hazard: 0.1,
      bidirectional: true,
    },
    {
      from: "A",
      to: "C",
      distance: 10,
      fuelMultiplier: 1,
      hazard: 0.8,
      bidirectional: true,
    },
    {
      from: "C",
      to: "D",
      distance: 10,
      fuelMultiplier: 1.2,
      hazard: 0.8,
      bidirectional: true,
    },
    {
      from: "A",
      to: "D",
      distance: 30,
      fuelMultiplier: 1,
      hazard: 0.01,
      bidirectional: true,
    },
  ],
};

describe("server-authoritative navigation planner", () => {
  it("calculates deterministic route metrics and path", () => {
    const request = {
      startNodeId: "A",
      destinationNodeId: "D",
      priority: "fastest" as const,
      ship,
    };
    expect(planRoute(graph, request)).toEqual(planRoute(graph, request));
    expect(planRoute(graph, request).nodeIds).toEqual(["A", "B", "D"]);
  });

  it("returns alternatives with separate time, fuel and risk objectives", () => {
    const routes = planRouteAlternatives(graph, {
      startNodeId: "A",
      destinationNodeId: "D",
      ship,
    });
    expect(routes.map((route) => route.priority)).toEqual([
      "fastest",
      "fuel-efficient",
      "safest",
    ]);
    expect(routes[0]?.durationSeconds).toBeLessThan(routes[2]!.durationSeconds);
    expect(routes[2]?.riskExposure).toBeLessThan(routes[0]!.riskExposure);
    expect(routes[1]?.fuelRequired).toBeLessThan(routes[0]!.fuelRequired);
    expect(routes[1]?.nodeIds).not.toEqual(routes[0]?.nodeIds);
  });

  it("honours manually selected waypoints in their requested order", () => {
    const route = planRoute(graph, {
      startNodeId: "A",
      destinationNodeId: "D",
      waypointNodeIds: ["C"],
      priority: "fastest",
      ship,
    });
    expect(route.nodeIds[0]).toBe("A");
    expect(route.nodeIds.at(-1)).toBe("D");
    expect(route.nodeIds).toContain("C");
  });

  it("calculates higher fuel consumption at higher speed", () => {
    const normal = planRoute(graph, {
      startNodeId: "A",
      destinationNodeId: "D",
      priority: "fastest",
      ship,
    });
    const fast = planRoute(graph, {
      startNodeId: "A",
      destinationNodeId: "D",
      priority: "fastest",
      speedFactor: 1.5,
      ship,
    });
    expect(fast.durationSeconds).toBeLessThan(normal.durationSeconds);
    expect(fast.fuelRequired).toBeGreaterThan(normal.fuelRequired);
  });

  it("accounts for engine damage and navigation upgrade detail", () => {
    const damaged = planRoute(graph, {
      startNodeId: "A",
      destinationNodeId: "D",
      priority: "fastest",
      ship: { ...ship, engineDamage: 0.5, navigationLevel: 1 },
    });
    const healthy = planRoute(graph, {
      startNodeId: "A",
      destinationNodeId: "D",
      priority: "fastest",
      ship,
    });
    expect(damaged.durationSeconds).toBeGreaterThan(healthy.durationSeconds);
    expect(damaged.navigationDetail).toBe(1);
  });

  it("does not use blocked edges and reports unreachable destinations", () => {
    const isolated: NavigationGraph = {
      nodes: [
        { id: "A", x: 0, y: 0, z: 0 },
        { id: "B", x: 1, y: 0, z: 0 },
      ],
      edges: [
        {
          from: "A",
          to: "B",
          distance: 1,
          fuelMultiplier: 1,
          hazard: 0,
          blocked: true,
        },
      ],
    };
    expect(() =>
      planRoute(isolated, {
        startNodeId: "A",
        destinationNodeId: "B",
        priority: "fastest",
        ship,
      }),
    ).toThrow(/no reachable route/i);
    expect(
      planRouteAlternatives(isolated, {
        startNodeId: "A",
        destinationNodeId: "B",
        ship,
      }),
    ).toEqual([]);
  });

  it("rejects malformed graph, ship and waypoint input", () => {
    expect(() =>
      planRoute(graph, {
        startNodeId: "A",
        destinationNodeId: "D",
        priority: "fastest",
        ship: { ...ship, engineDamage: 1.1 },
      }),
    ).toThrow(/engine damage/i);
    expect(() =>
      planRoute(graph, {
        startNodeId: "A",
        destinationNodeId: "D",
        waypointNodeIds: ["missing"],
        priority: "fastest",
        ship,
      }),
    ).toThrow(/waypoint/i);
    expect(() =>
      planRoute(
        {
          ...graph,
          edges: [
            { from: "A", to: "D", distance: 1, fuelMultiplier: 1, hazard: 2 },
          ],
        },
        { startNodeId: "A", destinationNodeId: "D", priority: "fastest", ship },
      ),
    ).toThrow(/hazard/i);
  });
});

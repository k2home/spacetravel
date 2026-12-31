export type RoutePriority = "fastest" | "fuel-efficient" | "safest";

export interface NavigationNode {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface NavigationEdge {
  readonly from: string;
  readonly to: string;
  readonly distance: number;
  readonly fuelMultiplier: number;
  readonly hazard: number;
  readonly blocked?: boolean;
  readonly bidirectional?: boolean;
}

export interface NavigationGraph {
  readonly nodes: readonly NavigationNode[];
  readonly edges: readonly NavigationEdge[];
}

export interface NavigationShipProfile {
  readonly baseSpeed: number;
  readonly fuelPerDistance: number;
  readonly fuelEfficiency: number;
  readonly maxSpeedFactor: number;
  readonly engineDamage: number;
  readonly navigationLevel: number;
  /** Factor for the extra fuel at high speed. Heavy equipment raises it. */
  readonly strain?: number;
}

export interface RouteRequest {
  readonly startNodeId: string;
  readonly destinationNodeId: string;
  readonly waypointNodeIds?: readonly string[];
  readonly priority: RoutePriority;
  readonly speedFactor?: number;
  readonly ship: NavigationShipProfile;
}

export interface RoutePreview {
  readonly priority: RoutePriority;
  readonly nodeIds: readonly string[];
  readonly distance: number;
  readonly durationSeconds: number;
  readonly fuelRequired: number;
  readonly riskExposure: number;
  readonly navigationDetail: number;
}

interface LegMetrics {
  distance: number;
  durationSeconds: number;
  fuelRequired: number;
  riskExposure: number;
}

interface Candidate {
  nodeId: string;
  metrics: LegMetrics;
  path: string[];
  objective: number;
}

const EPSILON = 1e-9;

/** Provisional values (roadmap section 23). */
export const plannerConfig = {
  /** A completely damaged drive costs this share of the speed, down to the lowest share. */
  damageSlowdown: 0.7,
  lowestSpeed: 0.25,
  /** How strongly the use of fuel grows with a higher speed. */
  speedFuel: 1.5,
} as const;

function assertFinitePositive(value: number, label: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(label + " must be a positive finite number");
  }
}

function validateShip(ship: NavigationShipProfile): void {
  assertFinitePositive(ship.baseSpeed, "Base speed");
  assertFinitePositive(ship.fuelPerDistance, "Fuel rate");
  assertFinitePositive(ship.fuelEfficiency, "Fuel efficiency");
  if (!Number.isFinite(ship.maxSpeedFactor) || ship.maxSpeedFactor < 1 || ship.maxSpeedFactor > 2) {
    throw new Error("Maximum speed factor must be between 1 and 2");
  }
  if (!Number.isFinite(ship.engineDamage) || ship.engineDamage < 0 || ship.engineDamage > 1) {
    throw new Error("Engine damage must be between 0 and 1");
  }
  if (
    !Number.isInteger(ship.navigationLevel) ||
    ship.navigationLevel < 0 ||
    ship.navigationLevel > 5
  ) {
    throw new Error("Navigation level must be an integer between 0 and 5");
  }
}

function validateGraph(graph: NavigationGraph): Map<string, NavigationNode> {
  const nodes = new Map<string, NavigationNode>();
  for (const node of graph.nodes) {
    if (!node.id.trim() || nodes.has(node.id)) {
      throw new Error("Navigation node IDs must be unique");
    }
    if (![node.x, node.y, node.z].every(Number.isFinite)) {
      throw new Error("Navigation node coordinates must be finite");
    }
    nodes.set(node.id, node);
  }
  for (const edge of graph.edges) {
    if (!nodes.has(edge.from) || !nodes.has(edge.to) || edge.from === edge.to) {
      throw new Error("Navigation edge references an invalid node");
    }
    assertFinitePositive(edge.distance, "Edge distance");
    assertFinitePositive(edge.fuelMultiplier, "Edge fuel multiplier");
    if (!Number.isFinite(edge.hazard) || edge.hazard < 0 || edge.hazard > 1) {
      throw new Error("Edge hazard must be between 0 and 1");
    }
  }
  return nodes;
}

function edgeMetrics(
  edge: NavigationEdge,
  ship: NavigationShipProfile,
  speedFactor: number,
): LegMetrics {
  const damageFactor = Math.max(
    plannerConfig.lowestSpeed,
    1 - ship.engineDamage * plannerConfig.damageSlowdown,
  );
  const effectiveSpeed = ship.baseSpeed * speedFactor * damageFactor;
  const speedFuelPenalty =
    1 + (speedFactor - 1) ** 2 * plannerConfig.speedFuel * (ship.strain ?? 1);
  return {
    distance: edge.distance,
    durationSeconds: (edge.distance / effectiveSpeed) * 3600,
    fuelRequired:
      (edge.distance * ship.fuelPerDistance * edge.fuelMultiplier * speedFuelPenalty) /
      ship.fuelEfficiency,
    riskExposure: edge.distance * edge.hazard,
  };
}

function objective(metrics: LegMetrics, priority: RoutePriority): number {
  if (priority === "fastest") return metrics.durationSeconds;
  if (priority === "fuel-efficient") return metrics.fuelRequired;
  return metrics.riskExposure;
}

function compareCandidates(a: Candidate, b: Candidate, priority: RoutePriority): number {
  const primary = a.objective - b.objective;
  if (Math.abs(primary) > EPSILON) return primary;
  const secondary =
    priority === "fastest"
      ? a.metrics.fuelRequired - b.metrics.fuelRequired
      : priority === "fuel-efficient"
        ? a.metrics.durationSeconds - b.metrics.durationSeconds
        : a.metrics.durationSeconds - b.metrics.durationSeconds;
  if (Math.abs(secondary) > EPSILON) return secondary;
  return a.path.join("\u0000").localeCompare(b.path.join("\u0000"));
}

function shortestLeg(
  graph: NavigationGraph,
  start: string,
  destination: string,
  ship: NavigationShipProfile,
  priority: RoutePriority,
  speedFactor: number,
): Candidate {
  const adjacency = new Map<string, NavigationEdge[]>();
  for (const edge of graph.edges) {
    if (edge.blocked) continue;
    adjacency.set(edge.from, [...(adjacency.get(edge.from) ?? []), edge]);
    if (edge.bidirectional) {
      const reverse: NavigationEdge = { ...edge, from: edge.to, to: edge.from };
      adjacency.set(reverse.from, [...(adjacency.get(reverse.from) ?? []), reverse]);
    }
  }

  const initial: Candidate = {
    nodeId: start,
    metrics: { distance: 0, durationSeconds: 0, fuelRequired: 0, riskExposure: 0 },
    path: [start],
    objective: 0,
  };
  const best = new Map<string, Candidate>([[start, initial]]);
  const pending = new Set([start]);

  while (pending.size > 0) {
    let current: Candidate | undefined;
    for (const nodeId of pending) {
      const candidate = best.get(nodeId);
      if (candidate && (!current || compareCandidates(candidate, current, priority) < 0)) {
        current = candidate;
      }
    }
    if (!current) break;
    pending.delete(current.nodeId);
    if (current.nodeId === destination) return current;

    for (const edge of adjacency.get(current.nodeId) ?? []) {
      if (current.path.includes(edge.to)) continue;
      const metrics = edgeMetrics(edge, ship, speedFactor);
      const nextMetrics = {
        distance: current.metrics.distance + metrics.distance,
        durationSeconds: current.metrics.durationSeconds + metrics.durationSeconds,
        fuelRequired: current.metrics.fuelRequired + metrics.fuelRequired,
        riskExposure: current.metrics.riskExposure + metrics.riskExposure,
      };
      const next: Candidate = {
        nodeId: edge.to,
        metrics: nextMetrics,
        path: [...current.path, edge.to],
        objective: objective(nextMetrics, priority),
      };
      const previous = best.get(edge.to);
      if (!previous || compareCandidates(next, previous, priority) < 0) {
        best.set(edge.to, next);
        pending.add(edge.to);
      }
    }
  }
  throw new Error("No reachable route between " + start + " and " + destination);
}

export function planRoute(graph: NavigationGraph, request: RouteRequest): RoutePreview {
  const nodes = validateGraph(graph);
  validateShip(request.ship);
  if (!nodes.has(request.startNodeId) || !nodes.has(request.destinationNodeId)) {
    throw new Error("Route endpoints must exist in the navigation graph");
  }
  const speedFactor = request.speedFactor ?? 1;
  if (
    !Number.isFinite(speedFactor) ||
    speedFactor < 0.75 ||
    speedFactor > request.ship.maxSpeedFactor
  ) {
    throw new Error("Requested speed factor is outside the ship's supported range");
  }
  const waypoints = request.waypointNodeIds ?? [];
  if (waypoints.some((id) => !nodes.has(id))) {
    throw new Error("Every route waypoint must exist in the navigation graph");
  }
  const stops = [request.startNodeId, ...waypoints, request.destinationNodeId];
  if (new Set(stops).size !== stops.length) {
    throw new Error("Route endpoints and waypoints must not contain duplicates");
  }

  let path: string[] = [];
  const total: LegMetrics = {
    distance: 0,
    durationSeconds: 0,
    fuelRequired: 0,
    riskExposure: 0,
  };
  for (let index = 0; index < stops.length - 1; index += 1) {
    const leg = shortestLeg(
      graph,
      stops[index]!,
      stops[index + 1]!,
      request.ship,
      request.priority,
      speedFactor,
    );
    path = path.length === 0 ? leg.path : [...path, ...leg.path.slice(1)];
    total.distance += leg.metrics.distance;
    total.durationSeconds += leg.metrics.durationSeconds;
    total.fuelRequired += leg.metrics.fuelRequired;
    total.riskExposure += leg.metrics.riskExposure;
  }

  return {
    priority: request.priority,
    nodeIds: path,
    distance: Number(total.distance.toFixed(3)),
    durationSeconds: Math.ceil(total.durationSeconds),
    fuelRequired: Number(total.fuelRequired.toFixed(3)),
    riskExposure: Number(total.riskExposure.toFixed(3)),
    navigationDetail: Math.min(5, request.ship.navigationLevel),
  };
}

export function planRouteAlternatives(
  graph: NavigationGraph,
  request: Omit<RouteRequest, "priority">,
): RoutePreview[] {
  return (["fastest", "fuel-efficient", "safest"] as const).flatMap((priority) => {
    try {
      return [planRoute(graph, { ...request, priority })];
    } catch (error) {
      if (error instanceof Error && error.message.startsWith("No reachable route")) return [];
      throw error;
    }
  });
}

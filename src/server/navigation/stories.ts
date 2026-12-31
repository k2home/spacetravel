import type { Danger } from "../combat/rules.js";

/** What a decision leads to. Several results are drawn by their weight. */
export interface StoryResult {
  readonly weight: number;
  /** For all ships together: goes into the emptiest tanks. */
  readonly fuel?: number;
  /** For every ship: positive repairs, negative damages. */
  readonly hull?: number;
  readonly credits?: number;
  readonly items?: Readonly<Record<string, { readonly min: number; readonly max: number }>>;
  /** Stretches or shortens the rest of the section. */
  readonly durationFactor?: number;
  /** Continues on one of the next journeys. */
  readonly sequel?: SequelKind;
}

export interface StoryChoice {
  /** Paid at once. Every event has a choice without costs. */
  readonly cost?: { readonly fuel?: number; readonly credits?: number };
  readonly results: Readonly<Record<string, StoryResult>>;
}

export type Story = Readonly<Record<string, StoryChoice>>;

/** Provisional balancing values. The last choice of each story is the careful one. */
export const storyConfig = {
  distress: {
    help: {
      results: {
        saved: { weight: 75, credits: 40, sequel: "gratitude" },
        trap: { weight: 25, hull: -18 },
      },
    },
    report: { results: { reported: { weight: 1, credits: 10 } } },
    pass: { results: { nothing: { weight: 1 } } },
  },
  stowaway: {
    employ: {
      results: {
        repairs: { weight: 70, hull: 15 },
        slept: { weight: 30 },
      },
    },
    drop: { results: { reward: { weight: 1, credits: 30, durationFactor: 1.1 } } },
    talk: { results: { story: { weight: 1 } } },
  },
  crate: {
    open: {
      results: {
        parts: { weight: 50, items: { "component.circuit": { min: 1, max: 2 } } },
        empty: { weight: 25 },
        explosion: { weight: 25, hull: -12 },
      },
    },
    leave: { results: { nothing: { weight: 1 } } },
  },
  meteors: {
    hurry: {
      results: {
        clear: { weight: 60, durationFactor: 0.9 },
        hit: { weight: 40, hull: -15 },
      },
    },
    wait: { results: { waited: { weight: 1, durationFactor: 1.15 } } },
  },
  lights: {
    enter: {
      results: {
        crystals: { weight: 45, items: { "resource.crystal": { min: 1, max: 3 } } },
        drained: { weight: 30, fuel: -3 },
        beautiful: { weight: 25 },
      },
    },
    pass: { results: { nothing: { weight: 1 } } },
  },
  outpost: {
    search: {
      results: {
        supplies: {
          weight: 40,
          items: { "component.metal-plate": { min: 3, max: 8 } },
          sequel: "signal",
        },
        diary: { weight: 30, sequel: "signal" },
        collapse: { weight: 30, hull: -15 },
      },
    },
    tank: { results: { leftover: { weight: 70, fuel: 6 }, dry: { weight: 30 } } },
    pass: { results: { nothing: { weight: 1 } } },
  },
  flare: {
    shield: { cost: { fuel: 3 }, results: { safe: { weight: 1 } } },
    endure: {
      results: { lucky: { weight: 35 }, burned: { weight: 65, hull: -14 } },
    },
    hide: { results: { waited: { weight: 1, durationFactor: 1.25 } } },
  },
  gambler: {
    play: {
      cost: { credits: 50 },
      results: { won: { weight: 48, credits: 100 }, lost: { weight: 52 } },
    },
    decline: { results: { nothing: { weight: 1 } } },
  },
  refugees: {
    share: { cost: { fuel: 4 }, results: { thanked: { weight: 1, sequel: "reunion" } } },
    guide: { results: { guided: { weight: 1, durationFactor: 1.15, credits: 35 } } },
    decline: { results: { nothing: { weight: 1 } } },
  },
  drones: {
    hack: {
      results: {
        captured: { weight: 55, items: { "component.circuit": { min: 1, max: 1 } } },
        alarm: { weight: 45, hull: -16 },
      },
    },
    evade: { results: { evaded: { weight: 1, durationFactor: 1.1 } } },
  },
  whales: {
    follow: {
      results: {
        current: { weight: 60, durationFactor: 0.8 },
        lost: { weight: 40, durationFactor: 1.15 },
      },
    },
    film: { results: { filmed: { weight: 1, credits: 25 } } },
  },
  wave: {
    ride: {
      results: {
        fast: { weight: 65, durationFactor: 0.7 },
        shaken: { weight: 35, hull: -12, durationFactor: 0.9 },
      },
    },
    brake: { results: { waited: { weight: 1, durationFactor: 1.1 } } },
  },
  probe: {
    recover: {
      results: {
        working: { weight: 60, items: { "consumable.probe": { min: 1, max: 1 } } },
        scrap: { weight: 40, items: { "component.metal-plate": { min: 1, max: 3 } } },
      },
    },
    read: { results: { data: { weight: 1, credits: 20 } } },
    leave: { results: { nothing: { weight: 1 } } },
  },
  race: {
    accept: {
      cost: { fuel: 3 },
      results: {
        won: { weight: 50, credits: 90, durationFactor: 0.85 },
        lost: { weight: 50, durationFactor: 0.9 },
      },
    },
    decline: { results: { nothing: { weight: 1 } } },
  },
  chart: {
    follow: {
      results: {
        cache: {
          weight: 40,
          durationFactor: 1.2,
          items: { "resource.titanium-ore": { min: 3, max: 8 } },
        },
        relic: {
          weight: 10,
          durationFactor: 1.2,
          items: { "discovery.artifact": { min: 1, max: 1 } },
        },
        nothing: { weight: 50, durationFactor: 1.2 },
      },
    },
    sell: { results: { sold: { weight: 1, credits: 30 } } },
  },
  // Sequels follow from an earlier decision and never come up by chance.
  gratitude: {
    gift: { results: { gift: { weight: 1, credits: 120 } } },
    parts: {
      results: { parts: { weight: 1, items: { "component.circuit": { min: 2, max: 3 } } } },
    },
    refuse: { results: { friends: { weight: 1, hull: 20 } } },
  },
  signal: {
    trace: {
      cost: { fuel: 2 },
      results: {
        relic: { weight: 35, items: { "discovery.artifact": { min: 1, max: 1 } } },
        crystals: { weight: 65, items: { "resource.crystal": { min: 2, max: 4 } } },
      },
    },
    ignore: { results: { nothing: { weight: 1 } } },
  },
  reunion: {
    visit: {
      results: {
        feast: {
          weight: 1,
          durationFactor: 1.1,
          items: { "resource.crystal": { min: 2, max: 4 } },
        },
      },
    },
    greet: { results: { repaid: { weight: 1, fuel: 8 } } },
  },
} as const satisfies Record<string, Story>;

export type StoryKind = keyof typeof storyConfig;
export type SequelKind = "gratitude" | "signal" | "reunion";
const sequels: ReadonlySet<string> = new Set(["gratitude", "signal", "reunion"]);

/** Where an event can come up. The others happen everywhere. */
const onlyIn: Partial<Record<StoryKind, readonly Danger[]>> = {
  crate: ["guarded", "dangerous"],
  outpost: ["guarded", "dangerous"],
  drones: ["dangerous"],
  gambler: ["secure", "guarded"],
  race: ["secure", "guarded"],
};

export const storyKinds = Object.keys(storyConfig) as StoryKind[];
export const isStory = (kind: string): kind is StoryKind => Object.hasOwn(storyConfig, kind);
export const storyOf = (kind: StoryKind): Story => storyConfig[kind];

export function pickStory(danger: Danger, random: number): StoryKind {
  const fitting = storyKinds.filter(
    (kind) => !sequels.has(kind) && (onlyIn[kind]?.includes(danger) ?? true),
  );
  return fitting[Math.min(fitting.length - 1, Math.floor(random * fitting.length))]!;
}

export function drawResult(
  results: StoryChoice["results"],
  random: number,
): readonly [id: string, result: StoryResult] {
  const entries = Object.entries(results);
  let rest = random * entries.reduce((sum, [, { weight }]) => sum + weight, 0);
  for (const entry of entries) {
    rest -= entry[1].weight;
    if (rest < 0) return entry;
  }
  return entries.at(-1)!;
}

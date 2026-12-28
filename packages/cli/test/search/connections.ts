import {
  MOST_REMEMBERED,
  REMEMBERED_MS,
  remembering,
  toldOf,
} from "@devbox/daemon/connections/memory.ts";
import type { Memory, Seen } from "@devbox/daemon/connections/memory.ts";
import { packed } from "@devbox/machine/connections.ts";
import type { Connections, Peer } from "@devbox/machine/connections.ts";
import { MAX_FRAME_BYTES } from "@devbox/machine/wire.ts";

import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-02T10:00:00.000Z");
const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const PROJECTS = 5;
const ADDRESSES = 40;
const CROWD = 700;

type Step =
  | {
      readonly do: "look";
      readonly open: readonly number[];
      readonly crowd: readonly [from: number, count: number];
      readonly cut: boolean;
    }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "set"; readonly ms: number }
  | { readonly do: "ask" };

const crowdOf = (random: Random) =>
  random.chance(0.25)
    ? ([random.int(3) * CROWD, 1 + random.int(CROWD)] as const)
    : ([0, 0] as const);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  look: (random) => ({
    do: "look",
    open: Array.from({ length: random.pick([0, 3, 8, 120]) }, () =>
      random.int(PROJECTS * ADDRESSES)
    ),
    crowd: crowdOf(random),
    cut: random.chance(0.1),
  }),
  wait: (random) => ({
    do: "wait",
    ms: random.pick([
      1,
      MINUTE_MS,
      MINUTE_MS,
      HOUR_MS,
      REMEMBERED_MS / 2,
      REMEMBERED_MS - MINUTE_MS,
      REMEMBERED_MS,
      REMEMBERED_MS + 1,
    ]),
  }),
  set: (random) => ({
    do: "set",
    ms: random.pick([-400, -25, -1, 0, 1, 25, 400]) * HOUR_MS,
  }),
  ask: () => ({ do: "ask" }),
};

const DOES = [
  "look",
  "look",
  "look",
  "look",
  "wait",
  "wait",
  "wait",
  "set",
  "ask",
] as const satisfies readonly Step["do"][];

const seenAs = (project: string, address: string, open: number) =>
  ({
    open,
    direction: "out",
    of: { kind: "project", name: project },
    peer: { address },
    port: 443,
  }) satisfies Seen;

const seenIn = ({ crowd: [from, count], open }: Step & { do: "look" }) => [
  ...[...new Set(open)].map((at) =>
    seenAs(`p${at % PROJECTS}`, `192.0.2.${Math.floor(at / PROJECTS)}`, 1)
  ),
  ...Array.from({ length: count }, (_, i) =>
    seenAs("crowd", `2001:db8::${(from + i).toString(16)}`, 2)
  ),
];

const addressIn = (peer: Peer) => ("address" in peer ? peer.address : "");

const nameOf = ({ of, peer }: Pick<Seen, "of" | "peer">) =>
  `${of?.name} ${addressIn(peer)}`;

interface World {
  steady: number;
  ahead: number;
  memory: Memory | null;
  firstAt: number;
  open: ReadonlySet<string>;
  readonly lastAt: Map<string, number>;
  readonly cutAt: number[];
}

const recentIn = (lastAt: ReadonlyMap<string, number>, steady: number) =>
  [...lastAt.values()].filter((at) => steady - at <= REMEMBERED_MS).length;

const isOut = (said: Connections) => {
  const { length } = said.connections;

  return (
    JSON.stringify({
      id: "d-1",
      status: 200,
      body: JSON.stringify(packed(said)),
    }).length > MAX_FRAME_BYTES || length > MOST_REMEMBERED
  );
};

const RULES: readonly (readonly [
  why: string,
  isBroken: (said: Connections, world: World) => boolean,
])[] = [
  ["it told more than an answer has room for", isOut],
  [
    "it told a connection older than 24 hours",
    ({ connections }, { lastAt, steady }) =>
      connections.some(
        (each) =>
          steady - (lastAt.get(nameOf(each)) ?? -Infinity) > REMEMBERED_MS
      ),
  ],
  [
    "it told another time than how long ago it saw one",
    ({ connections }, { ahead, lastAt }) =>
      connections.some(
        (each) =>
          Date.parse(each.lastSeen) !==
          START + ahead + (lastAt.get(nameOf(each)) ?? 0)
      ),
  ],
  [
    "it told of a time before the last 24 hours, or before its first look",
    ({ since }, { ahead, firstAt, steady }) =>
      Date.parse(since) !==
      START + ahead + Math.max(firstAt, steady - REMEMBERED_MS),
  ],
  [
    "it told one as open that was not, or as closed that was open",
    ({ connections }, { open }) =>
      connections.some((each) => each.open > 0 !== open.has(nameOf(each))),
  ],
  [
    "it left out an open one and kept a closed one",
    ({ connections }, { open }) =>
      connections.some((each) => each.open === 0) &&
      connections.filter((each) => each.open > 0).length < open.size,
  ],
  [
    "it left out a newer one and kept an older one",
    ({ connections }, { lastAt, open }) => {
      const told = new Set(connections.map(nameOf));

      const oldest = Math.min(
        ...connections
          .filter((each) => each.open === 0)
          .map((each) => lastAt.get(nameOf(each)) ?? 0)
      );

      return [...lastAt].some(
        ([name, at]) => !told.has(name) && !open.has(name) && at > oldest
      );
    },
  ],
  [
    "it left some out and did not say so",
    ({ connections, cut }, { cutAt, lastAt, steady }) =>
      !cut &&
      (cutAt.some((at) => steady - at <= REMEMBERED_MS) ||
        recentIn(lastAt, steady) > connections.length),
  ],
  [
    "it said it left some out and had not",
    ({ connections, cut }, { cutAt, lastAt, steady }) =>
      cut &&
      connections.length < MOST_REMEMBERED &&
      connections.length === recentIn(lastAt, steady) &&
      cutAt.every((at) => steady - at > REMEMBERED_MS),
  ],
];

const askedOf = (world: World) => {
  if (world.memory === null) {
    return null;
  }

  const said = toldOf(world.memory, {
    steady: world.steady,
    wall: START + world.ahead + world.steady,
  });

  return RULES.find(([, isBroken]) => isBroken(said, world))?.[0] ?? null;
};

const look = (world: World, step: Step & { do: "look" }) => {
  const seen = seenIn(step);
  const { steady } = world;

  world.memory = remembering(
    world.memory,
    { seen, cut: step.cut, unread: [] },
    steady
  );

  world.firstAt = Math.min(world.firstAt, steady);
  world.open = new Set(seen.map(nameOf));

  for (const name of world.open) {
    world.lastAt.set(name, steady);
  }

  if (step.cut) {
    world.cutAt.push(steady);
  }

  return world.memory.entries.length > MOST_REMEMBERED
    ? "it remembered more than its limit"
    : null;
};

const play = (world: World, step: Step) => {
  if (step.do === "look") {
    return look(world, step) ?? askedOf(world);
  }

  if (step.do === "wait") {
    world.steady += step.ms;
  } else if (step.do === "set") {
    world.ahead = step.ms;
  }

  return askedOf(world);
};

/**
 * What devboxd remembers of a machine's connections: never one older than 24 hours nor more than its
 * limit, never a closed one in the place of an open one or an older one in the place of a newer, and
 * always whether some are left out, however the clock people set is moved.
 */
export const connections: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 5 + random.int(30) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  broken: async (steps) => {
    const world: World = {
      steady: 0,
      ahead: 0,
      memory: null,
      firstAt: Infinity,
      open: new Set(),
      lastAt: new Map(),
      cutAt: [],
    };

    return await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(world, step))
    );
  },
};

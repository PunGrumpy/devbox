import type { Host, Machine } from "@/lib/machines";
import type { Talk } from "@/lib/talks";
import { OUTSIDES } from "@/lib/topology";
import type { Fleet } from "@/lib/topology";
import { machineIdOf } from "@/lib/topology-links";
import { keyOf } from "@/lib/topology-plan";
import { guessed } from "@/lib/topology-text";

import {
  firstBroken,
  seeded,
} from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { faultsOf } from "../support/topology-faults";
import { mapOf, pickedOn } from "../support/topology-maps";
import type { Mapped } from "../support/topology-maps";
import { sizeIn, wideFleetIn } from "../support/wide-fleet";
import type { Size } from "../support/wide-fleet";

const LEAST_WIDE = 304;
const MOST_WIDE = 1904;
const MOST_STEPS = 7;
const AT = 1000;

type MapStep =
  | { readonly do: "fleet"; readonly seed: number; readonly size: Size }
  | { readonly do: "width"; readonly width: number }
  | { readonly do: "states"; readonly seed: number }
  | { readonly do: "leaves"; readonly at: number }
  | { readonly do: "fold"; readonly at: number }
  | { readonly do: "pick"; readonly at: number };

const widthIn = (random: Random) =>
  LEAST_WIDE + random.int(MOST_WIDE - LEAST_WIDE + 1);

const stepIn = (random: Random) =>
  random.pick<() => MapStep>([
    () => ({ do: "width", width: widthIn(random) }),
    () => ({ do: "states", seed: random.int(AT) }),
    () => ({ at: random.int(AT), do: "leaves" }),
    () => ({ at: random.int(AT), do: "fold" }),
    () => ({ at: random.int(AT), do: "pick" }),
    () => ({ at: random.int(AT), do: "pick" }),
  ])();

const nthOf = <Each>(all: readonly Each[], at: number) =>
  all[at % Math.max(1, all.length)];

const shakenHost = (random: Random, host: Host) => {
  const services = host.services.map((service) => {
    const isFailed = (service.ports ?? []).length > 0 && random.chance(0.3);

    return isFailed
      ? { ...service, active: "failed", ports: [], sub: "failed" }
      : service;
  });

  const held = new Set(
    host.services.flatMap(({ ports = [], unit }) =>
      services.some((each) => each.unit === unit && each.ports?.length === 0)
        ? ports.map(({ port, protocol }) => `${port} ${protocol}`)
        : []
    )
  );

  return {
    ...host,
    services,
    databases: host.databases?.map((database) => ({
      ...database,
      running: random.chance(0.7),
    })),
    ports: host.ports.filter(
      ({ port, protocol }) => !held.has(`${port} ${protocol}`)
    ),
  } satisfies Host;
};

const shakenMachine = (random: Random, each: Machine) => {
  const isOnline = random.chance(0.7);

  return {
    ...each,
    host: each.host === undefined ? undefined : shakenHost(random, each.host),
    latencyMs: random.int(400),
    state: isOnline ? ("online" as const) : ("offline" as const),
    tailscale:
      each.tailscale === null ? null : { ...each.tailscale, online: isOnline },
  } satisfies Machine;
};

/** `fleet` with other states and numbers, and with everything on it that was on it. */
export const shaken = (random: Random, fleet: Fleet) =>
  ({
    ...fleet,
    machines: fleet.machines.map((each) =>
      each.host === undefined ? each : shakenMachine(random, each)
    ),
    projects: fleet.projects.map((each) => ({
      ...each,
      running: random.chance(0.7),
    })),
  }) satisfies Fleet;

const withoutMachine = (fleet: Fleet, name: string | undefined) =>
  ({
    ...fleet,
    machines: fleet.machines.filter((each) => each.name !== name),
    projects: fleet.projects.filter(({ machine }) => machine !== name),
    tunnels: fleet.tunnels?.filter((tunnel) => tunnel.name !== name),
  }) satisfies Fleet;

const wrongOn = (map: Mapped, width: number) => {
  const [fault] = faultsOf(map.plan, guessed);
  const { hidden, layout } = map.plan;

  const shown = [
    ...[...layout.tiles.keys()].filter((id) => !hidden.has(id)),
    ...[...hidden.values()].flat(),
  ];

  if (fault !== undefined) {
    return fault;
  }

  const isShown = new Set(shown);
  const { blocks, devices, tops, yards } = map.ask.scene;

  const wanted = [
    ...tops,
    ...devices,
    ...blocks.flatMap(({ zones }) => zones.flatMap(({ parts }) => parts)),
    ...yards.flatMap(({ pieces }) => pieces),
  ];

  if (isShown.size !== shown.length) {
    return "something stands on the map twice";
  }

  if (wanted.some(({ id }) => !isShown.has(id))) {
    return "something is not on the map and not in a fold";
  }

  return layout.form === "phone" && layout.width > width
    ? "a phone's map is wider than its page"
    : null;
};

const wrongPick = (map: Mapped, id: string) => {
  const { bright, faults } = pickedOn(map, id);
  const [fault] = faults;

  if (fault !== undefined) {
    return `picked: ${fault}`;
  }

  return bright.unseen > 0 && map.graph.things.get(id)?.kind !== "machine"
    ? "a pick of one thing does not draw all of its own lines"
    : null;
};

const NAMES =
  /(?:machine|service|project|database|domain)\/.*?(?= (?:and|lie|lies|runs|stands|is|does)\b|$)/gu;

/**
 * The map of any fleet keeps its rules, whatever a person does with it and whatever the hub says
 * next: no line through an icon or a name, no two names on each other, no two lines on each other,
 * and every line drawn or told of. A state or a number changes nothing of where things stand.
 */
export const topology = {
  steps: (random) => [
    { do: "fleet", seed: random.int(1_000_000), size: sizeIn(random) },
    { do: "width", width: widthIn(random) },
    ...Array.from({ length: random.int(MOST_STEPS) }, () => stepIn(random)),
  ],

  broken: async (steps) => {
    let fleet: Fleet = { machines: [], projects: [] };
    let talks: readonly Talk[] = [];
    let width = 1144;
    let opened: ReadonlySet<string> = new Set();
    let chosen: readonly string[] | undefined;
    let map = mapOf(fleet);

    const drawn = (before = map.plan) => {
      const { heard } = map;

      map = mapOf(fleet, { before, chosen, heard, opened, talks, width });

      return wrongOn(map, width);
    };

    const picked = (at: number) => {
      const id = nthOf(
        [...map.graph.things.keys(), "internet", ...OUTSIDES],
        at
      );

      const on = map.graph.things.get(id ?? "")?.machine;

      if (id === undefined) {
        return null;
      }

      if (on !== undefined && !map.whole.includes(machineIdOf(on))) {
        chosen = [...map.whole, machineIdOf(on)];
      }

      const wrong = drawn();

      const [fold] =
        [...map.plan.hidden].find(([, ids]) => ids.includes(id)) ?? [];

      if (wrong !== null || fold === undefined) {
        return wrong ?? wrongPick(map, id);
      }

      opened = new Set([...opened, fold]);

      return drawn() ?? wrongPick(map, id);
    };

    const play = (step: MapStep) => {
      switch (step.do) {
        case "fleet": {
          const made = wideFleetIn(seeded(step.seed), step.size);

          ({ fleet, talks } = made);
          [chosen, opened] = [undefined, new Set()];

          return drawn();
        }

        case "width": {
          ({ width } = step);

          return drawn();
        }

        case "states": {
          chosen = map.whole;
          fleet = shaken(seeded(step.seed), fleet);

          const { heard } = map;
          const { ask } = mapOf(fleet, { chosen, heard, opened, talks, width });

          return keyOf(ask) === map.plan.key
            ? null
            : "a state or a number changes the map";
        }

        case "leaves": {
          fleet = withoutMachine(fleet, nthOf(fleet.machines, step.at)?.name);

          return drawn();
        }

        case "fold": {
          const fold = nthOf([...map.plan.hidden.keys()], step.at);

          opened = new Set([...opened, ...(fold === undefined ? [] : [fold])]);

          return drawn();
        }

        case "pick": {
          return picked(step.at);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    const why = await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(step))
    );

    return why?.replaceAll(NAMES, "X") ?? null;
  },
} satisfies Search<MapStep>;

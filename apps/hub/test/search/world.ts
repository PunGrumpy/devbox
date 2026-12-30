import type { Machine } from "@/lib/machines";
import { createCast } from "@/world/engine/cast";
import { sceneOf, walksOf } from "@/world/scene";
import type { Facts } from "@/world/scene";
import type { Town } from "@/world/town/plan";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { factsOf, taskOn } from "../support/facts";
import { wrongAmong } from "../support/few";
import { atWork, thread } from "../support/work";
import type { Thread } from "../support/work";
import type { SKINS } from "../support/worlds";

const STATUSES = ["running", "waiting", "failed", "idle", "unknown"] as const;
const REQUESTS = ["open", "draft", "merged", "closed", null] as const;
const RATIOS = [0.5, 0.9, 1.3, 2.2] as const;
const WAITS = [0.1, 0.4, 1, 3, 9] as const;
const AT = 1000;
const MOST_STEPS = 24;
const FRAME = 1 / 30;
const FURTHEST = 1;
const RESTS = 60;

type WorldStep =
  | {
      readonly at: number;
      readonly do: "pull request";
      readonly state: (typeof REQUESTS)[number];
    }
  | {
      readonly at: number;
      readonly do: "status";
      readonly status: (typeof STATUSES)[number];
    }
  | { readonly at: number; readonly do: "agent goes" }
  | { readonly at: number; readonly do: "machine goes" }
  | { readonly at: number; readonly do: "machine sleeps" }
  | { readonly at: number; readonly do: "takes a task" }
  | { readonly count: number; readonly do: "tasks" }
  | { readonly do: "agent comes"; readonly machine: number }
  | { readonly do: "machine comes" }
  | { readonly do: "turns"; readonly ratio: number }
  | { readonly do: "waits"; readonly seconds: number };

const stepIn = (random: Random) => {
  const at = random.int(AT);

  const waits = () =>
    ({ do: "waits", seconds: random.pick(WAITS) }) satisfies WorldStep;

  const status = () =>
    ({ at, do: "status", status: random.pick(STATUSES) }) satisfies WorldStep;

  return random.pick<() => WorldStep>([
    waits,
    waits,
    waits,
    status,
    status,
    () => ({ at, do: "pull request", state: random.pick(REQUESTS) }),
    () => ({ at, do: "agent goes" }),
    () => ({ do: "agent comes", machine: at }),
    () => ({ do: "agent comes", machine: at }),
    () => ({ at, do: "takes a task" }),
    () => ({ count: random.int(5), do: "tasks" }),
    () => ({ at, do: "machine goes" }),
    () => ({ at, do: "machine sleeps" }),
    () => ({ do: "machine comes" }),
    () => ({ do: "turns", ratio: random.pick(RATIOS) }),
  ])();
};

interface Fleet {
  readonly asleep: readonly string[];
  readonly made: number;
  readonly names: readonly string[];
  readonly tasks: readonly string[];
  readonly threads: readonly (Thread & { readonly machine: string })[];
}

const START: Fleet = {
  asleep: [],
  made: 2,
  names: ["edge-1", "edge-2"],
  tasks: ["Task 1"],
  threads: [],
};

const nthOf = <Each>(all: readonly Each[], at: number) =>
  all[at % Math.max(1, all.length)];

const with1 = (
  fleet: Fleet,
  at: number,
  change: (own: Fleet["threads"][number]) => Partial<Thread>
) => {
  const picked = nthOf(fleet.threads, at);

  return {
    ...fleet,
    threads: fleet.threads.map((own) =>
      own === picked ? { ...own, ...change(own) } : own
    ),
  } satisfies Fleet;
};

const comes = (fleet: Fleet, machine: string | undefined, title: string) => {
  const made = fleet.made + 1;

  return machine === undefined
    ? fleet
    : ({
        ...fleet,
        made,
        threads: [
          ...fleet.threads,
          { ...thread(`t${made}`, { title }), machine },
        ],
      } satisfies Fleet);
};

const after = (fleet: Fleet, step: WorldStep) => {
  switch (step.do) {
    case "agent comes": {
      return comes(
        fleet,
        nthOf(fleet.names, step.machine),
        `Work ${fleet.made}`
      );
    }

    case "agent goes": {
      const gone = nthOf(fleet.threads, step.at);

      return { ...fleet, threads: fleet.threads.filter((own) => own !== gone) };
    }

    case "machine comes": {
      const made = fleet.made + 1;

      return { ...fleet, made, names: [...fleet.names, `edge-${made}`] };
    }

    case "machine goes": {
      const gone = nthOf(fleet.names, step.at);

      return {
        ...fleet,
        names: fleet.names.filter((name) => name !== gone),
        threads: fleet.threads.filter(({ machine }) => machine !== gone),
      };
    }

    case "machine sleeps": {
      const name = nthOf(fleet.names, step.at);

      if (name === undefined) {
        return fleet;
      }

      return {
        ...fleet,
        asleep: fleet.asleep.includes(name)
          ? fleet.asleep.filter((each) => each !== name)
          : [...fleet.asleep, name],
      };
    }

    case "pull request": {
      const { state } = step;

      return with1(fleet, step.at, () => ({
        pullRequest: state === null ? null : { number: 7, state },
        status: "idle",
      }));
    }

    case "status": {
      return with1(fleet, step.at, () => ({ status: step.status }));
    }

    case "takes a task": {
      const task = nthOf(fleet.tasks, step.at);

      return task === undefined
        ? fleet
        : {
            ...comes(fleet, fleet.names[0], task),
            tasks: fleet.tasks.filter((each) => each !== task),
          };
    }

    case "tasks": {
      return {
        ...fleet,
        tasks: Array.from(
          { length: step.count },
          (_, index) => `Task ${index + 1}`
        ),
      };
    }

    case "turns":
    case "waits": {
      return fleet;
    }

    default: {
      return step satisfies never;
    }
  }
};

const machinesOf = ({ asleep, names, threads }: Fleet) =>
  names.map((name) =>
    atWork(
      name,
      threads.filter(({ machine }) => machine === name),
      [],
      { state: asleep.includes(name) ? "offline" : "online" }
    )
  ) satisfies readonly Machine[];

const factsIn = (fleet: Fleet) =>
  factsOf(
    machinesOf(fleet),
    fleet.names.length === 0
      ? []
      : fleet.tasks.map((text) => taskOn(fleet.names[0] ?? "", text, text))
  );

const wordsOf = (words: readonly string[]) => words.toSorted().join("; ");

const watched = (skin: (typeof SKINS)[number][1]) => {
  const cast = createCast(skin.ride);
  let facts: Facts | null = null;
  let layout: Town | null = null;
  let ratio = 1.3;

  const show = (next: Facts) => {
    const scene = sceneOf(next);
    const walks = walksOf(facts?.pieces ?? [], next.pieces);

    layout = skin.plan(scene, ratio, layout);
    cast.show(scene, layout, facts === null ? "cut" : { walks });
    facts = next;
  };

  const step = () => {
    const stood = new Map(
      cast.actors().map(({ here, key, x, z }) => [key, { here, x, z }])
    );

    cast.step(FRAME);

    const jumped = cast.actors().find(({ here, key, x, z }) => {
      const was = stood.get(key);

      return (
        was !== undefined &&
        Math.min(was.here, here) > 0.05 &&
        Math.hypot(x - was.x, z - was.z) > FURTHEST
      );
    });

    return jumped === undefined ? null : "somebody jumped";
  };

  const wait = (seconds: number) => {
    for (let spent = 0; spent < seconds; spent += FRAME) {
      const why = step();

      if (why !== null) {
        return why;
      }
    }

    return null;
  };

  const wrong = () => {
    if (facts === null) {
      return null;
    }

    const { folks, parcels } = sceneOf(facts);
    const actors = cast.actors();

    const lies = [
      ...cast.lying().map(({ parcel }) => parcel),
      ...cast.gone().map(({ parcel }) => parcel),
    ];

    if (cast.isBusy()) {
      return "somebody never comes to rest";
    }

    const [among] = wrongAmong(
      folks,
      actors.map(({ folk }) => folk)
    );

    if (among !== undefined) {
      return `somebody else is in the world than on the page: ${among}`;
    }

    if (
      wordsOf(parcels.map(({ at, key }) => `${key} ${at}`)) !==
      wordsOf(lies.map(({ at, key }) => `${key} ${at}`))
    ) {
      return "other work lies in the world than on the page";
    }

    if (actors.some(({ carry, here }) => carry !== null || here < 1)) {
      return "somebody at rest holds work or is half there";
    }

    const spots = new Set(
      actors.map(({ x, z }) => `${x.toFixed(2)} ${z.toFixed(2)}`)
    );

    return spots.size === actors.length ? null : "two stand on one spot";
  };

  return {
    show,
    wait,
    wrong,
    turn: (next: number) => {
      ratio = next;

      if (facts !== null) {
        show(facts);
      }
    },
  };
};

/**
 * A world while agents and machines come, go and change, at any moment of what somebody still does.
 * Nobody jumps, everybody comes to rest, and then the world has who and what the page has.
 */
export const worldOf = (skin: (typeof SKINS)[number][1]) =>
  ({
    steps: (random) =>
      Array.from({ length: 1 + random.int(MOST_STEPS) }, () => stepIn(random)),
    broken: async (steps) => {
      const world = watched(skin);
      let fleet = START;

      world.show(factsIn(fleet));

      const play = async (step: WorldStep) => {
        fleet = after(fleet, step);

        if (step.do === "turns") {
          world.turn(step.ratio);
        } else if (step.do !== "waits") {
          world.show(factsIn(fleet));
        }

        return await Promise.resolve(
          world.wait(step.do === "waits" ? step.seconds : FRAME)
        );
      };

      return (
        (await firstBroken(steps, play)) ?? world.wait(RESTS) ?? world.wrong()
      );
    },
  }) satisfies Search<WorldStep>;

import { jest } from "bun:test";

import type { FleetRun } from "@/lib/activity";
import type { Run } from "@/lib/machines";
import type { Change } from "@/lib/record";
import { createRecordStore } from "@/lib/record-store";
import { ACTIVITY_SHOWS, happeningsFound, timeline } from "@/lib/timeline";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { machine } from "../support/live-page";
import { change } from "../support/record";
import { alone, inWindow, untilSettled } from "./browser";

const SECOND = 1000;
const START = Date.parse("2026-12-02T10:00:00Z");
const PAGE = 3;
const REST_MS = 16 * SECOND;
const KEPT_MS = 600 * SECOND;
const MACHINES = ["edge-7", "edge-8"] as const;
const ACTIONS = ["update", "apply", "deploy"] as const;

type MachineName = (typeof MACHINES)[number];

type ActivityStep =
  | { readonly do: "answer"; readonly at: number; readonly works: boolean }
  | {
      readonly do: "ask";
      readonly action: (typeof ACTIONS)[number];
      readonly after: number;
      readonly machine: MachineName;
      readonly works: boolean;
    }
  | {
      readonly do: "clock";
      readonly ahead: number;
      readonly machine: MachineName;
    }
  | { readonly do: "forget" }
  | { readonly do: "leave" }
  | { readonly do: "more" }
  | { readonly do: "wait"; readonly ms: number };

interface Waiting {
  readonly before: number | null;
  readonly fail: () => void;
  readonly give: () => void;
}

const runOf = (id: number, what: string, at: number) =>
  ({
    endedAt: null,
    id: `run-${String(id).padStart(4, "0")}`,
    install: null,
    startedAt: new Date(at).toISOString(),
    status: "running",
    tail: [],
    what,
  }) satisfies Run;

const createWorld = () => {
  let record: readonly Change[] = [];
  let waiting: readonly Waiting[] = [];

  const clock = new Map<MachineName, number>();
  const runs = new Map<MachineName, readonly Run[]>();
  const startedBy = new Map<string, number>();

  const pageOf = (before: number | null) => {
    const rows = record
      .filter(({ id }) => before === null || id < before)
      .slice(0, PAGE);

    return {
      next: rows.length < PAGE ? null : (rows.at(-1)?.id ?? null),
      rows,
    };
  };

  const store = createRecordStore(
    async (url) => {
      const said = new URL(url, "https://hub.example.com").searchParams.get(
        "before"
      );

      const before = said === null ? null : Number(said);
      const body = pageOf(before);
      const { promise, reject, resolve } = Promise.withResolvers<Response>();

      waiting = [
        ...waiting,
        {
          fail: () => {
            reject(new TypeError("fetch failed"));
          },
          give: () => {
            resolve(Response.json(body));
          },
          before,
        },
      ];

      return await promise;
    },
    {
      onSignedOut: () => {
        throw new Error("Nobody signed out.");
      },
    }
  );

  const listen = () => {
    store.getState();
  };

  let leave = store.subscribe(listen);

  const answerAll = async () => {
    for (const each of waiting) {
      each.give();
    }

    waiting = [];
    await untilSettled();
  };

  return {
    answerAll,
    startedBy,
    store,
    answer: (at: number, works: boolean) => {
      const one = waiting[at];

      waiting = waiting.filter((each) => each !== one);

      if (works) {
        one?.give();
      } else {
        one?.fail();
      }
    },
    ask: ({
      action,
      after,
      machine: on,
      works,
    }: Extract<ActivityStep, { do: "ask" }>) => {
      const id = (record[0]?.id ?? 0) + 1;

      record = [
        change(id, {
          action,
          at: new Date().toISOString(),
          machine: on,
          outcome: works ? "done" : "refused",
        }),
        ...record,
      ];

      if (works && action !== "deploy") {
        const held = runs.get(on) ?? [];
        const last = Date.parse(held[0]?.startedAt ?? "1970-01-01T00:00:00Z");
        const at = Date.now() + after + (clock.get(on) ?? 0);
        const run = runOf(id, action, Math.max(at, last + SECOND));

        startedBy.set(`${on} ${run.id}`, id);
        runs.set(on, [run, ...held]);
      }
    },
    close: () => {
      leave();
    },
    forget: () => {
      const from = Date.parse(record[PAGE - 1]?.at ?? "") - KEPT_MS;

      if (Number.isNaN(from)) {
        return;
      }

      record = record.filter(({ at }) => Date.parse(at) >= from);

      const kept = new Set(record.map(({ id }) => id));

      for (const [on, held] of runs) {
        runs.set(
          on,
          held.filter(({ id }) => kept.has(startedBy.get(`${on} ${id}`) ?? 0))
        );
      }
    },
    machines: () =>
      MACHINES.map((name) =>
        machine(name, { runs: [...(runs.get(name) ?? [])] })
      ),
    record: () => record,
    reopen: () => {
      leave();
      waiting = [];
      leave = store.subscribe(listen);
    },
    setClock: (on: MachineName, ahead: number) => {
      if (!runs.has(on)) {
        clock.set(on, ahead);
      }
    },
  };
};

type World = ReturnType<typeof createWorld>;

const act = (world: World, step: ActivityStep) => {
  switch (step.do) {
    case "answer": {
      world.answer(step.at, step.works);
      break;
    }

    case "ask": {
      world.ask(step);
      break;
    }

    case "clock": {
      world.setClock(step.machine, step.ahead);
      break;
    }

    case "forget": {
      world.forget();
      break;
    }

    case "leave": {
      world.reopen();
      break;
    }

    case "more": {
      void world.store.more();
      break;
    }

    case "wait": {
      jest.advanceTimersByTime(step.ms);
      break;
    }

    default: {
      step satisfies never;
    }
  }
};

const keyOf = ({ machine: on, run }: FleetRun) => `${on} ${run.id}`;

const brokenRows = ({ record, store }: World) => {
  const { rows } = store.getState();
  const [first] = rows ?? [];
  const last = rows?.at(-1);

  if (rows === null || first === undefined || last === undefined) {
    return null;
  }

  if (rows.some(({ id }, at) => at > 0 && id !== (rows[at - 1]?.id ?? 0) - 1)) {
    return "a change is missing from between two, or shows twice";
  }

  const oldest = record().at(-1)?.id ?? 0;

  return store.getState().next === null && last.id > oldest
    ? "the page offers no older changes, and the hub has some"
    : null;
};

const brokenTimeline = ({ machines, startedBy, store }: World) => {
  const { next, rows } = store.getState();
  const changes = rows ?? [];
  const now = machines();

  const runs = now.flatMap(({ name, runs: ran }) =>
    (ran ?? []).map((run) => keyOf({ machine: name, run }))
  );

  for (const show of ACTIVITY_SHOWS) {
    const all = timeline({
      hasOlder: next !== null,
      machines: now,
      changes,
      show,
    });

    const shown = all.flatMap(({ ran }) => (ran === null ? [] : [keyOf(ran)]));

    if (new Set(shown).size !== shown.length) {
      return "a run shows twice";
    }

    if (all.filter((each) => each.change !== null).length !== changes.length) {
      return "a change is lost, or shows twice";
    }

    if ((next === null || show !== "all") && shown.length !== runs.length) {
      return "a run that a machine reports does not show";
    }

    if (happeningsFound(all, "all", "").length !== all.length) {
      return "a search for nothing leaves something out";
    }

    for (const { change: asked, ran } of all) {
      if (
        asked !== null &&
        ran !== null &&
        startedBy.get(keyOf(ran)) !== asked.id
      ) {
        return "a change shows how the run of another one went";
      }
    }
  }

  return null;
};

const broken = (world: World) => brokenRows(world) ?? brokenTimeline(world);

const rest = async (world: World) => {
  await world.answerAll();
  jest.advanceTimersByTime(REST_MS);
  await world.answerAll();

  const { length } = world.record();

  const why = await firstBroken([...world.record(), null], async () => {
    void world.store.more();
    await world.answerAll();

    return broken(world);
  });

  if (why !== null) {
    return why;
  }

  const { next, rows } = world.store.getState();

  if (next !== null) {
    return "Show older never comes to an end";
  }

  if ((rows?.length ?? 0) < length) {
    return "the page never comes to show every change";
  }

  const [first] = rows ?? [];

  return first?.id === world.record()[0]?.id
    ? null
    : "a page left open never shows the newest change";
};

const stepOf = (random: Random) =>
  random.pick<() => ActivityStep>([
    () => ({
      action: random.pick(ACTIONS),
      after: random.int(5) * SECOND,
      do: "ask",
      machine: random.pick(MACHINES),
      works: random.chance(0.8),
    }),
    () => ({
      action: "update",
      after: random.int(5) * SECOND,
      do: "ask",
      machine: "edge-7",
      works: true,
    }),
    () => ({ at: random.int(3), do: "answer", works: random.chance(0.8) }),
    () => ({ at: 0, do: "answer", works: true }),
    () => ({ do: "more" }),
    () => ({ do: "forget" }),
    () => ({ do: "leave" }),
    () => ({
      do: "wait",
      ms: random.pick([6, 16, 40, 100, 400]) * SECOND,
    }),
  ])();

/**
 * What the Activity page tells, while people ask machines for things, their runs come on clocks that
 * are off, and the record's pages come late, in any order or not at all. Every change and every run
 * shows once, a run is on the row of the change that started it, no change is missing between two, and
 * Show older comes to an end.
 */
export const activity: Search<ActivityStep> = {
  broken: async (steps) =>
    await alone(async () => {
      await inWindow();
      jest.useFakeTimers({ now: START });

      const world = createWorld();

      try {
        const why = await firstBroken(steps, async (step) => {
          act(world, step);
          await untilSettled();

          return broken(world);
        });

        return why ?? (await rest(world));
      } finally {
        world.close();
        jest.useRealTimers();
      }
    }),
  steps: (random) => [
    ...MACHINES.map(
      (on) =>
        ({
          ahead: random.pick([-90, -30, 0, 0, 0, 30, 90]) * SECOND,
          do: "clock",
          machine: on,
        }) as const
    ),
    ...Array.from({ length: 3 + random.int(18) }, () => stepOf(random)),
  ],
};

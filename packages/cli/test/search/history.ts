import { isDeepStrictEqual } from "node:util";

import type { Report } from "@devbox/machine/fleet.ts";
import type { MachineState } from "@devbox/machine/snapshot.ts";

import { MONTH_LIMIT } from "../../src/hub/month.ts";
import type { Outage } from "../../src/hub/outages.ts";
import { forget, served, servedMonth, tick } from "../../src/hub/sample.ts";
import type { Attachment } from "../../src/hub/sample.ts";
import type { UsageNotice } from "../../src/hub/usage.ts";
import type { Notice } from "../../src/hub/watch.ts";
import { memoryKv } from "../support/kv.ts";
import { nextSaid } from "./said.ts";
import type { Said } from "./said.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const MINUTE_MS = 60_000;
const HOUR = 60;
const DAY = 24 * HOUR;
const PERCENT = 100;
const START = Date.parse("2026-12-02T10:50:00.000Z") / MINUTE_MS;
const MACHINES = 3;

const READINGS = ["load", "disk"] as const;

type Reading = (typeof READINGS)[number];

const PERCENTS = {
  load: [0, 30, 95, 96, 100, 101, 250],
  disk: [0, 60, 74, 75, 79, 80, 89, 90, 94, 95, 100],
} as const satisfies Record<Reading, readonly number[]>;

const CHANGES = ["power", "t3", "reinstall", "respell", "leave"] as const;

type Change = (typeof CHANGES)[number];

type Step =
  | {
      readonly do: "check";
      readonly times: number;
      readonly lateMs: number;
      readonly twice: boolean;
    }
  | { readonly do: "miss"; readonly minutes: number }
  | { readonly do: "flap"; readonly at: number; readonly times: number }
  | {
      readonly do: "use";
      readonly at: number;
      readonly reading: Reading;
      readonly percents: readonly number[];
    }
  | { readonly do: Change; readonly at: number };

const KINDS = [
  "check",
  "check",
  "check",
  "check",
  "miss",
  "flap",
  "use",
  "use",
  "power",
  ...CHANGES,
] as const satisfies readonly Step["do"][];

const machineOf = (random: Random) => random.int(MACHINES);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  check: (random) => ({
    do: "check",
    times: random.pick([1, 1, 2, 3, 16, 31, 70]),
    lateMs: random.pick([0, 0, 40, MINUTE_MS - 1]),
    twice: random.chance(0.2),
  }),
  miss: (random) => ({
    do: "miss",
    minutes: random.pick([1, 9, 29, 61, 600, DAY - 2, DAY, 4000]),
  }),
  flap: (random) => ({
    do: "flap",
    at: machineOf(random),
    times: 2 + random.int(6),
  }),
  use: (random) => {
    const reading = random.pick(READINGS);
    const percents: readonly [number, ...number[]] = PERCENTS[reading];

    return {
      reading,
      do: "use",
      at: machineOf(random),
      percents: Array.from({ length: 1 + random.int(3) }, () =>
        random.pick(percents)
      ),
    };
  },
  power: (random) => ({ do: "power", at: machineOf(random) }),
  t3: (random) => ({ do: "t3", at: machineOf(random) }),
  reinstall: (random) => ({ do: "reinstall", at: machineOf(random) }),
  respell: (random) => ({ do: "respell", at: machineOf(random) }),
  leave: (random) => ({ do: "leave", at: machineOf(random) }),
};

interface Machine {
  readonly at: number;
  name: string;
  joined: boolean;
  heardAs: string | null;
  up: boolean;
  t3: boolean;
  installs: number;
  readonly percents: Record<Reading, readonly number[]>;
}

const labelOf = (at: number) => `edge-${at}`;

const newMachine = (at: number) => {
  const machine: Machine = {
    at,
    name: labelOf(at),
    joined: true,
    heardAs: null,
    up: true,
    t3: at === 0,
    installs: 0,
    percents: { load: [10], disk: [20] },
  };

  return machine;
};

const environmentOf = (at: number, install: number) => `env-${at}-${install}`;

const isReporting = ({ joined, up }: Machine) => joined && up;

const oldLinksOf = ({ at, installs }: Machine) =>
  Array.from({ length: installs }, (_, install) => ({
    environmentId: environmentOf(at, install),
    label: labelOf(at),
    urls: [],
    access: "full",
    expiresAt: "",
    status: "unreachable",
  }));

const linksOn = (machine: Machine, machines: readonly Machine[]) =>
  machines.flatMap((other) => (other === machine ? [] : oldLinksOf(other)));

const percentOf = ({ percents }: Machine, reading: Reading, turn: number) =>
  percents[reading][turn % percents[reading].length] ?? 0;

const reportOf = (
  machine: Machine,
  machines: readonly Machine[],
  turn: number
) =>
  ({
    name: machine.name,
    kind: "computer",
    trusts: [],
    platform: "linux",
    links: linksOn(machine, machines),
    tailnet: null,
    vitals: {
      load: percentOf(machine, "load", turn) / PERCENT,
      memory: { used: 1, total: 4 },
      disk: { used: percentOf(machine, "disk", turn), total: PERCENT },
      cpu: null,
      network: null,
    },
    t3: machine.t3
      ? {
          environmentId: environmentOf(machine.at, machine.installs),
          label: machine.name,
          version: null,
          url: null,
          latencyMs: 3,
        }
      : null,
  }) satisfies Report;

interface Found extends Readonly<Record<Reading, number | null>> {
  readonly name: string;
  readonly state: MachineState;
}

const offline = (name: string) =>
  ({ name, state: "offline", load: null, disk: null }) satisfies Found;

const keyOf = (name: string) => name.toLowerCase();

const foundOn = (machines: readonly Machine[], turn: number) => {
  const reporting = machines.filter(isReporting);

  const quiet = machines.flatMap(({ heardAs, joined, up }) =>
    joined && !up && heardAs !== null ? [offline(heardAs)] : []
  );

  const linked = reporting.flatMap((machine) =>
    linksOn(machine, machines).map(({ label }) => offline(label))
  );

  const up = reporting.map(
    (machine) =>
      ({
        name: machine.name,
        state: machine.t3 ? "t3" : "online",
        load: percentOf(machine, "load", turn),
        disk: percentOf(machine, "disk", turn),
      }) satisfies Found
  );

  return new Map<string, Found>(
    [...linked, ...quiet, ...up].map((found) => [keyOf(found.name), found])
  );
};

const RULES = {
  disk: { hold: 2, lines: [80, 95] },
  load: { hold: 15, lines: [101] },
} as const satisfies Record<
  Reading,
  { readonly hold: number; readonly lines: readonly number[] }
>;

const LEAVES_UNDER = 5;

const hasHeld = (
  run: readonly number[],
  checks: number,
  is: (percent: number) => boolean
) => run.length >= checks && run.slice(-checks).every(is);

const heldLevel = (reading: Reading, run: readonly number[]) => {
  const { hold } = RULES[reading];
  const lines: readonly number[] = RULES[reading].lines;
  const newest = run.at(-1) ?? 0;

  return lines.filter((line, i) => {
    const waits = newest >= (lines[i + 1] ?? Infinity);

    return hasHeld(run, waits ? hold + 1 : hold, (percent) => percent >= line);
  }).length;
};

const hasLeft = (reading: Reading, run: readonly number[], level: number) => {
  const line = RULES[reading].lines[level - 1] ?? 0;

  return hasHeld(
    run,
    RULES[reading].hold,
    (percent) => percent < line - LEAVES_UNDER
  );
};

const levelTold = (reading: Reading, { to }: UsageNotice) =>
  ({ ok: 0, warning: 1, high: RULES[reading].lines.length })[to];

/** What the hub should have said of a reading, and the level that leaves said. */
export const usageSaid = (
  reading: Reading,
  run: readonly number[],
  before: number,
  notice: UsageNotice | undefined
) => {
  const isBack = before > 0 && hasLeft(reading, run, 1);

  if (notice === undefined) {
    return {
      level: before > 1 && hasLeft(reading, run, before) ? before - 1 : before,
      why:
        isBack || heldLevel(reading, run) > before
          ? `did not say the ${reading} ${isBack ? "is back" : "held at its line"}`
          : null,
    };
  }

  const level = levelTold(reading, notice);
  const line = RULES[reading].lines[level - 1] ?? 0;

  const held = hasHeld(run, RULES[reading].hold, (percent) => percent >= line);

  return {
    level,
    why: (level === 0 ? isBack : level > before && held)
      ? null
      : `said the ${reading} with nothing new to say`,
  };
};

interface Remembered {
  readonly found: Map<number, Found>;
  readonly ended: { readonly since: number; readonly until: number }[];
  said: Said | null;
  readonly levels: Record<Reading, number>;
  readonly runs: Record<Reading, number[]>;
}

const nothing = () => {
  const remembered: Remembered = {
    found: new Map(),
    ended: [],
    said: null,
    levels: { load: 0, disk: 0 },
    runs: { load: [], disk: [] },
  };

  return remembered;
};

const usageBroken = (
  kept: Remembered,
  found: Found,
  notices: readonly UsageNotice[]
) => {
  const why = READINGS.map((reading) => {
    const said = notices.filter((notice) => notice.reading === reading);
    const percent = found[reading];

    if (percent === null) {
      kept.runs[reading] = [];
    } else {
      kept.runs[reading].push(percent);
    }

    const next = usageSaid(
      reading,
      kept.runs[reading],
      kept.levels[reading],
      said[0]
    );

    kept.levels[reading] = next.level;

    return said.length > 1
      ? `said the ${reading} twice in one check`
      : next.why;
  });

  return why.find((each) => each !== null) ?? null;
};

const iso = (ms: number) => new Date(ms).toISOString();

const wordsOf = (notice: Notice) => {
  if (notice.kind === "change") {
    return [`${keyOf(notice.machine)} ${notice.from} to ${notice.to}`];
  }

  return notice.kind === "reminder"
    ? [`${keyOf(notice.machine)} offline since ${notice.since}`]
    : [];
};

const newsOf = (key: string, kept: Remembered, found: Found, at: number) => {
  const { news, said } = nextSaid(kept.said, found.state, at);
  kept.said = said;

  if (news === null) {
    return [];
  }

  if (news.kind === "reminder") {
    return [`${key} offline since ${iso(news.since)}`];
  }

  if (news.ended !== null) {
    kept.ended.push({ since: news.ended, until: at });
  }

  return [`${key} ${news.from} to ${news.to}`];
};

const fromFirst = (rows: readonly (number | null)[] = []) => {
  const first = rows.findIndex((row) => row !== null);

  return first === -1 ? [] : rows.slice(first);
};

const hoursOf = (
  found: ReadonlyMap<number, Found>,
  reading: Reading,
  newest: number
) => {
  const byHour = Map.groupBy(
    [...found].flatMap(([minute, { [reading]: percent }]) =>
      percent === null ? [] : [{ minute, percent }]
    ),
    ({ minute }) => Math.floor(minute / HOUR)
  );

  const rows = Array.from({ length: MONTH_LIMIT }, (_, i) =>
    byHour
      .get(Math.floor(newest / HOUR) - MONTH_LIMIT + 1 + i)
      ?.map(({ percent }) => percent)
  );

  return {
    average: rows.map((row) =>
      row === undefined
        ? null
        : Math.round(row.reduce((sum, each) => sum + each, 0) / row.length)
    ),
    peak: rows.map((row) => (row === undefined ? null : Math.max(...row))),
  };
};

const CODE = { t3: "2", online: "1", offline: "0" } as const satisfies Record<
  MachineState,
  string
>;

const chartsBroken = (
  { found }: Remembered,
  name: string,
  shown: Pick<ReturnType<typeof served>, "history">,
  month: ReturnType<typeof servedMonth>,
  { from, newest }: { readonly from: number; readonly newest: number }
) => {
  const states: Readonly<Record<string, string>> = shown.history.states;
  const start = Math.max(from, newest - DAY + 1);

  const day = Array.from({ length: newest - start + 1 }, (_, i) =>
    found.get(start + i)
  );

  const drawn = day
    .map((each) => (each === undefined ? " " : CODE[each.state]))
    .join("");

  if (states[name]?.trimStart() !== drawn.trimStart()) {
    return "the day is not what the checks found";
  }

  const vitals: Readonly<
    Record<string, Readonly<Record<Reading, readonly (number | null)[]>>>
  > = shown.history.vitals;

  const wrong = READINGS.find((reading) => {
    const hours = hoursOf(found, reading, newest);
    const rows = month.vitals[name]?.[reading];

    return !(
      isDeepStrictEqual(
        fromFirst(vitals[name]?.[reading]),
        fromFirst(day.map((each) => each?.[reading] ?? null))
      ) &&
      isDeepStrictEqual(fromFirst(rows?.average), fromFirst(hours.average)) &&
      isDeepStrictEqual(fromFirst(rows?.peak), fromFirst(hours.peak))
    );
  });

  return wrong === undefined
    ? null
    : `the ${wrong} of the day or the month is not what the checks found`;
};

const outagesOf = (
  key: string,
  { ended, said }: Remembered,
  newest: number
) => [
  ...ended
    .filter(({ until }) => until >= (newest - 30 * DAY) * MINUTE_MS)
    .map(({ since, until }) => `${key} ${iso(since)} ${iso(until)}`),
  ...(said === null || said.since === null
    ? []
    : [`${key} ${iso(said.since)} open`]),
];

const outageWords = ({ machine, since, until }: Outage) =>
  `${keyOf(machine)} ${since} ${until ?? "open"}`;

const swapCase = (name: string) =>
  name === keyOf(name) ? name.toUpperCase() : keyOf(name);

/**
 * What the hub on Cloudflare keeps and says of its machines is what its checks found: each check
 * once in the day and in its hour, a change that held for two checks once, one outage from when a
 * machine was said to be offline until it was said to be back, and a disk or load that held at its
 * line once. It holds whatever checks were missed or ran twice, however a machine flaps, and when
 * its T3 Code is set up again, its name changes case, or it leaves and joins again.
 */
export const history: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 4 + random.int(16) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),

  broken: async (steps) => {
    const kv = memoryKv();

    const machines = Array.from({ length: MACHINES }, (_, at) =>
      newMachine(at)
    );

    const memory = new Map<string, Remembered>();
    const day = { from: START, newest: START - 1 };
    let minute = START;
    let turn = 0;

    const attachments = (receivedAt: number) =>
      machines.filter(isReporting).map(
        (machine) =>
          ({
            name: machine.name,
            latest: { receivedAt, report: reportOf(machine, machines, turn) },
          }) satisfies Attachment
      );

    const startDayAgain = () => {
      day.from = minute;

      for (const [key, kept] of memory) {
        memory.set(key, {
          ...nothing(),
          found: kept.found,
          ended: kept.ended,
        });
      }
    };

    const saidBroken = (
      now: number,
      found: ReadonlyMap<string, Found>,
      notices: readonly Notice[]
    ) => {
      const news: string[] = [];

      for (const [key, each] of found) {
        const kept = memory.get(key) ?? nothing();
        memory.set(key, kept);
        kept.found.set(minute, each);
        news.push(...newsOf(key, kept, each, now));

        const why = usageBroken(
          kept,
          each,
          notices.flatMap((notice) =>
            notice.kind === "usage" && keyOf(notice.machine) === key
              ? [notice]
              : []
          )
        );

        if (why !== null) {
          return why;
        }
      }

      for (const [key, kept] of memory) {
        if (!found.has(key) && kept.said !== null) {
          kept.said = { ...kept.said, last: null };
        }
      }

      return isDeepStrictEqual(
        notices.flatMap(wordsOf).toSorted(),
        news.toSorted()
      )
        ? null
        : "a change that held was not said once";
    };

    const servedBroken = (now: number, found: ReadonlyMap<string, Found>) => {
      const shown = served(kv, attachments(now), now);
      const month = servedMonth(kv, now);
      const outages: string[] = [];

      for (const [key, { name }] of found) {
        const kept = memory.get(key) ?? nothing();
        const why = chartsBroken(kept, name, shown, month, day);
        outages.push(...outagesOf(key, kept, minute));

        if (why !== null) {
          return why;
        }
      }

      return isDeepStrictEqual(
        shown.outages.map(outageWords).toSorted(),
        outages.toSorted()
      )
        ? null
        : "the outages are not the times a machine was said to be offline";
    };

    const check = (lateMs: number, twice: boolean) => {
      const now = minute * MINUTE_MS + lateMs;

      if (minute - day.newest > DAY) {
        startDayAgain();
      }

      day.newest = minute;

      for (const machine of machines.filter(isReporting)) {
        machine.heardAs = machine.name;
      }

      const found = foundOn(machines, turn);
      const notices = tick(kv, attachments(now), now);

      if (twice) {
        notices.push(...tick(kv, attachments(now), now));
      }

      const why = saidBroken(now, found, notices) ?? servedBroken(now, found);
      minute += 1;
      turn += 1;

      return why;
    };

    const checks: (times: number, one: () => string | null) => string | null = (
      times,
      one
    ) => (times === 0 ? null : (one() ?? checks(times - 1, one)));

    const leave = (machine: Machine) => {
      if (!machine.joined) {
        machine.joined = true;

        return null;
      }

      forget(kv, machine.name);
      memory.delete(keyOf(machine.name));
      machine.joined = false;
      machine.heardAs = null;

      return keyOf(kv.get("saved") ?? "").includes(`"${keyOf(machine.name)}"`)
        ? "kept something of a machine it forgot"
        : null;
    };

    const change = (
      machine: Machine,
      step: Exclude<Step, { readonly do: "check" | "miss" }>
    ) => {
      switch (step.do) {
        case "flap": {
          return checks(step.times, () => {
            machine.up = !machine.up;

            return check(0, false);
          });
        }

        case "use": {
          machine.percents[step.reading] = step.percents;

          return null;
        }

        case "power": {
          machine.up = !machine.up;

          return null;
        }

        case "t3": {
          machine.t3 = !machine.t3;

          return null;
        }

        case "reinstall": {
          machine.installs += 1;

          return null;
        }

        case "respell": {
          machine.name = swapCase(machine.name);

          return null;
        }

        case "leave": {
          return leave(machine);
        }

        default: {
          return step satisfies never;
        }
      }
    };

    const play = (step: Step) => {
      if (step.do === "check") {
        return checks(step.times, () => check(step.lateMs, step.twice));
      }

      if (step.do === "miss") {
        minute += step.minutes;

        return null;
      }

      const machine = machines[step.at];

      return machine === undefined ? null : change(machine, step);
    };

    return await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(step))
    );
  },
};

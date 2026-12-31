import { isSameThing, SETUP_WAIT_MS } from "@devbox/machine/setup.ts";
import type { ThingId } from "@devbox/machine/setup.ts";
import type { Run } from "@devbox/machine/vitals.ts";
import { constVoid } from "effect/Function";

import type { Role } from "../../src/hub/roles.ts";
import type { NamedEdit } from "../../src/hub/setup-edit.ts";
import {
  DAY,
  givingHub,
  MINUTE,
  OWNERS,
  SETUP,
} from "../support/giving-hub.ts";
import type { Owner, Signed } from "../support/giving-hub.ts";
import { thing } from "../support/setups.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const MACHINES = ["mini", "laptop", "desk"] as const;
const WITH_T3 = ["laptop"];

type Name = (typeof MACHINES)[number];

const THINGS = [
  { kind: "agent", id: "codex" },
  { kind: "tool", id: "go" },
  { kind: "tool", id: "jq" },
  { kind: "account", id: "claudeAgent:claude_work" },
] as const satisfies readonly ThingId[];

const TAILS = {
  nothing: ["Error: no release of it fits this machine"],
  restarts: [
    "Error: this run restarts T3 Code. There is no terminal to ask on, so T3 Code runs on as it was",
  ],
};

type Step =
  | {
      readonly do: "press";
      readonly on: readonly Name[];
      readonly things: readonly number[];
      readonly by: Owner;
      readonly restart: boolean;
    }
  | { readonly do: "take back"; readonly row: number; readonly by: Owner }
  | { readonly do: "role"; readonly of: Owner; readonly to: Role }
  | { readonly do: "off"; readonly name: Name }
  | { readonly do: "on"; readonly name: Name }
  | { readonly do: "report"; readonly name: Name; readonly times: number }
  | {
      readonly do: "answers";
      readonly name: Name;
      readonly how: "answers" | "hides its answer" | "holds" | "refuses";
    }
  | { readonly do: "take"; readonly name: Name }
  | { readonly do: "works"; readonly name: Name }
  | {
      readonly do: "finish";
      readonly name: Name;
      readonly gets: "all" | "nothing" | "restarts" | "some";
    }
  | { readonly do: "hub starts again" }
  | { readonly do: "drop"; readonly thing: number }
  | { readonly do: "add"; readonly thing: number }
  | { readonly do: "not here"; readonly name: Name; readonly thing: number }
  | { readonly do: "here"; readonly name: Name; readonly thing: number }
  | { readonly do: "leave"; readonly name: Name }
  | { readonly do: "join"; readonly name: Name }
  | { readonly do: "allows"; readonly name: Name; readonly is: boolean }
  | { readonly do: "trusts"; readonly name: Name; readonly is: boolean }
  | { readonly do: "wait"; readonly ms: number };

const nameOf = (random: Random) => random.pick(MACHINES);
const thingOf = (random: Random) => random.int(THINGS.length);

const some = <T>(random: Random, all: readonly T[]) =>
  all.filter(() => random.chance(0.6));

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  press: (random) => ({
    do: "press",
    on: some(random, MACHINES),
    things: some(random, [...THINGS.keys()]),
    by: random.pick(OWNERS),
    restart: random.chance(0.3),
  }),
  "take back": (random) => ({
    do: "take back",
    row: random.int(4),
    by: random.pick(OWNERS),
  }),
  role: (random) => ({
    do: "role",
    of: random.pick(OWNERS),
    to: random.pick(["owner", "owner", "member", "viewer"]),
  }),
  off: (random) => ({ do: "off", name: nameOf(random) }),
  on: (random) => ({ do: "on", name: nameOf(random) }),
  report: (random) => ({
    do: "report",
    name: nameOf(random),
    times: random.pick([1, 1, 2, 3]),
  }),
  answers: (random) => ({
    do: "answers",
    name: nameOf(random),
    how: random.pick([
      "answers",
      "answers",
      "holds",
      "hides its answer",
      "refuses",
    ]),
  }),
  take: (random) => ({ do: "take", name: nameOf(random) }),
  works: (random) => ({ do: "works", name: nameOf(random) }),
  finish: (random) => ({
    do: "finish",
    name: nameOf(random),
    gets: random.pick(["all", "all", "some", "nothing", "restarts"]),
  }),
  "hub starts again": () => ({ do: "hub starts again" }),
  drop: (random) => ({ do: "drop", thing: thingOf(random) }),
  add: (random) => ({ do: "add", thing: thingOf(random) }),
  "not here": (random) => ({
    do: "not here",
    name: nameOf(random),
    thing: thingOf(random),
  }),
  here: (random) => ({
    do: "here",
    name: nameOf(random),
    thing: thingOf(random),
  }),
  leave: (random) => ({ do: "leave", name: nameOf(random) }),
  join: (random) => ({ do: "join", name: nameOf(random) }),
  allows: (random) => ({
    do: "allows",
    name: nameOf(random),
    is: random.chance(0.6),
  }),
  trusts: (random) => ({
    do: "trusts",
    name: nameOf(random),
    is: random.chance(0.6),
  }),
  wait: (random) => ({
    do: "wait",
    ms: random.pick([1000, 30_000, 3 * MINUTE, DAY, 7 * DAY, 15 * DAY]),
  }),
};

const DOES = [
  "press",
  "press",
  "press",
  "press",
  "report",
  "report",
  "report",
  "report",
  "report",
  "finish",
  "finish",
  "finish",
  "take",
  "take",
  "take",
  "works",
  "wait",
  "wait",
  "wait",
  "off",
  "on",
  "on",
  "answers",
  "take back",
  "role",
  "role",
  "hub starts again",
  "hub starts again",
  "drop",
  "add",
  "not here",
  "here",
  "leave",
  "join",
  "allows",
  "trusts",
] as const satisfies readonly Step["do"][];

interface Press {
  readonly machine: string;
  readonly thing: ThingId;
  readonly by: Owner;
  readonly at: number;
  /** Whether it agreed to a restart and the page still waits for its answer. */
  agreed: boolean;
}

const ROUND = [
  ...MACHINES.map((name) => ({ do: "report" as const, name, times: 1 })),
  ...MACHINES.map((name) => ({
    do: "finish" as const,
    name,
    gets: "all" as const,
  })),
  ...MACHINES.map((name) => ({ do: "report" as const, name, times: 1 })),
  { do: "wait", ms: MINUTE },
] satisfies readonly Step[];

const ROUNDS = Array.from({ length: 8 }, () => ROUND).flat();

const isAtWork = (runs: readonly Run[]) =>
  runs.some(({ status }) => status === "running");

const has = (things: readonly ThingId[], one: ThingId) =>
  things.some((each) => isSameThing(each, one));

const play = async (steps: readonly Step[]) => {
  let presses: readonly Press[] = [];
  let why: string | null = null;
  const owners = new Set<Owner>(OWNERS);
  const signatures: string[] = [];
  const takes = new Map<string, boolean>();

  const wrongIn = ({ machine, restart, things }: Signed) => {
    const box = hub.box(machine);
    const now = hub.now();
    const setup = hub.setup();

    const isMember = setup.machines.some(({ name }) => name === machine);
    const listed = setup.things.filter(({ state }) => state === "in");
    const kept = setup.keeps.filter((keep) => keep.machine === machine);

    if (takes.get(machine) !== true) {
      return "a machine was sent something though it said that it takes nothing now";
    }

    for (const each of things) {
      const asked = presses.filter(
        (press) => press.machine === machine && isSameThing(press.thing, each)
      );

      const live = asked.filter(({ at }) => now < at + SETUP_WAIT_MS);

      if (asked.length === 0) {
        return "a machine was sent what nobody pressed for";
      }

      if (live.length === 0) {
        return "a row outlived its day";
      }

      if (!live.some(({ by }) => owners.has(by))) {
        return "a machine was sent what no owner pressed for";
      }

      if (restart && !live.some(({ agreed }) => agreed)) {
        return "a row that waited asked for a restart";
      }

      if (
        !restart &&
        box.hasT3 &&
        each.kind === "agent" &&
        !has(box.has, each)
      ) {
        return "a row that waited sent what restarts T3 Code";
      }

      if (!isMember || !has(listed, each)) {
        return "a machine was sent what its setup does not have";
      }

      if (has(kept, each)) {
        return "a machine was sent what is not wanted there";
      }

      if (has(box.runningFor, each) || has(got.get(machine) ?? [], each)) {
        return "a machine was sent one thing twice";
      }
    }

    return null;
  };

  const got = new Map<string, readonly ThingId[]>();

  const hub = givingHub(MACHINES, THINGS, {
    t3: WITH_T3,
    onSigned: (signed) => {
      signatures.push(signed.signature);
      why ??= wrongIn(signed);
    },
  });

  const edit = (change: NamedEdit) => {
    hub.edit(change);
  };

  const press = ({
    by,
    on,
    restart,
    things,
  }: Extract<Step, { do: "press" }>) => {
    const wanted = THINGS.filter((_, i) => things.includes(i));

    if (on.length === 0 || wanted.length === 0) {
      return;
    }

    const made = on.flatMap((machine) =>
      wanted.map((each) => ({
        by,
        machine,
        agreed: restart,
        at: hub.now(),
        thing: each,
      }))
    );

    presses = [...presses, ...made];

    void hub.press(on, wanted, { by, restart }).then(({ status }) => {
      for (const each of made) {
        each.agreed = false;
      }

      if (status >= 400) {
        presses = presses.filter((each) => !made.some((one) => one === each));
      }
    }, constVoid);
  };

  const takeBack = async ({ by, row }: Extract<Step, { do: "take back" }>) => {
    const waiting = hub.rows().filter(({ things }) => things.length > 0);
    const found = waiting[row];

    if (found === undefined) {
      return;
    }

    const { status } = await hub.ask(
      { ask: "cancel-wait", id: SETUP, wait: found.id },
      by
    );

    if (status === 200) {
      presses = presses.filter(
        ({ machine, thing: each }) =>
          machine !== found.machine || !has(found.things, each)
      );
    }
  };

  const finish = ({ gets, name }: Extract<Step, { do: "finish" }>) => {
    const { runningFor } = hub.box(name);

    const arrives = {
      all: runningFor,
      some: runningFor.slice(1),
      nothing: [],
      restarts: [],
    }[gets];

    got.set(name, [...(got.get(name) ?? []), ...arrives]);
    hub.finish(name, {
      gets: arrives,
      tail: gets === "all" ? [] : TAILS[gets === "restarts" ? gets : "nothing"],
    });
  };

  const keep = (name: Name, one: ThingId, isKept: boolean) => {
    edit({ keep: [{ ...one, machine: name, want: isKept ? "not" : null }] });
  };

  const does: Readonly<{
    [Do in Step["do"]]: (
      step: Extract<Step, { readonly do: Do }>
    ) => Promise<void> | void;
  }> = {
    press,
    finish,
    "take back": takeBack,
    role: ({ of, to }) => {
      if (hub.role(of, to)) {
        owners[to === "owner" ? "add" : "delete"](of);
      }
    },
    off: ({ name }) => {
      hub.turnOff(name);
    },
    on: ({ name }) => {
      hub.turnOn(name);
    },
    report: ({ name, times }) => {
      const { isAllowed, isTrusting, runs } = hub.box(name);
      takes.set(name, isAllowed && isTrusting && !isAtWork(runs));

      for (let i = 0; i < times; i += 1) {
        void hub.report(name);
      }
    },
    answers: ({ how, name }) => {
      hub.box(name).does = how;
    },
    take: async ({ name }) => {
      await hub.take(name);
    },
    works: ({ name }) => {
      const box = hub.box(name);

      if (!isAtWork(box.runs)) {
        box.runs = [
          {
            id: `20261201T080000000Z-f${box.runs.length.toString(16).padStart(5, "0")}`,
            what: "apply",
            status: "running",
            startedAt: new Date(hub.now()).toISOString(),
            endedAt: null,
            tail: [],
          },
          ...box.runs,
        ];
      }
    },
    "hub starts again": () => {
      hub.restart();

      for (const each of presses) {
        each.agreed = false;
      }
    },
    drop: ({ thing: i }) => {
      const gone = THINGS[i];

      if (gone !== undefined) {
        edit({ drop: [gone] });
      }
    },
    add: ({ thing: i }) => {
      const back = THINGS[i];

      if (back !== undefined) {
        edit({ add: [thing(back.kind, back.id)] });
      }
    },
    "not here": ({ name, thing: i }) => {
      const one = THINGS[i];

      if (one !== undefined) {
        keep(name, one, true);
      }
    },
    here: ({ name, thing: i }) => {
      const one = THINGS[i];

      if (one !== undefined) {
        keep(name, one, false);
      }
    },
    leave: ({ name }) => {
      edit({ leave: [name] });
      presses = presses.filter(({ machine }) => machine !== name);
    },
    join: ({ name }) => {
      edit({ join: [name] });
    },
    allows: ({ is, name }) => {
      hub.box(name).isAllowed = is;
    },
    trusts: ({ is, name }) => {
      hub.box(name).isTrusting = is;
    },
    wait: async ({ ms }) => {
      await hub.pass(ms);
    },
  };

  const wrongNow = async () => {
    const stored = hub.stored();

    if (signatures.some((each) => stored.includes(each))) {
      return "a signature is in a table";
    }

    if (stored.includes("nonce")) {
      return "a request is in a table";
    }

    const shown = await hub.shown();

    return shown.some(({ until }) => Date.parse(until) <= hub.now())
      ? "a row is shown after its day"
      : null;
  };

  const run = async (step: Step) => {
    const doing: (step: never) => Promise<void> | void = does[step.do];
    await Reflect.apply(doing, null, [step]);
    await hub.breath();
    await hub.breath();

    return why ?? (await wrongNow());
  };

  const settled = async () => {
    for (const name of MACHINES) {
      const box = hub.box(name);
      box.does = "answers";
      box.isAllowed = true;
      box.isTrusting = true;
      box.held.length = 0;
      hub.turnOn(name);
    }

    await hub.pass(5 * MINUTE);

    for (const step of ROUNDS) {
      const broke = await run(step);

      if (broke !== null) {
        return broke;
      }
    }

    const shown = await hub.shown();

    return shown.some(({ state }) => state === "waits" || state === "going")
      ? "in the end something still waits that could go"
      : null;
  };

  const broken = await firstBroken(steps, run);

  return broken ?? (await settled());
};

/**
 * Owners who press for things, take a press back and lose their role, machines that go off, come back,
 * work on something else, hold a request, hide their answer, refuse, get some of it or none, and tell
 * the hub twice what they have, things and machines that leave the setup and come again, a hub that
 * starts again, and days that go by. At each request the hub signs, an owner pressed for each thing in
 * it for that machine, less than 14 days ago, and nobody took it back; the setup has it and the machine
 * shares that; the machine said last that it trusts the hub, allows `workspace` and does nothing else;
 * it did not go there before; and a restart is asked for only while the press that agreed to it is
 * under way. No request is in a table. Once all is well again, nothing that can go still waits.
 */
export const setupWaits: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 10 + random.int(40) }, () =>
      STEPS[random.pick(DOES)](random)
    ),
  broken: play,
};

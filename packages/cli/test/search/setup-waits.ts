import { isSameThing, SETUP_WAIT_MS } from "@devbox/machine/setup.ts";
import type { ThingId } from "@devbox/machine/setup.ts";
import type { Run } from "@devbox/machine/vitals.ts";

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

const HOW = [
  "answers",
  "answers",
  "holds",
  "hides its answer",
  "refuses",
] as const;

const GETS = ["all", "all", "some", "nothing", "restarts"] as const;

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
  | { readonly do: "power"; readonly name: Name; readonly is: boolean }
  | { readonly do: "report"; readonly name: Name; readonly times: number }
  | {
      readonly do: "answers";
      readonly name: Name;
      readonly how: (typeof HOW)[number];
    }
  | { readonly do: "take"; readonly name: Name }
  | { readonly do: "works"; readonly name: Name }
  | {
      readonly do: "finish";
      readonly name: Name;
      readonly gets: (typeof GETS)[number];
    }
  | { readonly do: "hub starts again" }
  | { readonly do: "lists"; readonly thing: number; readonly is: boolean }
  | {
      readonly do: "not here";
      readonly name: Name;
      readonly thing: number;
      readonly is: boolean;
    }
  | { readonly do: "shares"; readonly name: Name; readonly is: boolean }
  | {
      readonly do: "lets";
      readonly name: Name;
      readonly what: "isAllowed" | "isTrusting";
      readonly is: boolean;
    }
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
  power: (random) => ({
    do: "power",
    name: nameOf(random),
    is: random.chance(0.6),
  }),
  report: (random) => ({
    do: "report",
    name: nameOf(random),
    times: random.pick([1, 1, 2, 3]),
  }),
  answers: (random) => ({
    do: "answers",
    name: nameOf(random),
    how: random.pick(HOW),
  }),
  take: (random) => ({ do: "take", name: nameOf(random) }),
  works: (random) => ({ do: "works", name: nameOf(random) }),
  finish: (random) => ({
    do: "finish",
    name: nameOf(random),
    gets: random.pick(GETS),
  }),
  "hub starts again": () => ({ do: "hub starts again" }),
  lists: (random) => ({
    do: "lists",
    thing: thingOf(random),
    is: random.chance(0.5),
  }),
  "not here": (random) => ({
    do: "not here",
    name: nameOf(random),
    thing: thingOf(random),
    is: random.chance(0.5),
  }),
  shares: (random) => ({
    do: "shares",
    name: nameOf(random),
    is: random.chance(0.5),
  }),
  lets: (random) => ({
    do: "lets",
    name: nameOf(random),
    what: random.pick(["isAllowed", "isTrusting"]),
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
  "power",
  "power",
  "power",
  "answers",
  "take back",
  "role",
  "role",
  "hub starts again",
  "hub starts again",
  "lists",
  "lists",
  "not here",
  "not here",
  "shares",
  "shares",
  "lets",
  "lets",
] as const satisfies readonly Step["do"][];

interface Press {
  readonly machine: string;
  readonly thing: ThingId;
  readonly by: Owner;
  readonly at: number;
  restartUnderWay: boolean;
}

const ROUND = [
  ...MACHINES.map((name) => ({ name, do: "report" as const, times: 1 })),
  ...MACHINES.map((name) => ({
    name,
    do: "finish" as const,
    gets: "all" as const,
  })),
  ...MACHINES.map((name) => ({ name, do: "report" as const, times: 1 })),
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

      if (restart && !live.some(({ restartUnderWay }) => restartUnderWay)) {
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

  const answered = async (
    made: readonly Press[],
    asked: ReturnType<typeof hub.press>
  ) => {
    const reply = await asked.catch(() => null);

    for (const each of made) {
      each.restartUnderWay = false;
    }

    if (reply !== null && reply.status >= 400) {
      presses = presses.filter((each) => !made.some((one) => one === each));
    }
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
        restartUnderWay: restart,
        at: hub.now(),
        thing: each,
      }))
    );

    presses = [...presses, ...made];

    void answered(made, hub.press(on, wanted, { by, restart }));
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

  const keep = (name: Name, i: number, isKept: boolean) => {
    for (const one of THINGS.slice(i, i + 1)) {
      edit({ keep: [{ ...one, machine: name, want: isKept ? "not" : null }] });
    }
  };

  const list = (i: number, isListed: boolean) => {
    const named = THINGS.slice(i, i + 1);

    edit(
      isListed
        ? { add: named.map(({ id, kind }) => thing(kind, id)) }
        : { drop: named }
    );
  };

  const share = (name: Name, isMember: boolean) => {
    edit(isMember ? { join: [name] } : { leave: [name] });

    if (!isMember) {
      presses = presses.filter(({ machine }) => machine !== name);
    }
  };

  const report = (name: Name, times: number) => {
    const { isAllowed, isTrusting, runs } = hub.box(name);
    takes.set(name, isAllowed && isTrusting && !isAtWork(runs));

    for (let i = 0; i < times; i += 1) {
      void hub.report(name);
    }
  };

  const work = (name: Name) => {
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
  };

  const does = async (step: Step) => {
    switch (step.do) {
      case "press": {
        press(step);
        break;
      }

      case "take back": {
        await takeBack(step);
        break;
      }

      case "role": {
        if (hub.role(step.of, step.to)) {
          owners[step.to === "owner" ? "add" : "delete"](step.of);
        }

        break;
      }

      case "power": {
        hub[step.is ? "turnOn" : "turnOff"](step.name);
        break;
      }

      case "report": {
        report(step.name, step.times);
        break;
      }

      case "answers": {
        hub.box(step.name).does = step.how;
        break;
      }

      case "take": {
        await hub.take(step.name);
        break;
      }

      case "works": {
        work(step.name);
        break;
      }

      case "finish": {
        finish(step);
        break;
      }

      case "hub starts again": {
        hub.restart();

        for (const each of presses) {
          each.restartUnderWay = false;
        }

        break;
      }

      case "lists": {
        list(step.thing, step.is);
        break;
      }

      case "not here": {
        keep(step.name, step.thing, step.is);
        break;
      }

      case "shares": {
        share(step.name, step.is);
        break;
      }

      case "lets": {
        hub.box(step.name)[step.what] = step.is;
        break;
      }

      case "wait": {
        await hub.pass(step.ms);
        break;
      }

      default: {
        return step satisfies never;
      }
    }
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
    await does(step);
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

    const broke = await firstBroken(ROUNDS, run);

    if (broke !== null) {
      return broke;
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

import { renderToStaticMarkup } from "react-dom/server";

import {
  ArrivalStep,
  CommandStep,
  InstallStep,
} from "@/components/add-machine";
import { installersOf } from "@/lib/install";
import type { Job, LogChunk } from "@/lib/install";
import type { Machine } from "@/lib/machines";
import type { TargetFields, Sheet, SheetEvent, Way } from "@/lib/sheet";
import {
  editable,
  hasProgress,
  mintedOf,
  runOf,
  sheetReducer,
  startSheet,
  wayOf,
} from "@/lib/sheet";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { machine } from "../support/machine";

const MINUTE = 60_000;
const CODE_MS = 10 * MINUTE;
const NAMES = ["edge-7", "edge-8", "EDGE-7"] as const;
const READS_BEFORE_A_WAY_OUT = 3;
const FLEET = ["edge-1", "edge-2", ...NAMES] as const;

type Name = (typeof FLEET)[number];

const TARGET = {
  host: "edge-9.example.com",
  jump: "",
  port: "",
  user: "pun",
} satisfies TargetFields;

type AddMachineStep =
  | { readonly do: "hub"; readonly mints: boolean }
  | { readonly do: "name"; readonly name: string }
  | { readonly do: "way"; readonly way: Way }
  | { readonly do: "target" }
  | { readonly do: "tick" }
  | { readonly do: "press" }
  | { readonly do: "again" }
  | { readonly do: "answer"; readonly at: number; readonly works: boolean }
  | {
      readonly do: "machine";
      readonly name: Name;
      readonly state: Machine["state"] | "gone";
    }
  | { readonly do: "list" }
  | { readonly do: "log"; readonly ends: "failed" | "ok" | null }
  | { readonly do: "unread" }
  | { readonly do: "wait"; readonly ms: number };

const step = (random: Random) =>
  random.pick<() => AddMachineStep>([
    () => ({ do: "name", name: random.pick([...NAMES, "", " edge-7 "]) }),
    () => ({ do: "way", way: random.pick(["install", "paste"]) }),
    () => ({ do: "target" }),
    () => ({ do: "tick" }),
    () => ({ do: "press" }),
    () => ({ do: "again" }),
    () => ({ at: random.int(2), do: "answer", works: random.chance(0.8) }),
    () => ({
      do: "machine",
      name: random.pick(FLEET),
      state: random.pick(["online", "offline", "gone"]),
    }),
    () => ({ do: "list" }),
    () => ({ do: "log", ends: random.pick([null, "ok", "failed"]) }),
    () => ({ do: "unread" }),
    () => ({ do: "wait", ms: random.pick([MINUTE, 5 * MINUTE, CODE_MS]) }),
  ])();

const WORKS = { at: 0, do: "answer", works: true } as const;

const plan = (random: Random) =>
  random.pick<readonly AddMachineStep[]>([
    [{ do: "press" }, WORKS, { do: "press" }, { do: "list" }],
    [{ do: "press" }, { do: "name", name: "edge-8" }, { do: "press" }, WORKS],
    [
      { do: "machine", name: "edge-7", state: "online" },
      { do: "list" },
      { do: "press" },
      WORKS,
      { do: "press" },
      { do: "wait", ms: CODE_MS },
    ],
    [
      { do: "way", way: "install" },
      { do: "target" },
      { do: "press" },
      WORKS,
      { do: "log", ends: "ok" },
      { do: "list" },
    ],
    [
      { do: "way", way: "install" },
      { do: "machine", name: "edge-1", state: "offline" },
      { do: "list" },
      { do: "press" },
      WORKS,
      { do: "press" },
      { do: "machine", name: "edge-7", state: "online" },
      { do: "list" },
    ],
  ]);

const disturbed = (random: Random, steps: readonly AddMachineStep[]) =>
  steps.flatMap((each) => (random.chance(0.4) ? [step(random), each] : [each]));

type Asked =
  | { readonly kind: "code"; readonly name: string; readonly turn: number }
  | { readonly kind: "install"; readonly job: Job };

const chunkFrom = (from: number, ends: "failed" | "ok" | null) =>
  ({
    from,
    code: ends === null ? null : Number(ends === "failed"),
    endedAt: null,
    lines: ["==> devbox"],
    live: null,
    more: false,
    next: from + 11,
    status: ends ?? "running",
  }) satisfies LogChunk;

const createWorld = () => {
  let sheet = startSheet("edge-7", "edge-1");
  let mints = true;
  let now = Date.parse("2026-12-02T10:00:00Z");
  let turn = 0;
  let wanted: number | null = null;
  let asked: readonly Asked[] = [];
  let fleet: readonly Machine[] = [machine("edge-1", { here: true })];
  let listed = fleet;

  const send = (event: SheetEvent) => {
    sheet = sheetReducer(sheet, event);
  };

  const run = () => runOf(sheet, "pub-key-123", mints, installersOf(listed));

  const drawn = () => {
    const installers = installersOf(listed);

    return renderToStaticMarkup(
      <ol>
        {wayOf(sheet, installers) === "install" ? (
          <InstallStep
            dispatch={send}
            fields={null}
            installers={installers}
            machines={listed}
            run={run()}
            sheet={sheet}
          />
        ) : (
          <CommandStep
            copyRef={null}
            enroll={mints}
            fields={null}
            run={run()}
            sheet={sheet}
          />
        )}
        <ArrivalStep dispatch={send} enroll sheet={sheet} />
      </ol>
    );
  };

  const press = () => {
    if (!editable(sheet)) {
      return;
    }

    const next = run();

    if (next.kind === "ready") {
      send({ machines: listed, type: "copied" });
    } else if (next.kind === "mint" && sheet.phase.kind !== "minting") {
      turn += 1;
      wanted = turn;
      asked = [...asked, { kind: "code", name: sheet.name.trim(), turn }];
      send({ ask: turn, type: "minting" });
    } else if (next.kind === "install") {
      const { host, installer, name, user } = next.request;
      const job = { installer, name, run: "run-1", target: `${user}@${host}` };

      wanted = null;
      asked = [...asked, { job, kind: "install" }];
      send({ type: "starting" });
    }
  };

  const answer = (at: number, works: boolean) => {
    const one = asked[at];

    if (one === undefined) {
      return null;
    }

    const awaited = one.kind === "code" && one.turn === wanted;

    asked = asked.toSpliced(at, 1);

    if (one.kind === "install") {
      send(
        works
          ? { job: one.job, machines: listed, type: "started" }
          : { message: "The hub is not answering.", type: "refused" }
      );
    } else if (works) {
      send({
        ask: one.turn,
        minted: {
          code: `code-${one.turn}`,
          expiresAt: new Date(now + CODE_MS).toISOString(),
          name: one.name,
          url: "https://hub.example.com",
        },
        type: "minted",
      });
    } else {
      send({
        ask: one.turn,
        message: "The hub is not answering.",
        type: "failed",
      });
    }

    return awaited && works && mintedOf(sheet)?.code !== `code-${one.turn}`
      ? "the code asked for last was dropped"
      : null;
  };

  const wait = (ms: number) => {
    now += ms;

    const minted = mintedOf(sheet);

    if (minted !== null && Date.parse(minted.expiresAt) <= now) {
      send({ code: minted.code, type: "expired" });
    }
  };

  const setMachine = (name: Name, state: Machine["state"] | "gone") => {
    const others = fleet.filter((each) => each.name !== name);

    fleet = state === "gone" ? others : [...others, machine(name, { state })];
  };

  const list = () => {
    listed = fleet;
    send({ machines: listed, type: "listed" });
  };

  const log = (ends: "failed" | "ok" | null) => {
    const { phase } = sheet;

    if (phase.kind === "installing") {
      send({ chunk: chunkFrom(phase.log.next, ends), type: "logged" });
    }
  };

  const rename = (value: string) => {
    wanted = null;
    send({ type: "name", value });
  };

  return {
    answer,
    drawn,
    list,
    log,
    press,
    rename,
    send,
    setMachine,
    wait,
    at: () => ({ listed, mints, now, sheet, run: run() }),
    setMints: (on: boolean) => {
      mints = on;
    },
  };
};

type World = ReturnType<typeof createWorld>;

const again = (html: string) =>
  />(?:Add another machine|Change and try again)</u.test(html);

const deadEnd = (world: World, html: string) => {
  const { sheet } = world.at();
  const submits = html.includes('type="submit"');

  const on =
    submits &&
    !/(?:aria-busy="true"|disabled="")[^>]*type="submit"/u.test(html);

  if (again(html) && sheetReducer(sheet, { type: "back" }) === sheet) {
    return `a button to start over does nothing while ${sheet.phase.kind}`;
  }

  if (on && !editable(sheet)) {
    return `the main button does nothing while ${sheet.phase.kind}`;
  }

  if (hasProgress(sheet.phase) && !html.includes('role="log"')) {
    return `the install's log is gone while ${sheet.phase.kind}`;
  }

  const works =
    sheet.phase.kind === "starting" ||
    (sheet.phase.kind === "installing" &&
      sheet.phase.log.misses < READS_BEFORE_A_WAY_OUT);

  return editable(sheet) || again(html) || works
    ? null
    : `no way out while ${sheet.phase.kind}`;
};

const wrongCommand = (world: World) => {
  const { mints, now, run, sheet } = world.at();

  if (run.kind !== "ready") {
    return null;
  }

  const minted = mintedOf(sheet);

  if (!run.command.includes(` --name ${sheet.name.trim()} `)) {
    return "the command names another machine";
  }

  if (mints && minted?.name !== sheet.name.trim()) {
    return "the command carries a code for another machine";
  }

  return mints && Date.parse(minted?.expiresAt ?? "") <= now
    ? "the command carries a code that ran out"
    : null;
};

const wrongArrival = (world: World, before: Sheet) => {
  const { listed, sheet } = world.at();
  const { phase } = sheet;

  if (phase.kind !== "arrived" || before.phase.kind === "arrived") {
    return null;
  }

  return listed.some(
    ({ name, state }) =>
      state === "online" && name.toLowerCase() === phase.name.toLowerCase()
  )
    ? null
    : "a machine the hub does not hear from arrived";
};

const wayAt = ({ listed, sheet }: ReturnType<World["at"]>) =>
  wayOf(sheet, installersOf(listed));

const turnedAway = (
  world: World,
  before: ReturnType<World["at"]>,
  one: AddMachineStep
) => {
  const copied = ["arrived", "watching"].includes(before.sheet.phase.kind);
  const chose = one.do === "way" || one.do === "again";

  return copied && !chose && wayAt(before) !== wayAt(world.at())
    ? "the dialog left the copied command for the ssh form by itself"
    : null;
};

const wrongStep = (
  world: World,
  before: ReturnType<World["at"]>,
  one: AddMachineStep
) =>
  wrongCommand(world) ??
  wrongArrival(world, before.sheet) ??
  turnedAway(world, before, one);

const act = (world: World, one: AddMachineStep, html: string) => {
  switch (one.do) {
    case "hub": {
      world.setMints(one.mints);

      return null;
    }

    case "name": {
      world.rename(one.name);

      return null;
    }

    case "way": {
      world.send({ type: "way", value: one.way });

      return null;
    }

    case "target": {
      for (const field of ["host", "jump", "port", "user"] as const) {
        world.send({ field, type: "target", value: TARGET[field] });
      }

      return null;
    }

    case "tick": {
      world.send({ tick: { id: "node", kind: "tools" }, type: "tick" });

      return null;
    }

    case "press": {
      if (html.includes('type="submit"')) {
        world.press();
      }

      return null;
    }

    case "again": {
      if (again(html)) {
        world.send({ type: "back" });
      }

      return null;
    }

    case "answer": {
      return world.answer(one.at, one.works);
    }

    case "machine": {
      world.setMachine(one.name, one.state);

      return null;
    }

    case "list": {
      world.list();

      return null;
    }

    case "log": {
      world.log(one.ends);

      return null;
    }

    case "unread": {
      for (let read = 0; read < READS_BEFORE_A_WAY_OUT; read += 1) {
        world.send({ message: "The hub is not answering.", type: "unread" });
      }

      return null;
    }

    case "wait": {
      world.wait(one.ms);

      return null;
    }

    default: {
      return one satisfies never;
    }
  }
};

/**
 * Add a machine, with a person who types, presses and changes their mind while the hub's answers
 * come in any order, codes run out, and the machines it lists come and go. Whatever happens: the
 * command on show is for the name typed and its code still works, the code asked for last is never
 * dropped, a copied command and an install's log stay in view, every button does something, and
 * there is a way on, also from an install whose log cannot be read.
 */
export const addMachine: Search<AddMachineStep> = {
  steps: (random) => [
    { do: "hub", mints: random.chance(0.8) },
    ...Array.from({ length: 1 + random.int(4) }, () =>
      disturbed(random, plan(random))
    ).flat(),
  ],
  broken: async (steps) => {
    const world = createWorld();
    let html = world.drawn();

    return await firstBroken(steps, async (one) => {
      const before = world.at();
      const why = act(world, one, html);

      html = world.drawn();

      return await Promise.resolve(
        why ?? deadEnd(world, html) ?? wrongStep(world, before, one)
      );
    });
  },
};

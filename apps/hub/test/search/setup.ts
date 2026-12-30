import { isSettingUp } from "@/lib/drift";
import type { Machine, Run } from "@/lib/machines";
import { sameSpec } from "@/lib/recipe";
import type { Spec, ToolId } from "@/lib/recipe";
import {
  canApply,
  canChange,
  canSayWhose,
  chosenSpec,
  isWaiting,
  reportOf,
  setupReducer,
  setupStart,
  setupStatus,
  ticksOf,
} from "@/lib/setup";
import type { SetupEvent, SetupState } from "@/lib/setup";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";
import { machine } from "../support/machine";

const SHOWN_RUNS = 5;
const START = Date.parse("2026-12-02T10:00:00Z");

const CHOSEN = {
  agents: ["claude"],
  apps: [],
  skills: [],
  tools: ["go"],
} satisfies NonNullable<Machine["chosen"]>;

type Ends = "failed" | "ok";

type SetupStep =
  | { readonly do: "tick"; readonly tool: ToolId }
  | { readonly do: "apply" }
  | { readonly do: "drop" }
  | { readonly do: "answer"; readonly works: boolean }
  | { readonly do: "runs-end"; readonly how: Ends }
  | { readonly count: number; readonly do: "other-runs"; readonly how: Ends }
  | { readonly do: "report" };

const step = (random: Random) =>
  random.pick<() => SetupStep>([
    () => ({ do: "tick", tool: random.pick(["go", "node", "zig"]) }),
    () => ({ do: "tick", tool: random.pick(["go", "node", "zig"]) }),
    () => ({ do: "apply" }),
    () => ({ do: "apply" }),
    () => ({ do: "drop" }),
    () => ({ do: "answer", works: random.chance(0.8) }),
    () => ({ do: "answer", works: random.chance(0.8) }),
    () => ({ do: "runs-end", how: random.pick(["ok", "failed"]) }),
    () => ({
      count: 1 + random.int(6),
      do: "other-runs",
      how: random.pick(["ok", "failed"]),
    }),
    () => ({ do: "report" }),
    () => ({ do: "report" }),
  ])();

const createWorld = () => {
  let told = machine("edge-7", { chosen: CHOSEN, runs: [] });
  let chosen: Spec = CHOSEN;
  let runs: readonly Run[] = [];
  let made = 0;
  let sent: Spec | null = null;
  let hasClashed = false;
  let ours: string | null = null;
  let state: SetupState = setupStart(reportOf(told));

  const send = (event: SetupEvent) => {
    state = setupReducer(state, event);
  };

  const add = (what: string, status: string) => {
    made += 1;
    const startedAt = new Date(START + made * 1000).toISOString();

    const run = {
      endedAt: status === "running" ? null : startedAt,
      id: `run-${String(made).padStart(4, "0")}`,
      tail: [],
      startedAt,
      status,
      what,
    } satisfies Run;

    runs = [run, ...runs];

    return run.id;
  };

  const busy = () => runs.some(({ status }) => status === "running");

  const ask = (spec: Spec) => {
    hasClashed ||=
      sent !== null ||
      runs.some(({ id, status }) => id === ours && status === "running");
    sent = spec;
    send({ spec, isSure: canSayWhose(told), runs: told.runs, type: "sending" });
  };

  const apply = () => {
    const ticks = ticksOf(state, chosenSpec(told));

    if (ticks !== null && canApply(told, state)) {
      ask(ticks);
    }
  };

  const goOn = () => {
    if (state.request.phase !== "due" || isSettingUp(told)) {
      return;
    }

    if (state.edited !== null && isWaiting(state) && canChange(told)) {
      ask(state.edited);
    } else {
      send({ type: "held" });
    }
  };

  const answer = (works: boolean) => {
    const spec = sent;
    sent = null;

    if (spec === null) {
      return;
    }

    if (!works || busy()) {
      ours = null;
      send({ ok: false, run: null, sent: spec, text: "no", type: "answered" });

      return;
    }

    chosen = spec;
    ours = add("apply", "running");
    send({
      ok: true,
      run: ours,
      sent: spec,
      text: "taken",
      type: "answered",
    });
  };

  const end = (how: Ends) => {
    runs = runs.map((run) =>
      run.status === "running"
        ? { ...run, endedAt: run.startedAt, status: how }
        : run
    );
  };

  const others = (count: number, how: Ends) => {
    if (!busy()) {
      for (let at = 0; at < count; at += 1) {
        add("update", how);
      }
    }
  };

  const report = () => {
    told = machine("edge-7", {
      chosen: {
        agents: [...chosen.agents],
        apps: [...chosen.apps],
        skills: [...chosen.skills],
        tools: [...chosen.tools],
      },
      runs: runs.slice(0, SHOWN_RUNS),
    });
    send({ ...reportOf(told), type: "reported" });
    goOn();
  };

  return {
    answer,
    apply,
    end,
    others,
    report,
    at: () => ({
      going: runs.some(({ id, status }) => id === ours && status === "running"),
      chosen,
      hasClashed,
      state,
      told,
    }),
    drop: () => {
      send({ type: "dropped" });
      goOn();
    },
    tick: (tool: ToolId) => {
      send({ tick: { id: tool, kind: "tools" }, type: "tick" });
    },
  };
};

type World = ReturnType<typeof createWorld>;

const act = (world: World, one: SetupStep) => {
  switch (one.do) {
    case "tick": {
      world.tick(one.tool);
      break;
    }

    case "apply": {
      world.apply();
      break;
    }

    case "drop": {
      world.drop();
      break;
    }

    case "answer": {
      world.answer(one.works);
      break;
    }

    case "runs-end": {
      world.end(one.how);
      break;
    }

    case "other-runs": {
      world.others(one.count, one.how);
      break;
    }

    case "report": {
      world.report();
      break;
    }

    default: {
      one satisfies never;
    }
  }
};

type At = ReturnType<World["at"]>;

const lostTicks = ({ state: { edited: was } }: At, { chosen, state }: At) =>
  was !== null && state.edited === null && !sameSpec(was, chosen)
    ? "ticks the machine does not have were lost"
    : null;

const forgotten = ({ going, state }: At) =>
  going && state.request.phase === "idle"
    ? "Setup let go of a run that still goes"
    : null;

const clashed = ({ hasClashed }: At) =>
  hasClashed ? "a change was sent while one was on its way" : null;

const atRest = ({ chosen, state, told }: At) => {
  const ticks = ticksOf(state, chosenSpec(told));

  if (["due", "running", "sending", "sent"].includes(state.request.phase)) {
    return `Setup is ${state.request.phase} on a machine that does nothing`;
  }

  const said = setupStatus(told, state)?.text ?? "";

  if (said.includes("is setting itself up")) {
    return "Setup says a machine that does nothing is setting itself up";
  }

  return ticks !== null && !sameSpec(ticks, chosen) && !canApply(told, state)
    ? "Apply is off though the ticks differ from what the machine chose"
    : null;
};

/**
 * Setup on a machine that takes one apply at a time and reports its five newest runs, with answers,
 * runs and reports that come between any two presses. Whatever happens: ticks the machine does not
 * have are lost only when they are dropped, nothing is sent while a change is on its way, Setup
 * follows the run the hub took until it ends, and once the machine rests Setup says so and Apply
 * works for what differs.
 */
export const setup: Search<SetupStep> = {
  steps: (random) =>
    Array.from({ length: 4 + random.int(24) }, () => step(random)),
  broken: async (steps) => {
    const world = createWorld();

    const why = await firstBroken(steps, async (one) => {
      const before = world.at();
      act(world, one);

      const now = world.at();

      const lost = one.do === "drop" ? null : lostTicks(before, now);

      return await Promise.resolve(lost ?? forgotten(now) ?? clashed(now));
    });

    if (why !== null) {
      return why;
    }

    for (const _ of ["on its way", "waits for it"]) {
      world.answer(true);
      world.end("ok");
      world.report();
    }

    return atRest(world.at());
  },
};

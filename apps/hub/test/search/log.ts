import type { LogChunk } from "@/lib/install";
import { FOLLOW_START, followReducer } from "@/lib/run-log";

import { firstBroken } from "../../../../packages/cli/test/search/search";
import type {
  Random,
  Search,
} from "../../../../packages/cli/test/search/search";

export type LogStep =
  | { readonly do: "prints"; readonly text: string }
  | { readonly do: "ends"; readonly status: string }
  | { readonly do: "reads"; readonly most: number }
  | { readonly at: number; readonly do: "answer"; readonly works: boolean }
  | { readonly do: "retry" };

const step = (random: Random) =>
  random.pick<() => LogStep>([
    () => ({
      do: "prints",
      text: random.pick(["one\n", "two\n", "half", " a line\n", "\n", "ไทย\n"]),
    }),
    () => ({
      do: "prints",
      text: random.pick(["one\n", "two\n", "half", " a line\n", "\n", "ไทย\n"]),
    }),
    () => ({ do: "ends", status: random.pick(["ok", "failed", "paused"]) }),
    () => ({ do: "reads", most: 1 + random.int(3) }),
    () => ({ do: "reads", most: 1 + random.int(3) }),
    () => ({ at: random.int(3), do: "answer", works: random.chance(0.8) }),
    () => ({ at: random.int(3), do: "answer", works: random.chance(0.8) }),
    () => ({ do: "retry" }),
  ])();

const createWorld = () => {
  let text = "";
  let status = "running";
  let state = FOLLOW_START;
  let asked: readonly LogChunk[] = [];

  const wholeLines = () => text.split("\n").slice(0, -1);

  const chunkOf = (most: number) => {
    const from = state.log.next;
    const lines = wholeLines().slice(from, from + most);
    const next = from + lines.length;
    const more = next < wholeLines().length;
    const rest = text.split("\n").at(-1) ?? "";

    return {
      code: null,
      endedAt: null,
      live: more || rest === "" ? null : rest,
      from,
      lines,
      more,
      next,
      status,
    } satisfies LogChunk;
  };

  const read = (most: number) => {
    asked = [...asked, chunkOf(most)];
  };

  const answer = (at: number, works: boolean) => {
    const chunk = asked[at];

    if (chunk === undefined) {
      return;
    }

    asked = asked.toSpliced(at, 1);
    state = followReducer(
      state,
      works
        ? { chunk, type: "logged" }
        : { message: "The hub is not answering.", type: "unread" }
    );
  };

  return {
    answer,
    read,
    at: () => ({ lines: wholeLines(), state, status }),
    end: (how: string) => {
      status = status === "running" ? how : status;
    },
    print: (more: string) => {
      text += status === "running" ? more : "";
    },
    retry: () => {
      state = followReducer(state, { type: "retry" });
    },
    settle: () => {
      asked = [];
      state = followReducer(state, { type: "retry" });

      for (let at = 0; at <= wholeLines().length; at += 1) {
        read(1);
        answer(0, true);
      }
    },
  };
};

type World = ReturnType<typeof createWorld>;

const act = (world: World, one: LogStep) => {
  switch (one.do) {
    case "prints": {
      world.print(one.text);
      break;
    }

    case "ends": {
      world.end(one.status);
      break;
    }

    case "reads": {
      world.read(one.most);
      break;
    }

    case "answer": {
      world.answer(one.at, one.works);
      break;
    }

    case "retry": {
      world.retry();
      break;
    }

    default: {
      one satisfies never;
    }
  }
};

const wrongLines = ({ lines, state }: ReturnType<World["at"]>) =>
  state.log.lines.every((line, at) => line === lines[at])
    ? null
    : "the log shows a line twice, or skips one";

/**
 * A run's log, read a few lines at a time while it grows, with answers that come late, twice over
 * the same lines, or not at all. Whatever happens the page shows the run's lines once each and in
 * order, and once it ends, all of them.
 */
export const log: Search<LogStep> = {
  steps: (random) =>
    Array.from({ length: 4 + random.int(26) }, () => step(random)),
  broken: async (steps) => {
    const world = createWorld();

    const why = await firstBroken(steps, async (one) => {
      act(world, one);

      return await Promise.resolve(wrongLines(world.at()));
    });

    if (why !== null) {
      return why;
    }

    world.end("ok");
    world.settle();

    const { lines, state } = world.at();

    return state.phase === "ended" && state.log.lines.length === lines.length
      ? null
      : "a run that ended does not show its whole log";
  },
};

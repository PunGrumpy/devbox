import { Effect, Option } from "effect";
import type { FileSystem } from "effect";

import { Output } from "../output.ts";
import { ensureAgentBrowser, removeAgentBrowser } from "./agent-browser.ts";
import { appName } from "./app-list.ts";
import type { AppId } from "./app-list.ts";
import { APP_REGISTRY } from "./apps.ts";
import type { AppFailed, AppIds } from "./apps.ts";
import { ensureBoard, removeBoard } from "./board.ts";
import type { BoardPlan } from "./board.ts";
import { ensureCapy, removeCapy } from "./capy.ts";
import { removeUnchosen } from "./choice.ts";
import { ensureHerdr, removeHerdr } from "./herdr.ts";
import type { Host } from "./host.ts";
import { ensureOrca, removeOrca } from "./orca.ts";
import { ensureRex, removeRex } from "./rex.ts";
import type { RexFailed } from "./rex.ts";
import type { ToolId } from "./tool-list.ts";

interface At {
  readonly name: string;
  readonly home: string;
  readonly data: string;
  readonly npm: string;
  readonly skillAgents: readonly string[];
  readonly tools: readonly ToolId[];
  readonly setup: boolean;
  readonly board: BoardPlan;
  /** Why the plan could not remove T3 Code this run, when it tried and failed. */
  readonly t3Stuck: Option.Option<AppFailed>;
}

type Step = Effect.Effect<
  number,
  AppFailed | RexFailed,
  FileSystem.FileSystem | Host | Output
>;

interface Setup {
  readonly ensure: (at: At, added: boolean) => Step;
  readonly remove: (at: At) => Step;
}

const SETUP: Record<AppId, Setup> = {
  t3: {
    ensure: () => Effect.succeed(0),
    remove: (at) =>
      Option.match(at.t3Stuck, {
        onNone: () => Effect.succeed(0),
        onSome: (why) => Effect.fail(why),
      }),
  },
  rex: {
    ensure: (at) => ensureRex(at.name, at.home),
    remove: (at) => removeRex(at.home),
  },
  herdr: {
    ensure: (at) => ensureHerdr(at.home),
    remove: (at) => removeHerdr(at.home),
  },
  orca: {
    ensure: (at) => ensureOrca(at.data),
    remove: (at) => removeOrca(at.data),
  },
  "agent-browser": {
    ensure: ensureAgentBrowser,
    remove: removeAgentBrowser,
  },
  board: {
    ensure: ensureBoard,
    remove: removeBoard,
  },
  capy: {
    ensure: (at) => ensureCapy(at.home),
    remove: (at) => removeCapy(at.home),
  },
};

/**
 * Takes off each app the machine has and no longer chooses, then sets up each chosen one, after T3
 * Code answers. `had` is what the machine had before this run, as `recordChosen` read it. An app
 * that fails, either way, prints a failed check and the rest go on; the next run tries it again.
 * Returns how many things changed.
 */
export const ensureApps = (chosen: AppIds, had: readonly AppId[], at: At) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const failed =
      (id: AppId, verb: string) => (error: AppFailed | RexFailed) =>
        out.check(
          false,
          `${appName(id)} is not ${verb}. The next devbox up tries again`,
          error.hint === undefined
            ? error.message
            : `${error.message}: ${error.hint}`
        );

    const removed = yield* removeUnchosen(
      APP_REGISTRY,
      at.data,
      { chosen, before: had },
      (id) => SETUP[id].remove(at),
      (id, error) => failed(id, "removed")(error)
    );

    let { changes } = removed;

    for (const id of chosen) {
      changes += yield* SETUP[id]
        .ensure(at, !had.includes(id))
        .pipe(
          Effect.catch((error) => Effect.as(failed(id, "set up")(error), 0))
        );
    }

    return changes;
  });

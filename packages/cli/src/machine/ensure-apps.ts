import {
  agentBrowserParts,
  ensureAgentBrowser,
  removeAgentBrowser,
} from "@devbox/machine/agent-browser.ts";
import { appName } from "@devbox/machine/app-list.ts";
import type { AppId } from "@devbox/machine/app-list.ts";
import { APP_REGISTRY } from "@devbox/machine/apps.ts";
import type { AppFailed, AppIds } from "@devbox/machine/apps.ts";
import {
  BOARD_UNIT,
  boardPackageJson,
  ensureBoard,
  removeBoard,
} from "@devbox/machine/board.ts";
import type { BoardPlan } from "@devbox/machine/board.ts";
import {
  CAPY_UNIT,
  capyParts,
  ensureCapy,
  removeCapy,
} from "@devbox/machine/capy.ts";
import {
  readInstalled,
  recordChosen,
  removeUnchosen,
} from "@devbox/machine/choice.ts";
import { ensureHerdr, herdrBin, removeHerdr } from "@devbox/machine/herdr.ts";
import type { Host } from "@devbox/machine/host.ts";
import { ensureOrca, ORCA_UNIT, removeOrca } from "@devbox/machine/orca.ts";
import { Output } from "@devbox/machine/output.ts";
import { settle } from "@devbox/machine/owed.ts";
import { forgetOwn, readOwn, recordOwn } from "@devbox/machine/own.ts";
import {
  ensureRex,
  removeRex,
  REX_SERVICE,
  rexParts,
} from "@devbox/machine/rex.ts";
import type { RexFailed } from "@devbox/machine/rex.ts";
import type { ToolId } from "@devbox/machine/tool-list.ts";
import { Effect, FileSystem, Option } from "effect";

interface Places {
  readonly home: string;
  readonly data: string;
}

interface At extends Places {
  readonly name: string;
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
  readonly remove: (at: At, own: ReadonlySet<string>) => Step;
  readonly removable?: (at: Places) => readonly string[];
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
    remove: (at, own) => removeRex(at.home, own),
    removable: (at) => rexParts(at.home),
  },
  herdr: {
    ensure: (at) => ensureHerdr(at.home),
    remove: (at) => removeHerdr(at.home),
  },
  orca: {
    ensure: (at) => ensureOrca(at.data),
    remove: (at, own) => removeOrca(at.data, own),
    removable: () => [ORCA_UNIT],
  },
  "agent-browser": {
    ensure: ensureAgentBrowser,
    remove: removeAgentBrowser,
    removable: agentBrowserParts,
  },
  board: {
    ensure: ensureBoard,
    remove: removeBoard,
    removable: (at) => [boardPackageJson(at.data)],
  },
  capy: {
    ensure: (at) => ensureCapy(at.home),
    remove: (at, own) => removeCapy(at.home, own),
    removable: (at) => capyParts(at.home),
  },
};

/** The unit `owedFile` may name for an app, until the app is set up or taken off. */
export const OWED_APPS: Partial<Record<AppId, string>> = {
  board: BOARD_UNIT,
  capy: CAPY_UNIT,
  rex: REX_SERVICE,
};

/**
 * Notes the chosen apps as devbox's to take off later, before any is installed, and returns what the
 * machine had. herdr's installer puts it where a person who ran it has it, and one that is there
 * and devbox did not put there is theirs. What the person has of the other apps is noted apart,
 * since devbox may still add a unit or a skill to it that goes when the app is dropped.
 */
export const recordChosenApps = (
  at: Places,
  ids: { readonly chosen: AppIds; readonly before: AppIds }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const herdr = yield* fs
      .exists(herdrBin(at.home))
      .pipe(Effect.orElseSucceed(() => false));

    const had = yield* readInstalled(APP_REGISTRY, at.data, ids.before);
    const added = ids.chosen.filter((id) => !had.includes(id));

    yield* recordOwn(
      at.data,
      new Map(added.map((id) => [id, SETUP[id].removable?.(at) ?? []]))
    );

    return yield* recordChosen(
      APP_REGISTRY,
      at.data,
      ids,
      herdr ? ["herdr"] : []
    );
  });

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

    const own = yield* readOwn(at.data);

    let changes = yield* removeUnchosen(
      APP_REGISTRY,
      at.data,
      { chosen, before: had },
      (id) =>
        Effect.tap(SETUP[id].remove(at, new Set(own.get(id))), () =>
          settle(at.home, OWED_APPS[id] ?? "")
        ),
      (id, error) => failed(id, "removed")(error)
    );

    yield* forgetOwn(
      at.data,
      yield* readInstalled(APP_REGISTRY, at.data, chosen)
    ).pipe(Effect.ignore);

    for (const id of chosen) {
      changes += yield* SETUP[id]
        .ensure(at, !had.includes(id))
        .pipe(
          Effect.catch((error) => Effect.as(failed(id, "set up")(error), 0))
        );
    }

    return changes;
  });

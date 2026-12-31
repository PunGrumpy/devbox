import {
  AGENT_BROWSER_SKILL,
  agentBrowserParts,
  agentBrowserSkillStamp,
  ensureAgentBrowser,
  removeAgentBrowser,
} from "@devbox/machine/agent-browser.ts";
import { appName } from "@devbox/machine/app-list.ts";
import type { AppId } from "@devbox/machine/app-list.ts";
import {
  APP_REGISTRY,
  AppFailed,
  normalizeApps,
} from "@devbox/machine/apps.ts";
import type { AppIds } from "@devbox/machine/apps.ts";
import {
  BOARD_SKILL,
  BOARD_UNIT,
  boardPackageJson,
  boardSkillStamp,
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
  bringInstalled,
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
import { exists } from "@devbox/machine/paths.ts";
import {
  ensureRex,
  removeRex,
  REX_SERVICE,
  rexParts,
} from "@devbox/machine/rex.ts";
import type { RexFailed } from "@devbox/machine/rex.ts";
import type { ToolId } from "@devbox/machine/tool-read.ts";
import { Effect, FileSystem, Option } from "effect";

import { agentsForSkill } from "./install-skills.ts";

interface Places {
  readonly home: string;
  readonly data: string;
}

interface Leaving extends Places {
  readonly npm: string;
  /** Why the plan could not remove T3 Code this run, when it tried and failed. */
  readonly t3Stuck: Option.Option<AppFailed>;
}

interface At extends Leaving {
  readonly name: string;
  readonly skillAgents: readonly string[];
  readonly tools: readonly ToolId[];
  readonly setup: boolean;
  readonly board: BoardPlan;
}

type Step = Effect.Effect<
  number,
  AppFailed | RexFailed,
  FileSystem.FileSystem | Host | Output
>;

interface Setup {
  readonly ensure: (at: At, added: boolean) => Step;
  readonly remove: (at: Leaving, own: ReadonlySet<string>) => Step;
  readonly removable?: (at: Places) => readonly string[];
}

const lettingItsSkill =
  (
    ensure: Setup["ensure"],
    source: { readonly repo: string; readonly skill: string },
    stampOf: (data: string) => string
  ) =>
  (at: At, added: boolean) =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;

      const stamp = yield* fs
        .readFileString(stampOf(at.data))
        .pipe(Effect.option);

      const isThere = Option.exists(
        stamp,
        (text) => text.trim() === at.skillAgents.join(",")
      );

      return yield* ensure(
        isThere && !added
          ? at
          : {
              ...at,
              skillAgents: yield* agentsForSkill(at, at.skillAgents, source),
            },
        added
      );
    });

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
    ensure: lettingItsSkill(
      ensureAgentBrowser,
      { repo: AGENT_BROWSER_SKILL.repo, skill: "agent-browser" },
      agentBrowserSkillStamp
    ),
    remove: removeAgentBrowser,
    removable: agentBrowserParts,
  },
  board: {
    ensure: lettingItsSkill(
      ensureBoard,
      { repo: BOARD_SKILL.repo, skill: "board" },
      boardSkillStamp
    ),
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
 * since devbox may still add a unit or a skill to it that goes when the app is dropped. Most apps
 * are in the home, so what the last run noted under `from` comes along to a new `--data`. Only
 * what an app has in `--data` itself is looked at again, or taken from what was noted there before.
 * T3 Code is noted under `from` as well, for a run that goes back there once this one failed.
 */
export const recordChosenApps = (
  at: Places,
  from: string,
  ids: { readonly chosen: AppIds; readonly before: AppIds }
) =>
  Effect.gen(function* () {
    const moves = from !== at.data;
    const own = yield* readOwn(from);
    const ownThere = yield* readOwn(at.data);
    const there = yield* readInstalled(APP_REGISTRY, at.data, []);

    if (moves) {
      yield* bringInstalled(APP_REGISTRY, from, at.data);
      yield* recordChosen(APP_REGISTRY, from, {
        chosen: ids.chosen.filter((id) => id === "t3"),
        before: ids.before,
      });
    }

    const herdr = yield* exists(herdrBin(at.home));

    const had = yield* readInstalled(APP_REGISTRY, at.data, ids.before);
    const added = ids.chosen.filter((id) => !had.includes(id));

    const partsIn = (id: AppId, data: string) =>
      SETUP[id].removable?.({ data, home: at.home }) ?? [];

    const maybeOwn = (id: AppId) => {
      const inHome = new Set(partsIn(id, from));
      const ownInHome = had.includes(id) ? own.get(id) : undefined;
      const ownInData = there.includes(id) ? ownThere.get(id) : undefined;
      const isNew = { inHome: !had.includes(id), inData: !there.includes(id) };

      return partsIn(id, at.data).filter((part) =>
        inHome.has(part)
          ? isNew.inHome || ownInHome?.includes(part) === true
          : isNew.inData || ownInData?.includes(part) === true
      );
    };

    yield* recordOwn(
      at.data,
      new Map([...added, ...(moves ? had : [])].map((id) => [id, maybeOwn(id)]))
    );

    return yield* recordChosen(
      APP_REGISTRY,
      at.data,
      ids,
      herdr ? ["herdr"] : []
    );
  });

const failed = (id: AppId, verb: string) => (error: AppFailed | RexFailed) =>
  Effect.flatMap(Output, (out) =>
    out.check(
      false,
      `${appName(id)} is not ${verb}. The next devbox up tries again`,
      error.hint === undefined
        ? error.message
        : `${error.message}: ${error.hint}`
    )
  );

const removeUnchosenApps = (
  chosen: AppIds,
  had: readonly AppId[],
  at: Leaving
) =>
  Effect.flatMap(readOwn(at.data), (own) =>
    removeUnchosen(
      APP_REGISTRY,
      at.data,
      { chosen, before: had },
      (id) =>
        Effect.tap(SETUP[id].remove(at, new Set(own.get(id))), () =>
          settle(at.home, OWED_APPS[id] ?? "")
        ),
      (id, error) => failed(id, "removed")(error)
    )
  );

const IN_DATA = new Set<AppId>(["agent-browser", "board", "orca"]);

/**
 * Takes off each app a run drops while it leaves `at.data` for `to`, before it goes, since
 * nothing knows later where the app was. One that is installed under `at.data` goes even when it is
 * chosen, as Orca's unit runs the copy there, and is then set up in the new place. T3 Code is the
 * plan's to stop. Fails when one is still there, so the machine stays where it was for the next
 * run. Returns how many things changed.
 */
export const leaveApps = (
  chosen: AppIds,
  had: readonly AppId[],
  at: Omit<Leaving, "t3Stuck">,
  to: string
) =>
  Effect.gen(function* () {
    if (at.data === to) {
      return 0;
    }

    const staying = normalizeApps([
      "t3",
      ...chosen.filter((id) => !IN_DATA.has(id)),
    ]);

    const changes = yield* removeUnchosenApps(staying, had, {
      ...at,
      t3Stuck: Option.none(),
    });

    const left = (yield* readInstalled(APP_REGISTRY, at.data, had)).filter(
      (id) => !staying.includes(id)
    );

    if (left[0] !== undefined) {
      return yield* new AppFailed({
        id: left[0],
        message: `${left.map(appName).join(" and ")} did not come off ${at.data}, so nothing moved from there`,
      });
    }

    return changes;
  });

/**
 * Takes off each app the machine has and no longer chooses, then sets up each chosen one, after T3
 * Code answers. `had` is what the machine had before this run, as `recordChosen` read it. An app
 * that fails, either way, prints a failed check and the rest go on; the next run tries it again.
 * Returns how many things changed.
 */
export const ensureApps = (chosen: AppIds, had: readonly AppId[], at: At) =>
  Effect.gen(function* () {
    let changes = yield* removeUnchosenApps(chosen, had, at);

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

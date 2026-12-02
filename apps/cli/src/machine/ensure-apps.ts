import path from "node:path";

import { Effect } from "effect";
import type { Option, FileSystem } from "effect";

import { Output } from "../output.ts";
import { agentBrowserBrowsers, ensureAgentBrowser } from "./agent-browser.ts";
import { appName } from "./app-list.ts";
import type { AppId } from "./app-list.ts";
import type { AppFailed, AppIds } from "./apps.ts";
import { boardRemoval, ensureBoard } from "./board.ts";
import type { BoardPlan, BoardScope } from "./board.ts";
import { ensureHerdr, herdrBin } from "./herdr.ts";
import type { Host } from "./host.ts";
import { ensureOrca, orcaBin, orcaDir } from "./orca.ts";
import { ensureRex } from "./rex.ts";
import type { RexFailed } from "./rex.ts";
import type { ToolId } from "./tool-list.ts";

interface At {
  readonly name: string;
  readonly home: string;
  readonly etc: string;
  readonly data: string;
  readonly npm: string;
  readonly skillAgents: readonly string[];
  readonly tools: readonly ToolId[];
  readonly setup: boolean;
  readonly board: BoardPlan;
  /** The systemd scope that runs T3 Code here, if any. */
  readonly scope: Option.Option<BoardScope>;
}

interface Setup {
  readonly ensure: (
    at: At,
    added: boolean
  ) => Effect.Effect<
    number,
    AppFailed | RexFailed,
    FileSystem.FileSystem | Host | Output
  >;
  readonly remove: (at: At) => string;
}

const SETUP: Record<AppId, Setup> = {
  rex: {
    ensure: (at: At) => ensureRex(at.name, at.home),
    remove: () =>
      "`systemctl --user disable --now rex.socket rex.service` stops it",
  },
  herdr: {
    ensure: (at: At) => ensureHerdr(at.home),
    remove: (at: At) => `delete ${herdrBin(at.home)} to remove it`,
  },
  orca: {
    ensure: (at: At) => ensureOrca(at.data),
    remove: (at: At) =>
      `\`${orcaBin(at.data)} serve service uninstall\` stops it, and deleting ${orcaDir(at.data)} removes it`,
  },
  "agent-browser": {
    ensure: ensureAgentBrowser,
    remove: (at: At) =>
      `\`npm rm -g --prefix ${path.join(at.data, ".local")} agent-browser\` removes it, and deleting ${agentBrowserBrowsers(at.home)} removes its Chrome`,
  },
  board: {
    ensure: ensureBoard,
    remove: boardRemoval,
  },
};

/**
 * Sets up each chosen app, after T3 Code answers. An app that fails prints a failed check and the
 * rest go on; one no longer chosen is left installed with a line on how to remove it. Returns how
 * many things changed.
 */
export const ensureApps = (chosen: AppIds, before: AppIds, at: At) =>
  Effect.gen(function* () {
    const out = yield* Output;

    for (const id of before) {
      if (!chosen.includes(id)) {
        yield* out.note(
          `skipped ${appName(id)}: no longer chosen, left installed. ${SETUP[id].remove(at)}`
        );
      }
    }

    let changes = 0;

    for (const id of chosen) {
      const failed = (error: AppFailed | RexFailed) =>
        Effect.as(
          out.check(
            false,
            `${appName(id)} is not set up. The next devbox up tries again`,
            error.hint === undefined
              ? error.message
              : `${error.message}: ${error.hint}`
          ),
          0
        );

      changes += yield* SETUP[id]
        .ensure(at, !before.includes(id))
        .pipe(Effect.catchTags({ AppFailed: failed, RexFailed: failed }));
    }

    return changes;
  });

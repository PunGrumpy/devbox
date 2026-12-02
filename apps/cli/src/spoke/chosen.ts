import { Effect, Option } from "effect";

import { currentAgents } from "../machine/agents.ts";
import { appsBefore, readSavedApps } from "../machine/apps.ts";
import { lastSetUp } from "../machine/config.ts";
import { currentTools } from "../machine/tools.ts";
import type { Chosen } from "./vitals.ts";

/**
 * The agents, apps and tools this machine has chosen: what the next `devbox up` with its recorded
 * flags would use, from the files it saved, else the defaults it falls back to without a terminal.
 * It never asks.
 */
export const chosenHere = (home: string) =>
  Effect.gen(function* () {
    const setUp = yield* lastSetUp(home);

    const data = Option.match(setUp, {
      onNone: () => home,
      onSome: ({ data: dir }) => dir,
    });

    const rex = Option.exists(setUp, ({ up }) => up.includes("--rex"));

    return {
      agents: yield* currentAgents(data),
      apps: appsBefore(yield* readSavedApps(data), rex),
      tools: yield* currentTools(data),
    } satisfies Chosen;
  });

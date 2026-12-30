import { presentAgents } from "@devbox/machine/agents.ts";
import { chosenApps, readSavedApps } from "@devbox/machine/apps.ts";
import { lastSetUp } from "@devbox/machine/config.ts";
import { currentAgents, currentTools } from "@devbox/machine/had.ts";
import { isSettingUp } from "@devbox/machine/setting-up.ts";
import { oldIdsOf, refText } from "@devbox/machine/skill-refs.ts";
import { currentSkills } from "@devbox/machine/skills.ts";
import { toolsOnDisk } from "@devbox/machine/tools.ts";
import type { Chosen, Installed } from "@devbox/machine/vitals.ts";
import { Effect, Option } from "effect";

import type { Lists } from "./copy.ts";

const dataOf = (
  home: string,
  setUp: Option.Option<{ readonly data: string }>
) => Option.match(setUp, { onNone: () => home, onSome: ({ data }) => data });

/**
 * The agents, apps, tools and skills this machine has chosen: what the next `devbox up` with its
 * recorded flags would use, from the files it saved, else what it has, by the rules `devbox up`
 * chooses by. It never asks.
 */
export const listsHere = (home: string) =>
  Effect.gen(function* () {
    const setUp = yield* lastSetUp(home);
    const data = dataOf(home, setUp);
    const rex = Option.exists(setUp, ({ up }) => up.includes("--rex"));

    return {
      agents: yield* currentAgents(home, data),
      apps: (yield* chosenApps(yield* readSavedApps(data), rex, data)).ids,
      tools: yield* currentTools(home, data),
      skills: yield* currentSkills(data),
    } satisfies Lists;
  });

/** `listsHere` as a report says it. The skills go as refs, and as old ids too when they are exactly a set of them. */
export const chosenHere = (home: string) =>
  Effect.map(
    listsHere(home),
    ({ skills, ...lists }) =>
      ({
        ...lists,
        skills: Option.getOrNull(oldIdsOf(skills)),
        skillRefs: skills.map(refText),
      }) satisfies Chosen
  );

/** Whether a process is setting this machine up, by the note it keeps under `<data>`. */
export const settingUpHere = (home: string) =>
  Effect.flatMap(lastSetUp(home), (setUp) => isSettingUp(dataOf(home, setUp)));

/**
 * The agents and tools this machine has, by the rules `devbox up` uses: an agent whose binary is in
 * `<data>/.local/bin` or on the PATH, and a tool mise's global config names and has a version of
 * under `<data>`. The tools are null when the recorded flags hold `--no-setup`: a run the hub
 * starts gets those flags and installs no tools, so none is judged missing. Each is a file check,
 * and nothing runs.
 */
export const installedHere = (home: string) =>
  Effect.gen(function* () {
    const setUp = yield* lastSetUp(home);
    const data = dataOf(home, setUp);
    const present = yield* presentAgents(data);
    const noSetup = Option.exists(setUp, ({ up }) => up.includes("--no-setup"));

    return {
      agents: [...present].flatMap(([id, has]) => (has ? [id] : [])),
      tools: noSetup ? null : yield* toolsOnDisk(data, home),
    } satisfies Installed;
  });

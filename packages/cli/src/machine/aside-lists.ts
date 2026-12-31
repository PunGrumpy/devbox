import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { t3BaseDir } from "@devbox/daemon/t3-reader.ts";
import { Host } from "@devbox/machine/host.ts";
import { processEnv } from "@devbox/machine/settings.ts";
import { chooseWithout } from "@devbox/machine/skills.ts";
import { Effect } from "effect";

import { itself, realOf } from "../clean/folder.ts";
import type { AsideRecord } from "./aside-store.ts";
import { defaultClaudeHome } from "./instructions.ts";
import {
  chosenSkills,
  homesForChosen,
  namesAdded,
  ownLinksIn,
} from "./link-skills.ts";
import { pressedWithout, readPressed, writePressed } from "./pressed-links.ts";
import type { Pressed } from "./pressed-links.ts";
import { skillsDir } from "./skill-links.ts";
import { folderOf, lockDir, lockedHere } from "./skill-lock.ts";

const sized = (pressed: Pressed) =>
  [...pressed].flatMap(([home, links]) =>
    [...links].map((link) => [home, ...link])
  );

/** Whether a skill has the folder `name`, by what the lock of `npx skills` or a ref calls it. */
export const isNamed = (name: string) => (skill: string) =>
  skill === name || folderOf(skill) === name;

const alsoPressed = (
  pressed: Pressed,
  more: readonly {
    readonly home: string;
    readonly name: string;
    readonly to: string;
  }[]
) => {
  const all = new Map(
    [...pressed].map(([home, links]) => [home, new Map(links)])
  );

  for (const { home, name, to } of more) {
    const links = all.get(home) ?? new Map<string, string>();
    links.set(name, to);
    all.set(home, links);
  }

  return all satisfies Pressed;
};

/** Writes down links as ones a press made, and fails where `skill-links.json` cannot be read or written. */
export const keepPressed = (
  data: string,
  more: Parameters<typeof alsoPressed>[1],
  without: (home: string, name: string, to: string) => boolean = () => false
) =>
  Effect.gen(function* () {
    const pressed = yield* Effect.fromResult(readPressed(data));

    const next = alsoPressed(pressedWithout(pressed, without), more);

    if (JSON.stringify(sized(next)) !== JSON.stringify(sized(pressed))) {
      yield* writePressed(data, next);
    }
  });

/**
 * Takes the skill `name` out of every list of devbox, so that no `devbox up` puts it back. A whole repo
 * that was chosen becomes its other skills. While it was chosen, devbox also linked what a person had
 * made beside them, so those links stay from now on as if a press had made them.
 */
export const forgetChosen = (
  home: string,
  data: string,
  { name, pressed }: Pick<AsideRecord, "name" | "pressed">
) =>
  Effect.gen(function* () {
    const dir = skillsDir(defaultClaudeHome(data));
    const baseDir = yield* t3BaseDir(home);
    const homes = yield* homesForChosen({ baseDir, data }, home);

    yield* chooseWithout(data, isNamed(name), lockedHere(home), (added) =>
      Effect.gen(function* () {
        const before = yield* chosenSkills(data);
        const after = new Set(yield* namesAdded(data, added));
        const orphans = new Set(before.filter((each) => !after.has(each)));

        const links = yield* Effect.forEach(homes, (each) =>
          Effect.map(ownLinksIn(skillsDir(each), dir), (names) =>
            names.flatMap((own) =>
              orphans.has(own)
                ? [{ home: realOf(each), name: own, to: path.join(dir, own) }]
                : []
            )
          )
        );

        yield* keepPressed(data, links.flat(), (at, link, to) =>
          pressed.some(
            (one) => one.home === at && one.name === link && one.to === to
          )
        );
      })
    );
  });

const FORGET = [
  'box="$1"; shift;',
  'exec env -i PATH="$PATH" HOME="$box" XDG_STATE_HOME="$box/state" DISABLE_TELEMETRY=1',
  '"$npm_node_execpath" "$(command -v skills)" remove "$@" --global --yes',
].join(" ");

const TWO_MINUTES = 2 * 60 * 1000;

const lockNames = (home: string, name: string) =>
  [...(lockedHere(home) ?? new Map<string, null>()).keys()].filter(
    isNamed(name)
  );

/**
 * Has `npx skills` forget what its lock calls `names`, and gives what it printed where it failed, else
 * null. It runs with a home of its own that holds nothing but a link to the lock, since
 * `npx skills remove` also deletes what has those names in the homes of about 25 agents, whoever made it.
 */
export const forgetNames = (
  home: string,
  data: string,
  names: readonly string[]
) =>
  Effect.gen(function* () {
    const words = names.filter((name) => /^[\p{L}\p{N}_]/u.test(name));

    if (words.length === 0) {
      return null;
    }

    const host = yield* Host;
    const box = mkdtempSync(path.join(tmpdir(), "devbox-forget-"));
    mkdirSync(path.join(box, "state"));
    symlinkSync(lockDir(home), path.join(box, "state", "skills"));

    const { code, stderr } = yield* host
      .run(
        [
          "npx",
          "-y",
          "--package",
          "skills",
          "--",
          "sh",
          "-c",
          FORGET,
          "devbox-forget",
          box,
          ...words,
        ],
        { cwd: box, env: processEnv(data), timeoutMs: TWO_MINUTES }
      )
      .pipe(
        Effect.ensuring(
          Effect.sync(() => {
            rmSync(box, { force: true, recursive: true });
          })
        )
      );

    return code === 0 ? null : stderr.trim() || `npx exited with ${code}`;
  });

/**
 * Has `npx skills` forget the skill `name`, so that its next update does not bring it back, and says
 * whether it did. A skill of that name that came back since is one its lock is right about.
 */
export const forgetLocked = (home: string, data: string, name: string) =>
  Effect.gen(function* () {
    const isBack = itself(path.join(lockDir(home), "skills", name)) !== null;

    if (!isBack) {
      yield* forgetNames(home, data, lockNames(home, name));
    }

    return isBack || lockNames(home, name).length === 0;
  });

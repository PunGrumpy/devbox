import { readdirSync, readFileSync, readlinkSync, renameSync } from "node:fs";
import path from "node:path";

import { actionsHere } from "@devbox/daemon/actions.ts";
import { Disk } from "@devbox/machine/safe-folder.ts";
import type { DiskCalls } from "@devbox/machine/safe-folder.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import type { AsideAct, AsideAsk } from "@devbox/machine/skill-aside.ts";
import type { SkillsList } from "@devbox/machine/skills-list.ts";
import { Clock, Effect, Option, Result } from "effect";
import { constVoid } from "effect/Function";

import { isFolder, itself, orNull } from "../../src/clean/folder.ts";
import { cleanReader } from "../../src/clean/reader.ts";
import { Uptime } from "../../src/machine/aside-days.ts";
import type { UpFor } from "../../src/machine/aside-days.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import { settleAside } from "../../src/machine/take-aside.ts";
import type { FakeMachine } from "./host.ts";
import { runWith } from "./run.ts";
import type { SkillsAnswer } from "./skill-lists.ts";

/** What `m` answers a hub that asks it to take a skill off or put it back with `fields`, as its spoke does. */
export const askedAside = async (
  m: FakeMachine,
  fields: Fields,
  hasMore = false
) => {
  const { value } = await runWith(
    m,
    Effect.scoped(
      Effect.gen(function* () {
        const actions = yield* actionsHere({
          cleanReader,
          home: m.home,
          skillsReader: newSkillsReader(),
          untrust: constVoid,
          who: "spoke",
        });

        const aside = actions.get("aside");

        if (aside === undefined) {
          throw new Error("a spoke has no action for aside");
        }

        const { body, status } = yield* aside({
          fields,
          hasMore,
          hubUrl: Option.none(),
          key: "",
          via: "socket",
        });

        return { status, body: JSON.stringify(body) } satisfies SkillsAnswer;
      })
    )
  );

  return value;
};

/** The disk, the clock and the time since boot a press runs with, where a test has its own. */
export interface Under {
  readonly disk?: DiskCalls;
  readonly clock?: Clock.Clock;
  readonly up?: UpFor | null;
}

/** `effect` with the disk, the clock and the time since boot of `how`. */
export const under = <A, E, R>(
  effect: Effect.Effect<A, E, R>,
  { clock, disk, up }: Under
) =>
  Effect.gen(function* () {
    const real = yield* Disk;
    const usual = yield* Clock.Clock;
    const uptime = yield* Uptime;

    return yield* effect.pipe(
      Effect.provideService(Disk, disk ?? real),
      Effect.provideService(Clock.Clock, clock ?? usual),
      Effect.provideService(Uptime, up === undefined ? uptime : () => up)
    );
  });

/** The request a press on the skill `name` makes, by its place in `list`. */
export const asideAsk = (
  { aside = [], rev, skills }: SkillsList,
  act: AsideAct,
  name: string
) =>
  ({
    act,
    rev,
    at: (act === "off" ? skills : aside).findIndex(
      (each) => each.name === name
    ),
  }) satisfies AsideAsk;

/** The first page of the list of `m`, read by a reader of its own, which settles nothing first. */
export const listNow = async (m: FakeMachine, how: Under = {}) => {
  const { value } = await runWith(
    m,
    under(newSkillsReader().page(m.home, { from: 0, rev: null }), how)
  );

  return Option.getOrThrow(value);
};

/** Takes the skill `name` off `m`, or puts it back. Null where that was done, else why it was not. */
export const move = async (
  m: FakeMachine,
  act: AsideAct,
  name: string,
  how: Under = {}
) => {
  const list = await listNow(m, how);
  const reader = newSkillsReader();

  const { value } = await runWith(
    m,
    under(reader.aside(m.home, asideAsk(list, act, name)), how)
  );

  return Result.match(value, {
    onFailure: (why) => why,
    onSuccess: () => null,
  });
};

/** What an agent does each minute, and `devbox up` first. */
export const settle = async (m: FakeMachine, how: Under = {}) => {
  await runWith(m, under(settleAside(m.home, m.home, true), how));
};

/** What is at `file`, or null when nothing is. */
export const saysAt = (file: string) => {
  const there = itself(file);

  if (there === null) {
    return null;
  }

  if (there.isSymbolicLink()) {
    return `link ${readlinkSync(file)}`;
  }

  return there.isDirectory() ? "folder" : `file ${readFileSync(file, "utf-8")}`;
};

/** Every file, folder and link below `dir`, and what each says. */
export const treeOf = (dir: string) => {
  const tree = new Map<string, string>();
  const left = isFolder(dir) ? [dir] : [];

  for (const each of left) {
    for (const name of readdirSync(each)) {
      const file = path.join(each, name);
      const says = saysAt(file) ?? "";
      tree.set(file, says);

      if (says === "folder") {
        left.push(file);
      }
    }
  }

  return tree;
};

/** The place on `m` where what was taken off is. */
export const asideDir = (m: FakeMachine) =>
  path.join(m.home, ".config", "devbox", "skills-aside");

const usual = Effect.runSync(Disk);

/** A disk where what was taken off `m` is on another one than the skills, so no rename goes between them. */
export const twoDisks = (m: FakeMachine) => {
  const isAside = (at: string) =>
    at.includes("/proc/self/fd/") || at.startsWith(asideDir(m));

  return {
    ...usual,
    rename: (from, to) => {
      if (isAside(from) !== isAside(to)) {
        throw Object.assign(new Error("EXDEV"), { code: "EXDEV" });
      }

      renameSync(from, to);
    },
  } satisfies DiskCalls;
};

/** The ids of what was taken off `m` and is there still, whether or not it can be put back yet. */
export const asideIds = (m: FakeMachine) =>
  (orNull(() => readdirSync(asideDir(m))) ?? []).filter((name) =>
    /^[0-9a-f]{16}$/u.test(name)
  );

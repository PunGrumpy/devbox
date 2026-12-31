import { mkdirSync, statSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";

import type { ServeConfig } from "@devbox/machine/config.ts";
import { Output, plural } from "@devbox/machine/output.ts";
import type { SkillRefs } from "@devbox/machine/skill-refs.ts";
import { readAddedSkills, skillLinksFile } from "@devbox/machine/skills.ts";
import { Effect, FileSystem, Result } from "effect";

import { itself, orNull, realOf } from "../clean/folder.ts";
import { claudeHomesHere } from "./claude-homes-here.ts";
import { claudeHomes, defaultClaudeHome } from "./instructions.ts";
import { t3SettingsPath } from "./plan.ts";
import {
  holdPressed,
  linkAt,
  NONE_PRESSED,
  pressedWithout,
  readPressed,
  writePressed,
} from "./pressed-links.ts";
import type { Pressed } from "./pressed-links.ts";
import {
  addedSkillNames,
  SkillLink,
  skillLink,
  skillsDir,
} from "./skill-links.ts";

const isThere = (folder: string) =>
  orNull(() => statSync(folder).isDirectory()) === true;

const heldSkills = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const entries = yield* fs
      .readDirectoryEntries(dir)
      .pipe(Effect.orElseSucceed(() => []));

    return entries.flatMap((entry) =>
      entry.type === "Directory" && !entry.name.startsWith(".")
        ? [entry.name]
        : []
    );
  });

/** The names of the skills of `refs` that stand in the default Claude home. */
export const namesAdded = (data: string, refs: SkillRefs) =>
  Effect.map(heldSkills(skillsDir(defaultClaudeHome(data))), (held) =>
    addedSkillNames(refs, held)
  );

/** The names of the skills that were chosen through devbox and stand in the default Claude home. */
export const chosenSkills = (data: string) =>
  Effect.flatMap(readAddedSkills(data), ({ refs }) => namesAdded(data, refs));

/** The Claude homes that get the skills chosen through devbox, but for the default one, which has them. */
export const homesForChosen = (
  { baseDir, data }: { readonly baseDir: string; readonly data: string },
  home: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const settings = yield* fs
      .readFileString(t3SettingsPath(baseDir))
      .pipe(Effect.option);

    const usual = realOf(defaultClaudeHome(data));

    return claudeHomes(settings, home, data).filter(
      (dir) => realOf(dir) !== usual
    );
  });

/** The names of the links in `into` that say what devbox writes for a skill in `dir`. */
export const ownLinksIn = (into: string, dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const entries = yield* fs
      .readDirectoryEntries(into)
      .pipe(Effect.orElseSucceed(() => []));

    return entries.flatMap(({ name, type }) =>
      type === "SymbolicLink" &&
      linkAt(path.join(into, name)) === path.join(dir, name)
        ? [name]
        : []
    );
  });

const make = (file: string, to: string) =>
  orNull(() => {
    mkdirSync(path.dirname(file), { recursive: true });
    symlinkSync(to, file);

    return true;
  }) ?? false;

const takeOff = (file: string) =>
  orNull(() => {
    unlinkSync(file);

    return true;
  }) ?? false;

const isPressedIn = (
  pressed: Result.Result<Pressed, unknown>,
  home: string,
  name: string
) =>
  Result.match(pressed, {
    onFailure: () => true,
    onSuccess: (homes) => homes.get(realOf(home))?.has(name) === true,
  });

const doneTo = (file: string, own: string, does: SkillLink) =>
  SkillLink.$match(does, {
    Leave: () => Effect.succeed(false),
    NotOurs: () =>
      Effect.gen(function* () {
        const out = yield* Output;

        yield* out.warn(
          `skills: left ${file} alone, it is not a link devbox made`
        );

        return false;
      }),
    Link: () => Effect.sync(() => make(file, own)),
    Unlink: () => Effect.sync(() => takeOff(file)),
  });

const linkChosen = (
  config: Pick<ServeConfig, "baseDir" | "data">,
  home: string,
  pressed: Result.Result<Pressed, unknown>
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const dir = skillsDir(defaultClaudeHome(config.data));
    const wanted = yield* chosenSkills(config.data);

    const changed = yield* Effect.filter(
      yield* homesForChosen(config, home),
      (other) =>
        Effect.gen(function* () {
          const into = skillsDir(other);
          const names = new Set([...wanted, ...(yield* ownLinksIn(into, dir))]);

          const changes = yield* Effect.filter([...names], (name) => {
            const file = path.join(into, name);
            const own = path.join(dir, name);

            const now = {
              says: linkAt(file),
              isThere: itself(file) !== null,
              isSame: isThere(file) && realOf(file) === realOf(own),
            };

            return doneTo(
              file,
              own,
              skillLink(now, own, {
                isChosen: wanted.includes(name),
                isPressed: isPressedIn(pressed, other, name),
              })
            );
          });

          return changes.length > 0;
        })
    );

    yield* out.log(
      changed.length === 0
        ? "skill links: up to date"
        : `skill links: ${plural(wanted.length, "skill")} in ${changed.map(skillsDir).join(", ")}`
    );

    return changed;
  });

const isOwnFolder = (dir: string) => itself(dir)?.isDirectory() ?? true;

const linkPressed = (home: string, pressed: Pressed) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const homes = new Set(
      pressed.size === 0
        ? []
        : (yield* claudeHomesHere(home)).map(({ dir }) => realOf(dir))
    );

    const missing = [...pressed].flatMap(([each, links]) => {
      const into = skillsDir(each);

      const gone = [...links].filter(
        ([name, to]) => itself(path.join(into, name)) === null && isThere(to)
      );

      return homes.has(each) && gone.length > 0 ? [{ each, gone, into }] : [];
    });

    const changed: string[] = [];
    let made = 0;

    for (const { each, gone, into } of missing) {
      if (isOwnFolder(into)) {
        const again = gone.filter(([name, to]) =>
          make(path.join(into, name), to)
        );

        made += again.length;
        changed.push(...(again.length > 0 ? [each] : []));
      } else {
        yield* out.warn(
          `skills: made no link in ${into}, since it is not a folder of its own`
        );
      }
    }

    if (made > 0) {
      yield* out.log(
        `skill links: made ${plural(made, "link")} again that a person had made on the hub`
      );
    }

    return changed;
  });

/**
 * Links skills into the `skills` of Claude homes. A skill chosen through devbox goes in every home but
 * the default one, where `npx skills` wrote the one copy that all of them then read. `forClaude` says
 * whether they are chosen for Claude at all. A link a person made with a press on the hub is made again
 * where it is gone and its skill is not.
 *
 * It takes off only a link with the text devbox writes, once its skill is no longer chosen and no press
 * asked for it. What else has the name of a chosen skill is the person's own and stays, with a line that
 * says so, unless it ends at the same folder. Returns how many homes changed.
 */
export const linkSkills = (
  config: Pick<ServeConfig, "baseDir" | "data">,
  home: string,
  forClaude: boolean
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const file = skillLinksFile(config.data);

    const isReady =
      itself(file) === null || (yield* holdPressed(config.data, true)) === null;

    const pressed = isReady ? readPressed(config.data) : Result.fail("held");

    if (Result.isFailure(pressed)) {
      yield* out.warn(
        `skills: cannot read ${file}, so no link to a skill is taken off, and none that a person made on the hub is made again`
      );
    }

    const again = yield* linkPressed(
      home,
      Result.getOrElse(pressed, () => NONE_PRESSED)
    );

    const chosen = forClaude ? yield* linkChosen(config, home, pressed) : [];

    return new Set([...again, ...chosen.map(realOf)]).size;
  }).pipe(Effect.scoped);

const foldersIn = (pressed: Pressed) =>
  new Set(
    [...pressed.values()].flatMap((links) =>
      [...links.values()].filter(isThere)
    )
  );

/**
 * Runs `remove`, which takes skills off, and then takes off every link that a press made to a folder
 * that went with it. A link that something else took the place of stays.
 */
export const removingPressed = <A, E, R>(
  data: string,
  remove: Effect.Effect<A, E, R>
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const file = skillLinksFile(data);

    if (itself(file) === null) {
      return yield* remove;
    }

    const before = foldersIn(
      Result.getOrElse(readPressed(data), () => NONE_PRESSED)
    );

    const removed = yield* remove;
    const gone = new Set([...before].filter((folder) => !isThere(folder)));

    if (gone.size === 0) {
      return removed;
    }

    const isHeld = (yield* holdPressed(data, true)) === null;
    const pressed = isHeld ? readPressed(data) : Result.fail("held");

    if (Result.isFailure(pressed)) {
      yield* out.warn(
        `skills: cannot read ${file}, so links to ${plural(gone.size, "skill")} that went stay`
      );

      return removed;
    }

    const left = pressedWithout(pressed.success, (home, name, to) => {
      const link = path.join(skillsDir(home), name);

      return gone.has(to) && (linkAt(link) !== to || takeOff(link));
    });

    yield* writePressed(data, left).pipe(
      Effect.catch(({ message }) =>
        out.warn(`skills: cannot write ${file}: ${message}`)
      )
    );

    return removed;
  }).pipe(Effect.scoped);

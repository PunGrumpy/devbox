import { mkdirSync, symlinkSync, unlinkSync } from "node:fs";
import path from "node:path";

import type { NotLinked } from "@devbox/daemon/skills.ts";
import { t3BaseDir } from "@devbox/daemon/t3-reader.ts";
import type {
  Left,
  LinkAct,
  LinkTold,
  Places,
} from "@devbox/machine/skill-link.ts";
import type { Broken } from "@devbox/machine/skills-list.ts";
import { Effect, Result } from "effect";

import { itself, realOf } from "../clean/folder.ts";
import type { Home } from "./claude-homes-here.ts";
import { defaultClaudeHome } from "./instructions.ts";
import { chosenSkills, homesForChosen } from "./link-skills.ts";
import {
  linkAt,
  pressedText,
  readPressed,
  writePressed,
} from "./pressed-links.ts";
import type { Pressed } from "./pressed-links.ts";
import { attempt } from "./skill-folders.ts";
import { skillsDir } from "./skill-links.ts";

/** What a press needs to know of one skill in the list. */
export interface Linkable {
  readonly name: string;
  readonly broken: Broken | null;
  /** The accounts that see it. */
  readonly accounts: readonly string[];
  /** The real path of its folder where every account may read it, or null where there is none. */
  readonly folder: string | null;
  /** The accounts that see it by a link a press made. */
  readonly linkedFor: readonly string[];
}

/** A link a press made that is still there, and the skill of the list it leads to. */
export interface PressedLink {
  readonly home: string;
  readonly name: string;
  readonly row: string;
}

/** A Claude home to link into, by its real path, and the accounts of the request that use it. */
export interface Into {
  readonly home: string;
  readonly accounts: readonly {
    readonly at: number;
    readonly account: string;
  }[];
}

/** What stands at `places` in `all`, each with its place, or null where one of them is past the end. */
export const pickedOf = <A>(places: Places, all: readonly A[]) => {
  const every = [...all.entries()];

  if (places === "all") {
    return every;
  }

  const some = every.filter(([at]) => places.includes(at));

  return some.length === places.length ? some : null;
};

/** The homes of the accounts that were picked, each once. */
export const intoOf = (
  picked: readonly (readonly [number, string])[],
  homes: readonly Home[]
) => {
  const into = new Map<string, { at: number; account: string }[]>();

  for (const [at, account] of picked) {
    for (const each of homes) {
      if (each.account === account) {
        const home = realOf(each.dir);
        into.set(home, [...(into.get(home) ?? []), { account, at }]);
      }
    }
  }

  return [...into].map(
    ([home, accounts]) => ({ accounts, home }) satisfies Into
  );
};

const counting = (act: LinkAct) => {
  const skills = new Set<string>();
  const accounts = new Map<number, number>();
  const left = new Map<Left, number>();

  return {
    done: (into: Into, skill: string) => {
      skills.add(skill);

      for (const { at } of into.accounts) {
        accounts.set(at, (accounts.get(at) ?? 0) + 1);
      }
    },
    leave: (into: Into, why: Left) => {
      left.set(why, (left.get(why) ?? 0) + into.accounts.length);
    },
    told: () =>
      ({
        act,
        skills: skills.size,
        accounts: [...accounts]
          .toSorted(([a], [b]) => a - b)
          .map(([at, count]) => ({ at, count })),
        left: Object.fromEntries(left),
      }) satisfies LinkTold,
  };
};

const EVERY = 500;

const eachOf = <A>(all: readonly A[], act: (one: A) => void) =>
  Effect.gen(function* () {
    for (const [at, one] of all.entries()) {
      if (at % EVERY === 0) {
        yield* Effect.yieldNow;
      }

      act(one);
    }
  });

type Picked = readonly (readonly [number, Linkable])[];

const whyLeft = (
  { accounts: into, home }: Into,
  { accounts, broken, folder, name }: Linkable
) => {
  if (into.some(({ account }) => accounts.includes(account))) {
    return "seen";
  }

  if (folder === null) {
    return broken === null ? "own" : "broken";
  }

  return itself(path.join(skillsDir(home), name)) === null ? null : "there";
};

const isOwnFolder = (dir: string) => {
  const there = itself(dir);

  return there === null || there.isDirectory();
};

const withLinks = (
  pressed: Pressed,
  links: readonly Wanted[],
  has: (home: Map<string, string>, link: Wanted) => void
) => {
  const next = new Map(
    [...pressed].map(([home, some]) => [home, new Map(some)])
  );

  for (const link of links) {
    const home = next.get(link.into.home) ?? new Map<string, string>();
    has(home, link);
    next.set(link.into.home, home);
  }

  return next satisfies Pressed;
};

interface Wanted {
  readonly into: Into;
  readonly name: string;
  readonly to: string;
}

const write = (data: string, pressed: Pressed) =>
  Effect.match(writePressed(data, pressed), {
    onFailure: () => false,
    onSuccess: () => true,
  });

/**
 * Links each of `rows` into each home that misses it, and writes the links down first, so that a run
 * that is cut off is finished by the next `devbox up`. A link goes only where nothing has its name, in
 * a `skills` that is a folder of its own or not there yet. All else is left and counted.
 */
export const linkRows = (data: string, homes: readonly Into[], rows: Picked) =>
  Effect.gen(function* () {
    const pressed = readPressed(data);

    if (Result.isFailure(pressed)) {
      return Result.fail<NotLinked>("unreadable");
    }

    const { done, leave, told } = counting("link");
    const wanted: Wanted[] = [];

    for (const into of homes) {
      const isApart = !isOwnFolder(skillsDir(into.home));

      yield* eachOf(rows, ([, row]) => {
        const why = whyLeft(into, row);

        if (why !== null && !(isApart && why === "there")) {
          leave(into, why);
        } else if (isApart) {
          leave(into, "apart");
        } else if (row.folder !== null) {
          wanted.push({
            into,
            name: row.name,
            to: pressedText(data, row.folder),
          });
        }
      });
    }

    const all = withLinks(pressed.success, wanted, (home, { name, to }) => {
      home.set(name, to);
    });

    if (wanted.length === 0) {
      return Result.succeed(told());
    }

    if (!(yield* write(data, all))) {
      return Result.fail<NotLinked>("unwritten");
    }

    const failed: Wanted[] = [];

    yield* eachOf(wanted, (link) => {
      const dir = skillsDir(link.into.home);

      const made = attempt(() => {
        mkdirSync(dir, { recursive: true });
        symlinkSync(link.to, path.join(dir, link.name));

        return true;
      });

      if (Result.isSuccess(made)) {
        done(link.into, link.name);
      } else {
        leave(link.into, "failed");
        failed.push(link);
      }
    });

    if (failed.length > 0) {
      yield* write(
        data,
        withLinks(all, failed, (home, { name }) => {
          home.delete(name);
        })
      );
    }

    return Result.succeed(told());
  });

const undo = (file: string, own: string | null) =>
  Result.isSuccess(
    attempt(() => {
      unlinkSync(file);

      if (own !== null) {
        symlinkSync(own, file);
      }

      return true;
    })
  );

interface Taken {
  readonly file: string;
  readonly own: string | null;
  readonly to: string;
}

const putBack = ({ file, own, to }: Taken) =>
  attempt(() => {
    if (own !== null) {
      unlinkSync(file);
    }

    symlinkSync(to, file);

    return true;
  });

/**
 * Takes back links a press made: of `rows`, or every one for null. It removes a link only while it says
 * what the press wrote. Where devbox links that skill too, since it was chosen, its own link comes in the
 * place of that one. A link a person changed or removed is theirs, and only forgotten. Where that
 * cannot be written down, every link is put back, since the next `devbox up` would make them again.
 */
export const unlinkRows = (
  home: string,
  data: string,
  homes: readonly Into[],
  {
    pressed: there,
    rows,
  }: {
    readonly pressed: readonly PressedLink[];
    readonly rows: Picked | null;
  }
) =>
  Effect.gen(function* () {
    const read = readPressed(data);

    if (Result.isFailure(read)) {
      return Result.fail<NotLinked>("unreadable");
    }

    const { done, leave, told } = counting("unlink");
    const names = new Set(rows?.map(([, { name }]) => name));
    const chosen = new Set(yield* chosenSkills(data));
    const baseDir = yield* t3BaseDir(home);

    const forChosen = new Set(
      (yield* homesForChosen({ baseDir, data }, home)).map(realOf)
    );

    const next = new Map(read.success);
    const taken: Taken[] = [];

    for (const into of homes) {
      const links = new Map(next.get(into.home));

      const rowOf = new Map(
        there.flatMap((link) =>
          link.home === into.home ? [[link.name, link.row] as const] : []
        )
      );

      const asked = [...links].filter(
        ([name]) => rows === null || names.has(rowOf.get(name) ?? name)
      );

      const found = new Set(asked.map(([name]) => rowOf.get(name) ?? name));

      for (const name of names) {
        if (!found.has(name)) {
          leave(into, "not-linked");
        }
      }

      yield* eachOf(asked, ([name, to]) => {
        const file = path.join(skillsDir(into.home), name);
        const isChosen = chosen.has(name) && forChosen.has(into.home);

        const own = isChosen
          ? path.join(skillsDir(defaultClaudeHome(data)), name)
          : null;

        if (linkAt(file) !== to) {
          links.delete(name);
          leave(into, itself(file) === null ? "not-linked" : "replaced");
        } else if (undo(file, own)) {
          links.delete(name);
          taken.push({ file, own, to });

          if (isChosen) {
            leave(into, "chosen");
          } else {
            done(into, rowOf.get(name) ?? name);
          }
        } else {
          leave(into, "failed");
        }
      });

      next.set(into.home, links);
    }

    if (yield* write(data, next)) {
      return Result.succeed(told());
    }

    yield* eachOf(taken, (link) => {
      putBack(link);
    });

    return Result.fail<NotLinked>("unwritten");
  });

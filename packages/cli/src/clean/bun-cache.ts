import { randomBytes } from "node:crypto";
import { closeSync, fstatSync, mkdirSync, readdirSync } from "node:fs";
import path from "node:path";

import { orNull } from "./folder.ts";
import {
  deleteIn,
  moveInto,
  openFolder,
  openIn,
  pathIn,
  surveyOf,
} from "./handles.ts";

/** The packages in bun's cache, by their path in it: those some project links to, and those none does. */
export interface Packages {
  readonly free: readonly string[];
  readonly needed: readonly string[];
}

const isPackage = (name: string) => name.includes("@@@");

const foldersIn = (dir: string) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? [entry.name] : []
  );

const packagesIn = (dir: string) =>
  foldersIn(dir).flatMap((name) => {
    if (isPackage(name)) {
      return [name];
    }

    return name.startsWith("@")
      ? foldersIn(path.join(dir, name))
          .filter(isPackage)
          .map((inner) => `${name}/${inner}`)
      : [];
  });

const within = <A>(dir: string, act: (folder: number) => A) => {
  const folder = openFolder(dir);

  if (folder === null) {
    return null;
  }

  try {
    return act(folder);
  } finally {
    closeSync(folder);
  }
};

const isFree = (parent: number, name: string, uid: number) => {
  const folder = openIn(parent, name);

  if (folder === null) {
    return false;
  }

  try {
    return surveyOf(folder, uid, true) === null;
  } finally {
    closeSync(folder);
  }
};

const splitOf = (cache: string, name: string) => {
  const whole = path.join(cache, name);

  return { dir: path.dirname(whole), base: path.basename(whole) };
};

/**
 * Sorts the packages of bun's cache. A project shares each file of a package with the cache, as a
 * second name of it, so a package with one such file is needed: without it the next install would
 * fetch and store it again. Null where the cache cannot be read.
 */
export const packagesOf = (cache: string, uid: number) =>
  orNull(() => {
    const all = packagesIn(cache);

    const free = all.filter((name) => {
      const { base, dir } = splitOf(cache, name);

      return within(dir, (parent) => isFree(parent, base, uid)) === true;
    });

    const isGoing = new Set(free);

    return {
      free,
      needed: all.filter((name) => !isGoing.has(name)),
    } satisfies Packages;
  });

export const ASIDE = ".devbox-clearing-";

export const asideName = () => `${ASIDE}${randomBytes(6).toString("hex")}`;

/**
 * Takes the packages out of bun's cache that still nobody links to, first aside and then for good, and
 * says how many went. A project that began to use one in the meantime gets it back.
 */
export const clearPackages = (
  cache: string,
  {
    aside,
    names,
    uid,
  }: { aside: string; names: readonly string[]; uid: number }
) =>
  within(cache, (root) => {
    mkdirSync(pathIn(root, aside), { mode: 0o700 });
    const going = openIn(root, aside);

    if (going === null) {
      return 0;
    }

    try {
      const gone = names.filter((name) => {
        const { base, dir } = splitOf(cache, name);

        const went = within(dir, (parent) => {
          if (!isFree(parent, base, uid) || !moveInto(parent, base, going)) {
            return false;
          }

          if (!isFree(going, base, uid)) {
            moveInto(going, base, parent);

            return false;
          }

          const inner = openIn(going, base);
          const inode = inner === null ? 0 : fstatSync(inner).ino;

          if (inner !== null) {
            closeSync(inner);
          }

          return deleteIn(going, base, inode);
        });

        return went === true;
      });

      return gone.length;
    } finally {
      closeSync(going);
      dropAside(cache, aside);
    }
  }) ?? 0;

/** Deletes what a clear that was stopped left aside in bun's cache. No project uses a package that is there. */
export const dropAside = (cache: string, aside: string) =>
  within(cache, (root) => {
    const folder = openIn(root, aside);

    if (folder === null) {
      return true;
    }

    const { ino } = fstatSync(folder);
    closeSync(folder);

    return deleteIn(root, aside, ino);
  }) === true;

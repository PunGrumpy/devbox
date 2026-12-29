import { readdirSync, readlinkSync } from "node:fs";
import path from "node:path";

import { isIn, orNull, textOf } from "./folder.ts";

/** What the processes of this machine hold open, and where something is mounted. */
export interface Held {
  readonly paths: ReadonlySet<string>;
  readonly mounts: readonly string[];
}

interface Mount {
  readonly device: string;
  readonly root: string;
  readonly at: string;
}

const MOUNT = /^\d+ \d+ (?<device>\S+) (?<root>\S+) (?<at>\S+)/gmu;

const unescaped = (text: string) =>
  text.replaceAll(/\\(?<code>[0-7]{3})/gu, (_, code: string) =>
    String.fromCodePoint(Number.parseInt(code, 8))
  );

const mountsOf = (listed: string) =>
  [...listed.matchAll(MOUNT)].map(
    ({ groups = {} }) =>
      ({
        device: groups.device ?? "",
        root: unescaped(groups.root ?? ""),
        at: unescaped(groups.at ?? ""),
      }) satisfies Mount
  );

const MAPPED = / (?<file>\/[^\n]+)$/gmu;

const alive = (file: string) => file.replace(/ \(deleted\)$/u, "");

/**
 * What every process holds: its folder, its program, its open files and what it has mapped, or null
 * where the table of processes cannot be read. A sandbox or a container can show a folder of this
 * machine under another name, so a mount of theirs counts as the folder it shows.
 */
export const heldNow = (proc: string) => {
  const own = textOf(path.join(proc, "self", "mountinfo"));

  const pids = (orNull(() => readdirSync(proc)) ?? []).filter((name) =>
    /^\d+$/u.test(name)
  );

  if (own === null || pids.length === 0) {
    return null;
  }

  const mine = mountsOf(own);
  const known = new Set(mine.map(({ at }) => at));
  const read = new Set([own]);
  const paths = new Set<string>();

  const addLink = (file: string) => {
    const target = orNull(() => readlinkSync(file));

    if (target?.startsWith("/") === true) {
      paths.add(alive(target));
    }
  };

  const addMounts = (listed: string) => {
    for (const { device, root } of mountsOf(listed)) {
      for (const each of mine) {
        if (each.device === device && isIn(root, each.root)) {
          const shown = path.join(each.at, path.relative(each.root, root));

          if (!known.has(shown)) {
            paths.add(shown);
          }
        }
      }
    }
  };

  for (const pid of pids) {
    const of = path.join(proc, pid);

    for (const name of ["cwd", "exe", "root"]) {
      addLink(path.join(of, name));
    }

    for (const fd of orNull(() => readdirSync(path.join(of, "fd"))) ?? []) {
      addLink(path.join(of, "fd", fd));
    }

    for (const { groups } of (textOf(path.join(of, "maps")) ?? "").matchAll(
      MAPPED
    )) {
      paths.add(alive(groups?.file ?? "/"));
    }

    const listed = textOf(path.join(of, "mountinfo")) ?? own;

    if (!read.has(listed)) {
      read.add(listed);
      addMounts(listed);
    }
  }

  return { paths, mounts: [...known] } satisfies Held;
};

export const holds = ({ paths }: Held, dir: string) =>
  [...paths].some((file) => isIn(file, dir));

export const hasMount = ({ mounts }: Held, dir: string) =>
  mounts.some((at) => isIn(at, dir));

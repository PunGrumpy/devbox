import {
  chmodSync,
  closeSync,
  lstatSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  utimesSync,
} from "node:fs";
import path from "node:path";

import type { DiskCalls } from "@devbox/machine/safe-folder.ts";

const MODES = 0o1000;

const OWNER_WRITES = 0o700;

const statOf = (at: string) => {
  const found = lstatSync(at);

  if (found.isSymbolicLink()) {
    return { kind: "link", mode: 0, mtime: found.mtime } as const;
  }

  const kind = found.isDirectory() ? "folder" : "file";

  if (kind === "file" && !found.isFile()) {
    throw new Error("devbox copies only files, folders and links");
  }

  return { kind, mode: found.mode % MODES, mtime: found.mtime } as const;
};

/** Copies the file, link or whole folder at `from` to `to`, where nothing is, with modes and times. */
export const copyTree: (disk: DiskCalls, from: string, to: string) => void = (
  disk,
  from,
  to
) => {
  const { kind, mode, mtime } = statOf(from);

  if (kind === "link") {
    disk.symlink(readlinkSync(from), to);

    return;
  }

  if (kind === "file") {
    const fd = disk.create(to, mode);

    try {
      disk.write(fd, readFileSync(from));
      disk.sync(fd);
    } finally {
      closeSync(fd);
    }
  } else {
    disk.makeFolder(to);
    chmodSync(to, OWNER_WRITES);

    for (const name of readdirSync(from)) {
      copyTree(disk, path.join(from, name), path.join(to, name));
    }

    chmodSync(to, mode);
  }

  utimesSync(to, mtime, mtime);
};

/** Whether two places hold the same files, folders and links, byte for byte and with the same modes. */
export const isSameTree: (a: string, b: string) => boolean = (a, b) => {
  const [one, two] = [statOf(a), statOf(b)];

  if (one.kind !== two.kind || one.mode !== two.mode) {
    return false;
  }

  if (one.kind === "link") {
    return readlinkSync(a) === readlinkSync(b);
  }

  if (one.kind === "file") {
    return readFileSync(a).equals(readFileSync(b));
  }

  const names = readdirSync(a).toSorted();
  const others = readdirSync(b).toSorted();

  return (
    names.length === others.length &&
    names.every(
      (name, at) =>
        name === others[at] &&
        isSameTree(path.join(a, name), path.join(b, name))
    )
  );
};

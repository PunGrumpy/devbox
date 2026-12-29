import { dlopen, FFIType } from "bun:ffi";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  lstatSync,
  openSync,
  readdirSync,
  readFileSync,
} from "node:fs";

import type { Reason } from "@devbox/machine/storage.ts";

import { orNull } from "./folder.ts";

const { i32, ptr, u32 } = FFIType;

const inLibc = () =>
  dlopen("libc.so.6", {
    openat: { args: [i32, ptr, i32], returns: i32 },
    unlinkat: { args: [i32, ptr, i32], returns: i32 },
    renameat2: { args: [i32, ptr, i32, ptr, u32], returns: i32 },
  }).symbols;

let loaded: ReturnType<typeof inLibc> | undefined;

const libc = () => {
  loaded ??= inLibc();

  return loaded;
};

type Name = string | Uint8Array;

const inC = (name: Name) =>
  Buffer.concat([Buffer.from(name), Buffer.from([0])]);

const CLOSE_ON_EXEC = 0o200_0000;

const FOLDER =
  constants.O_RDONLY +
  constants.O_DIRECTORY +
  constants.O_NOFOLLOW +
  CLOSE_ON_EXEC;

const A_FOLDER = 0x2_00;

const NEVER_OVER_ANOTHER = 1;

const OWNER_ALL = 0o700;

/** Opens the folder `name` in the open folder `parent`, or null. A link there is not followed. */
export const openIn = (parent: number, name: Name) => {
  const opened = libc().openat(parent, inC(name), FOLDER);

  return opened < 0 ? null : opened;
};

/** Opens `dir` from the root down, one folder at a time, or null where a link stands on the way. */
export const openFolder = (dir: string) => {
  let at: number | null = openSync("/", constants.O_RDONLY);

  for (const part of dir.split("/").filter((each) => each !== "")) {
    const next: number | null = openIn(at, part);
    closeSync(at);

    if (next === null) {
      return null;
    }

    at = next;
  }

  return at;
};

/** Gives `name` in `parent` the name `to`, and says whether it did. Never over something that is there. */
export const renameIn = (parent: number, name: string, to: string) =>
  libc().renameat2(parent, inC(name), parent, inC(to), NEVER_OVER_ANOTHER) ===
  0;

/** Moves `name` out of `from` and into the open folder `to`, and never over something that is there. */
export const moveInto = (from: number, name: string, to: number) =>
  libc().renameat2(from, inC(name), to, inC(name), NEVER_OVER_ANOTHER) === 0;

const here = (folder: number) => `/proc/self/fd/${folder}`;

/** A path to `name` in the open folder `parent`, wherever that folder is now. */
export const pathIn = (parent: number, name: string) =>
  `${here(parent)}/${name}`;

const mountOf = (folder: number) =>
  /^mnt_id:\s*(?<id>\d+)/mu.exec(
    readFileSync(`/proc/self/fdinfo/${folder}`, "utf-8")
  )?.groups?.id;

type Trouble = Extract<Reason, "mounted" | "not-yours" | "unsure">;

interface Seen {
  readonly mount: string | undefined;
  readonly uid: number;
}

const troubleHere = (folder: number, { mount, uid }: Seen) => {
  if (mountOf(folder) !== mount) {
    return "mounted";
  }

  return fstatSync(folder).uid === uid ? null : "not-yours";
};

type Found = Trouble | "linked" | null;

const surveyed: (folder: number, seen: Seen, linked: boolean) => Found = (
  folder,
  seen,
  linked
) => {
  const entries = orNull(() =>
    readdirSync(here(folder), { withFileTypes: true })
  );

  if (entries === null) {
    return "unsure";
  }

  const trouble = entries.length === 0 ? null : troubleHere(folder, seen);

  if (trouble !== null) {
    return trouble;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      const inner = openIn(folder, entry.name);

      if (inner === null) {
        return "unsure";
      }

      try {
        const found = surveyed(inner, seen, linked);

        if (found !== null) {
          return found;
        }
      } finally {
        closeSync(inner);
      }
    } else if (linked && lstatSync(pathIn(folder, entry.name)).nlink > 1) {
      return "linked";
    }
  }

  return null;
};

/**
 * What would keep an open folder from being deleted whole: another mount in it, a folder of another
 * user, or one that cannot be read. With `linked`, also a file that has a second name somewhere. A
 * bind mount has the device number of what it shows, so the mount of each handle is compared.
 */
export const surveyOf = (folder: number, uid: number, linked = false) =>
  orNull(() => ({
    trouble: surveyed(folder, { mount: mountOf(folder), uid }, linked),
  }))?.trouble;

const openToMe = (folder: number) => {
  const { mode, uid } = fstatSync(folder);

  if (uid === process.getuid?.() && mode % 0o1000 < OWNER_ALL) {
    fchmodSync(folder, OWNER_ALL);
  }
};

const emptied: (folder: number, mount: string | undefined) => boolean = (
  folder,
  mount
) => {
  openToMe(folder);
  let isEmpty = true;

  for (const name of readdirSync(here(folder), { encoding: "buffer" })) {
    if (libc().unlinkat(folder, inC(name), 0) !== 0) {
      isEmpty = deleted(folder, name, mount) && isEmpty;
    }
  }

  return isEmpty;
};

const deleted = (
  parent: number,
  name: Name,
  mount: string | undefined,
  inode?: number
) => {
  const folder = openIn(parent, name);

  if (folder === null) {
    return false;
  }

  try {
    if (
      (inode !== undefined && fstatSync(folder).ino !== inode) ||
      mountOf(folder) !== mount ||
      !emptied(folder, mount)
    ) {
      return false;
    }
  } finally {
    closeSync(folder);
  }

  return libc().unlinkat(parent, inC(name), A_FOLDER) === 0;
};

/**
 * Deletes the folder `name` of the open folder `parent` and all in it, by handle, so nobody can put a
 * link in the way, and says whether it all went. What is on another mount stays. `inode` is the
 * folder that was judged, and another one under that name stays too.
 */
export const deleteIn = (parent: number, name: string, inode: number) =>
  orNull(() => deleted(parent, name, mountOf(parent), inode)) ?? false;

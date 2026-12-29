import { createHash } from "node:crypto";
import {
  closeSync,
  constants,
  fchmodSync,
  fstatSync,
  fsyncSync,
  linkSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import type { Stats } from "node:fs";
import { userInfo } from "node:os";
import path from "node:path";

import { Context, Option, Schema } from "effect";

/** The calls that change a disk, one step each, so a test can end a run between any two. */
export interface DiskCalls {
  readonly makeFolder: (at: string) => void;
  /** Makes a file where there is nothing, not even a link, and gives its handle. */
  readonly create: (at: string, mode: number) => number;
  readonly write: (fd: number, bytes: Uint8Array) => void;
  readonly sync: (fd: number) => void;
  readonly rename: (from: string, to: string) => void;
  readonly link: (from: string, to: string) => void;
  readonly symlink: (target: string, at: string) => void;
  readonly unlink: (at: string) => void;
  readonly removeFolder: (at: string) => void;
}

const together = (...flags: readonly number[]) =>
  flags.reduce((all, flag) => all + flag, 0);

const FOLDER = together(constants.O_RDONLY, constants.O_DIRECTORY);

const OWN_FOLDER = together(FOLDER, constants.O_NOFOLLOW);

const NEW_FILE = together(
  constants.O_WRONLY,
  constants.O_CREAT,
  constants.O_EXCL,
  constants.O_NOFOLLOW
);

const READ_THROUGH = together(constants.O_RDONLY, constants.O_NONBLOCK);

const READ_FILE = together(READ_THROUGH, constants.O_NOFOLLOW);

/** The disk, which a test takes the place of. */
export const Disk = Context.Reference<DiskCalls>("devbox/machine/Disk", {
  defaultValue: () => ({
    makeFolder: (at) => {
      mkdirSync(at, { mode: 0o700 });
    },
    create: (at, mode) => {
      const fd = openSync(at, NEW_FILE, mode);
      fchmodSync(fd, mode);

      return fd;
    },
    write: (fd, bytes) => {
      writeFileSync(fd, bytes);
    },
    sync: fsyncSync,
    rename: renameSync,
    link: linkSync,
    symlink: symlinkSync,
    unlink: unlinkSync,
    removeFolder: (at) => {
      rmSync(at, { force: true, recursive: true });
    },
  }),
});

const Errno = Schema.Struct({ code: Schema.String });

const decodeErrno = Schema.decodeUnknownOption(Errno);

/** What `attempt` gives, or null where the disk answers with one of `codes`. */
export const unless = <A>(codes: readonly string[], attempt: () => A) => {
  try {
    return attempt();
  } catch (error) {
    if (Option.exists(decodeErrno(error), ({ code }) => codes.includes(code))) {
      return null;
    }

    throw error;
  }
};

const OCTAL = 8;

const mayWrite = (digit: number) => Math.floor(digit / 2) % 2 === 1;

const lineOf = (file: string, id: number, column: number) =>
  (unless(["ENOENT", "EACCES"], () => readFileSync(file, "utf-8")) ?? "")
    .split("\n")
    .map((line) => line.split(":"))
    .filter((fields) => fields[column] === String(id));

const isAlone = (names: readonly (string | undefined)[], user: string) =>
  names.every((name) => name === user || name === "");

// WARNING: Ubuntu makes a user's folders writable by the group that is theirs alone, so only a group with somebody else in it counts as somebody else.
const isGroupOf = (gid: number, user: string) => {
  const [group, ...others] = lineOf("/etc/group", gid, 2);

  return (
    group?.[0] === user &&
    others.length === 0 &&
    isAlone(
      [
        ...(group[3] ?? "").split(","),
        ...lineOf("/etc/passwd", gid, 3).map(([name]) => name),
      ],
      user
    )
  );
};

const isOpenToOthers = ({ gid, mode, uid }: Stats) => {
  const me = process.geteuid?.() ?? uid;

  if ((uid !== me && uid !== 0) || mayWrite(mode % OCTAL)) {
    return true;
  }

  const isGroups = mayWrite(Math.floor(mode / OCTAL) % OCTAL);

  return isGroups && gid !== 0 && !isGroupOf(gid, userInfo().username);
};

/** What is at a name in a folder. `why` says what keeps devbox from it. */
export type There =
  | { readonly kind: "nothing" }
  | { readonly kind: "link"; readonly target: string }
  | {
      readonly kind: "file";
      readonly bytes: Buffer;
      readonly mode: number;
      readonly sha256: string;
    }
  | { readonly kind: "other"; readonly why: string };

/** A folder held open, so what is done in it stays in it, whatever comes in its place meanwhile. */
export interface SafeFolder {
  /** How to reach `name` in it. */
  readonly at: (name: string) => string;
  /** Whether its path still leads to it. Always so where the system reaches a folder by its handle. */
  readonly isThere: () => boolean;
  readonly look: (name: string) => There;
  /** Puts what was done in it on the disk for good. */
  readonly sync: () => void;
  readonly close: () => void;
}

/** A folder, or why devbox does not write there. `why` is null where there is no such folder. */
export type Opened =
  | { readonly folder: SafeFolder }
  | { readonly folder: null; readonly why: string | null };

const MOST_BYTES = 64 * 1024 * 1024;

/** The SHA-256 of `bytes` in hexadecimal, as a version names a file. */
export const digestOf = (bytes: Uint8Array | string) =>
  createHash("sha256").update(bytes).digest("hex");

const NOTHING: There = { kind: "nothing" };

const other = (why: string) => ({ why, kind: "other" }) satisfies There;

const fileAt = (at: string, flags = READ_FILE) => {
  const fd = unless(["ENOENT", "ENOTDIR", "ELOOP", "EACCES", "EPERM"], () =>
    openSync(at, flags)
  );

  if (fd === null) {
    return other("devbox may not read it");
  }

  try {
    const stat = fstatSync(fd);

    if (!stat.isFile()) {
      return other("it is not a file");
    }

    if (stat.size > MOST_BYTES) {
      return other("it is over 64 MB");
    }

    const bytes = readFileSync(fd);

    return {
      bytes,
      kind: "file",
      mode: stat.mode % 0o1000,
      sha256: digestOf(bytes),
    } satisfies There;
  } finally {
    closeSync(fd);
  }
};

const lookAt = (at: string) => {
  const stat = unless(["ENOENT"], () => lstatSync(at));

  if (stat === null) {
    return NOTHING;
  }

  if (stat.isSymbolicLink()) {
    const target = unless(["ENOENT", "EINVAL"], () => readlinkSync(at));

    return target === null
      ? other("it changes all the time")
      : ({ target, kind: "link" } satisfies There);
  }

  return stat.isFile() ? fileAt(at) : other("it is not a file");
};

const byHandle = process.platform === "linux";

const isSame = (a: Stats, b: Stats) => a.ino === b.ino && a.dev === b.dev;

const held = (fd: number, dir: string, disk: DiskCalls) => {
  const base = byHandle ? `/proc/self/fd/${fd}` : dir;
  const at = (name: string) => `${base}/${name}`;

  return {
    at,
    isThere: () => {
      const now = unless(["ENOENT", "ENOTDIR"], () => lstatSync(dir));

      return (
        byHandle ||
        (now !== null &&
          realpathSync(dir) === dir &&
          isSame(now, fstatSync(fd)))
      );
    },
    look: (name) => lookAt(at(name)),
    sync: () => {
      disk.sync(fd);
    },
    close: () => {
      closeSync(fd);
    },
  } satisfies SafeFolder;
};

const BARRED = ["ELOOP", "ENOTDIR", "EACCES", "EPERM"];

interface Opening {
  readonly disk: DiskCalls;
  readonly make: boolean;
}

const openIn = (at: string, { disk, make }: Opening) => {
  const open = () => unless(["ENOENT"], () => openSync(at, OWN_FOLDER));
  const there = open();

  if (there !== null || !make) {
    return there;
  }

  unless(["EEXIST"], () => {
    disk.makeFolder(at);
  });

  return open();
};

const shut = (fd: number, why: string | null) => {
  closeSync(fd);

  return { why, folder: null } satisfies Opened;
};

const NO_FOLDER: Opened = { folder: null, why: null };

const enter: (
  fd: number,
  dir: string,
  parts: readonly string[],
  opening: Opening
) => Opened = (fd, dir, [part, ...rest], opening) => {
  if (isOpenToOthers(fstatSync(fd))) {
    return shut(fd, `someone else can write in ${dir}`);
  }

  const folder = held(fd, dir, opening.disk);

  if (part === undefined) {
    return { folder };
  }

  const next = unless(BARRED, () => ({ fd: openIn(folder.at(part), opening) }));
  const nextDir = path.join(dir, part);

  if (next === null) {
    return shut(
      fd,
      folder.look(part).kind === "link"
        ? `${nextDir} is a link`
        : `${nextDir} is not a folder devbox may open`
    );
  }

  closeSync(fd);

  return next.fd === null ? NO_FOLDER : enter(next.fd, nextDir, rest, opening);
};

/**
 * Opens the folder `parts` below `root`, each folder on the way by the handle of the one before it and
 * none through a link. Each has to belong to this user, or to root, and be writable by nobody else.
 * With `make`, one that is missing is made, for this user alone.
 */
export const openSafely = (
  root: string,
  parts: readonly string[],
  opening: Opening
) => {
  const top = unless(["ENOENT"], () => realpathSync(root));

  return top === null
    ? NO_FOLDER
    : enter(openSync(top, FOLDER), top, parts, opening);
};

/** What is at `file` below `root`, read without a link on the way. */
export const lookSafely = (root: string, file: string, disk: DiskCalls) => {
  const parts = file.split("/");
  const name = parts.pop() ?? "";
  const opened = openSafely(root, parts, { disk, make: false });

  if (opened.folder === null) {
    return opened.why === null ? NOTHING : other(opened.why);
  }

  try {
    return opened.folder.look(name);
  } finally {
    opened.folder.close();
  }
};

/**
 * What a program that opens `file` reads, through every link on the way, or null for nothing. It is
 * for a look alone: what a link leads to is never written.
 */
export const readThrough = (file: string) => {
  const there = fileAt(file, READ_THROUGH);

  return there.kind === "file" ? there.bytes : null;
};

/** Makes the file `name` with `bytes`, on the disk for good before this returns. */
export const makeFile = (
  folder: SafeFolder,
  name: string,
  { bytes, mode }: { readonly bytes: Uint8Array; readonly mode: number },
  disk: DiskCalls
) => {
  const fd = disk.create(folder.at(name), mode);

  try {
    disk.write(fd, bytes);
    disk.sync(fd);
  } finally {
    closeSync(fd);
  }
};

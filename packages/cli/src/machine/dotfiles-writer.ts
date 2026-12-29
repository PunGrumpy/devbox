import {
  DOTFILES_PARTS,
  dotfilesFolder,
  Place,
  topOf,
} from "@devbox/machine/dotfiles-here.ts";
import {
  digestOf,
  lookSafely,
  makeFile,
  openSafely,
  unless,
} from "@devbox/machine/safe-folder.ts";
import type {
  DiskCalls,
  SafeFolder,
  There,
} from "@devbox/machine/safe-folder.ts";
import { Schema } from "effect";

/** What stopped devbox from changing dotfiles here. It names files, and never says what one holds. */
export class DotfilesFailed extends Schema.TaggedError<DotfilesFailed>()(
  "DotfilesFailed",
  { message: Schema.String, hint: Schema.optional(Schema.String) }
) {}

/** Where dotfiles go and what they are written with. */
export interface Kit {
  readonly data: string;
  readonly disk: DiskCalls;
  readonly home: string;
}

const Nothing = Schema.Struct({ kind: Schema.Literal("nothing") });

const Link = Schema.Struct({
  kind: Schema.Literal("link"),
  target: Schema.String,
});

/** What was at a file's place when the person was shown it. */
export const Saw = Schema.Union([
  Nothing,
  Link,
  Schema.Struct({ kind: Schema.Literal("file"), sha256: Schema.String }),
]);

export type Saw = typeof Saw.Type;

const Copy = { from: Schema.String, sha256: Schema.String };

/**
 * What goes to a file's place. `top` is for a file the machine loads: the lines at its top are changed
 * and its own below them stay, unless `alone`. `whole` puts a text of its own back above the lines that
 * came since. `from` is a file in the folder devbox keeps dotfiles in.
 */
export const Put = Schema.Union([
  Nothing,
  Link,
  Schema.Struct({ ...Copy, kind: Schema.Literal("file"), mode: Schema.Int }),
  Schema.Struct({ ...Copy, kind: Schema.Literal("whole") }),
  Schema.Struct({
    kind: Schema.Literal("top"),
    text: Schema.String,
    alone: Schema.Boolean,
    orNothing: Schema.Boolean,
  }),
]);

export type Put = typeof Put.Type;

/** One file of a run: its path in the set, its place, what was there and what goes there. */
export const Move = Schema.Struct({
  ...Place,
  path: Schema.String,
  saw: Saw,
  put: Put,
});

export type Move = typeof Move.Type;

/**
 * How a move ended. `changed` is a file that is not what the person was shown, and is as it was.
 * `left` is one devbox does not touch, and why.
 */
export type Outcome =
  | { readonly kind: "done" }
  | { readonly kind: "changed" }
  | { readonly kind: "left"; readonly why: string };

const DONE: Outcome = { kind: "done" };

const CHANGED: Outcome = { kind: "changed" };

const left = (why: string) => ({ why, kind: "left" }) satisfies Outcome;

const DAMAGED = "devbox's own copy of it is damaged";

type Next =
  | { readonly kind: "nothing" }
  | { readonly kind: "link"; readonly target: string }
  | {
      readonly kind: "file";
      readonly bytes: Buffer;
      readonly mode: number;
    };

/** Opens a folder below the one devbox keeps dotfiles in, null for none, or fails where a link or somebody else is in the way. */
export const openOwn = (
  { data, disk }: Kit,
  parts: readonly string[],
  make: boolean
) => {
  const opened = openSafely(data, [...DOTFILES_PARTS, ...parts], {
    disk,
    make,
  });

  if (opened.folder === null && opened.why !== null) {
    throw new DotfilesFailed({
      message: `devbox keeps dotfiles in ${dotfilesFolder(data)}, and ${opened.why}`,
    });
  }

  return opened.folder;
};

/** What a file in the folder devbox keeps dotfiles in says, or null where it is not what it was. */
export const ownCopy = (
  kit: Kit,
  { from, sha256 }: { readonly from: string; readonly sha256: string }
) => {
  const parts = from.split("/");
  const name = parts.pop() ?? "";
  const folder = openOwn(kit, parts, false);

  try {
    const there = folder?.look(name);

    return there?.kind === "file" && there.sha256 === sha256
      ? there.bytes
      : null;
  } finally {
    folder?.close();
  }
};

const PRIVATE = 0o600;

const nextOf: (kit: Kit, put: Put, was: There) => Next | null = (
  kit,
  put,
  was
) => {
  if (put.kind === "nothing" || put.kind === "link") {
    return put;
  }

  const mode = was.kind === "file" ? was.mode : PRIVATE;
  const own = was.kind === "file" ? topOf(was.bytes).own : Buffer.alloc(0);

  if (put.kind === "top") {
    const bytes = Buffer.concat([
      Buffer.from(put.text),
      ...(put.alone ? [] : [own]),
    ]);

    return put.orNothing && bytes.length === 0
      ? { kind: "nothing" }
      : { bytes, mode, kind: "file" };
  }

  const bytes = ownCopy(kit, put);

  if (bytes === null) {
    return null;
  }

  return put.kind === "file"
    ? { bytes, kind: "file", mode: put.mode }
    : { mode, bytes: Buffer.concat([bytes, own]), kind: "file" };
};

const RUNS = 0o100;

const mayRun = (mode: number) => Math.floor(mode / RUNS) % 2 === 1;

type PutOf<Kind extends Put["kind"]> = Extract<Put, { kind: Kind }>;

const isTop = (now: There, { orNothing, text }: PutOf<"top">) => {
  if (now.kind !== "file") {
    return now.kind === "nothing" && text === "";
  }

  return orNothing && now.bytes.length === 0
    ? false
    : topOf(now.bytes).top.toString("utf-8") === text;
};

const isFile = (now: There, { mode, sha256 }: PutOf<"file">) =>
  now.kind === "file" &&
  now.sha256 === sha256 &&
  (mayRun(now.mode) || !mayRun(mode));

const isWhole = (kit: Kit, now: There, put: PutOf<"whole">) => {
  const bytes = ownCopy(kit, put);

  return (
    now.kind === "file" &&
    bytes !== null &&
    now.bytes.subarray(0, bytes.length).equals(bytes)
  );
};

/** Whether what is there is what `put` would put. */
export const isPut = (kit: Kit, now: There, put: Put) => {
  if (put.kind === "top") {
    return isTop(now, put);
  }

  if (put.kind === "file") {
    return isFile(now, put);
  }

  if (put.kind === "whole") {
    return isWhole(kit, now, put);
  }

  return put.kind === "link"
    ? now.kind === "link" && now.target === put.target
    : now.kind === "nothing";
};

const isAsShown = (now: There, { put, saw }: Move) => {
  if (now.kind === "link" || saw.kind === "link") {
    return (
      now.kind === "link" && saw.kind === "link" && now.target === saw.target
    );
  }

  const isKept = put.kind === "whole" || (put.kind === "top" && !put.alone);

  if (isKept || now.kind !== "file") {
    return isKept || now.kind === saw.kind;
  }

  return saw.kind === "file" && now.sha256 === saw.sha256;
};

interface Spot {
  readonly aside: string;
  readonly folder: SafeFolder;
  readonly fresh: string;
  readonly keepIn: readonly string[];
  readonly kit: Kit;
  readonly move: Move;
  readonly name: string;
}

const mustBeThere = ({ folder, move }: Spot) => {
  if (!folder.isThere()) {
    throw new DotfilesFailed({
      message: `the folder of ${move.at} was moved while devbox wrote in it`,
    });
  }
};

const drop = ({ folder, kit }: Spot, name: string) => {
  unless(["ENOENT"], () => {
    kit.disk.unlink(folder.at(name));
  });
};

const made = (attempt: () => void) =>
  unless(["EEXIST"], () => {
    attempt();

    return true;
  }) ?? false;

const makeReady = (spot: Spot, next: Next) => {
  const { folder, fresh, kit } = spot;

  if (next.kind !== "file") {
    return;
  }

  const ready = folder.look(fresh);

  if (ready.kind !== "file" || ready.sha256 !== digestOf(next.bytes)) {
    drop(spot, fresh);
    makeFile(folder, fresh, next, kit.disk);
  }
};

const place = (spot: Spot, next: Next) => {
  const { folder, fresh, kit, name } = spot;

  if (next.kind === "nothing") {
    return true;
  }

  mustBeThere(spot);

  if (next.kind === "link") {
    return made(() => {
      kit.disk.symlink(next.target, folder.at(name));
    });
  }

  makeReady(spot, next);

  return made(() => {
    kit.disk.link(folder.at(fresh), folder.at(name));
  });
};

const copyInto = (
  { disk }: Kit,
  into: SafeFolder,
  name: string,
  what: There
) => {
  const part = `.${name}.part`;

  unless(["ENOENT"], () => {
    disk.unlink(into.at(part));
  });

  if (what.kind === "link") {
    disk.symlink(what.target, into.at(part));
  } else if (what.kind === "file") {
    makeFile(into, part, what, disk);
  }

  disk.rename(into.at(part), into.at(name));
  into.sync();
};

const keep = (spot: Spot) => {
  const { aside, folder, keepIn, kit, name } = spot;

  const { folder: into } = openSafely(
    kit.data,
    [...DOTFILES_PARTS, ...keepIn],
    { disk: kit.disk, make: true }
  );

  if (into === null) {
    throw new DotfilesFailed({
      message: `devbox cannot keep the old ${spot.move.at}, so it stays beside the new one as ${aside}`,
    });
  }

  try {
    const isMoved = unless(["EXDEV"], () => {
      kit.disk.rename(folder.at(aside), into.at(name));

      return true;
    });

    if (isMoved === null) {
      copyInto(kit, into, name, folder.look(aside));
      drop(spot, aside);
    }
  } finally {
    into.close();
  }
};

const putBack = (spot: Spot, was: There) => {
  const { aside, folder, kit, name } = spot;

  const isBack = made(() => {
    if (was.kind === "link") {
      kit.disk.symlink(was.target, folder.at(name));
    } else {
      kit.disk.link(folder.at(aside), folder.at(name));
    }
  });

  if (isBack) {
    drop(spot, aside);
  } else {
    keep(spot);
  }

  drop(spot, spot.fresh);
  folder.sync();
};

const fromAside = (spot: Spot) => {
  const { aside, folder, fresh, kit, move, name } = spot;

  if (folder.look(name).kind === "nothing") {
    const was = folder.look(aside);
    const next = nextOf(kit, move.put, was);

    if (next === null || !isAsShown(was, move)) {
      putBack(spot, was);

      return next === null ? left(DAMAGED) : CHANGED;
    }

    place(spot, next);
  }

  const now = folder.look(name);
  drop(spot, fresh);
  keep(spot);
  folder.sync();

  return isPut(kit, now, move.put)
    ? DONE
    : left("something else came there while devbox put it");
};

const settle = (spot: Spot) => {
  const { aside, folder, fresh, kit, move, name } = spot;

  if (folder.look(aside).kind !== "nothing") {
    return fromAside(spot);
  }

  drop(spot, fresh);
  const now = folder.look(name);

  if (now.kind === "other") {
    return left(now.why);
  }

  if (isPut(kit, now, move.put)) {
    return DONE;
  }

  const next = nextOf(kit, move.put, now);

  if (next === null) {
    return left(DAMAGED);
  }

  if (!isAsShown(now, move)) {
    return CHANGED;
  }

  if (now.kind === "nothing") {
    const isPlaced = place(spot, next);
    drop(spot, fresh);
    folder.sync();

    return isPlaced ? DONE : CHANGED;
  }

  makeReady(spot, next);
  mustBeThere(spot);

  const isAside = unless(["ENOENT"], () => {
    kit.disk.rename(folder.at(name), folder.at(aside));

    return true;
  });

  if (isAside === null) {
    drop(spot, fresh);

    return CHANGED;
  }

  return fromAside(spot);
};

const makes = (put: Put) =>
  put.kind === "top" ? put.text !== "" : put.kind !== "nothing";

/**
 * Carries out one move of the run `id`, from wherever a run that died left it. The old file is moved
 * aside, never written over, and goes to `keepIn` once the new one is there. The new one is put with
 * `link`, which fails where something is, so nothing that comes meanwhile is lost.
 */
export const carry = (
  kit: Kit,
  move: Move,
  { id, keepIn }: { readonly id: string; readonly keepIn: readonly string[] }
) => {
  const parts = move.at.split("/");
  const name = parts.pop() ?? "";

  const opened = openSafely(move.root === "home" ? kit.home : kit.data, parts, {
    disk: kit.disk,
    make: makes(move.put),
  });

  if (opened.folder === null) {
    return opened.why === null ? DONE : left(opened.why);
  }

  try {
    return settle({
      kit,
      move,
      name,
      aside: `.devbox-${id}.old`,
      folder: opened.folder,
      fresh: `.devbox-${id}.new`,
      keepIn: [...keepIn, move.root, ...parts],
    });
  } finally {
    opened.folder.close();
  }
};

/** What is at the place of a file now. */
export const lookAt = (
  { data, disk, home }: Kit,
  { at, root }: Pick<Move, "at" | "root">
) => lookSafely(root === "home" ? home : data, at, disk);

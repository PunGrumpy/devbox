import { randomBytes } from "node:crypto";
import { readdirSync } from "node:fs";
import path from "node:path";

import {
  CURRENT,
  DOTFILES_PARTS,
  dotfilesFolder,
  How,
  lineOfCurrent,
  Place,
  State,
  STATE_FILE,
} from "@devbox/machine/dotfiles-here.ts";
import type { DotFile } from "@devbox/machine/dotfiles.ts";
import {
  digestOf,
  lookSafely,
  makeFile,
  openSafely,
  readThrough,
  unless,
} from "@devbox/machine/safe-folder.ts";
import type { SafeFolder } from "@devbox/machine/safe-folder.ts";
import { Option, Schema } from "effect";

import {
  carry,
  DotfilesFailed,
  Move,
  openOwn,
  Saw,
} from "./dotfiles-writer.ts";
import type { Kit, Outcome } from "./dotfiles-writer.ts";

const RUN_FILE = "run.json";
const WAS_FILE = "was.json";
const VERSIONS = "versions";
const BEFORE = "before";

/** How many uses the old files are kept for. */
export const MOST_USES = 5;

const What = Schema.Literals(["use", "back", "restore"]);

/**
 * What a run is about to do, written down before the first file moves, so the next one finishes it. `n`
 * names the folder its old files go to, and `undoes` the use a way back undoes.
 */
export const Run = Schema.Struct({
  id: Schema.String,
  n: Schema.Int,
  what: What,
  undoes: Schema.NullOr(Schema.Int),
  moves: Schema.Array(Schema.Struct({ ...Move.fields, how: How })),
  from: Schema.NullOr(State),
  to: Schema.NullOr(State),
});

export type Run = typeof Run.Type;

export type RunMove = Run["moves"][number];

/**
 * What a run replaced: the set there was before it, and for each file what stood at its place, whose
 * copy is beside this. `alone` says the machine's own lines went with it.
 */
export const Was = Schema.Struct({
  n: Schema.Int,
  what: What,
  undoes: Schema.NullOr(Schema.Int),
  state: Schema.NullOr(State),
  files: Schema.Array(
    Schema.Struct({
      ...Place,
      path: Schema.String,
      how: How,
      alone: Schema.Boolean,
      was: Saw,
    })
  ),
});

export type Was = typeof Was.Type;

const RunJson = Schema.fromJsonString(Run);
const WasJson = Schema.fromJsonString(Was);
const StateJson = Schema.fromJsonString(State);

const PRIVATE = 0o600;
const RUNS = 0o700;

const withOwn = <A>(
  kit: Kit,
  parts: readonly string[],
  work: (folder: SafeFolder) => A
) => {
  const folder = openOwn(kit, parts, true);

  if (folder === null) {
    throw new DotfilesFailed({
      message: `devbox keeps dotfiles in ${dotfilesFolder(kit.data)}, and there is no such folder`,
    });
  }

  try {
    return work(folder);
  } finally {
    folder.close();
  }
};

/** Makes the folder devbox keeps dotfiles in, or fails where a link or somebody else is in the way. */
export const ownFolder = (kit: Kit) => {
  withOwn(kit, [], (folder) => {
    folder.sync();
  });
};

const randomName = () => randomBytes(9).toString("hex");

const writeIn = (
  { disk }: Kit,
  folder: SafeFolder,
  name: string,
  file: { readonly bytes: Uint8Array; readonly mode: number }
) => {
  const part = `.${randomName()}.part`;
  makeFile(folder, part, file, disk);
  disk.rename(folder.at(part), folder.at(name));
  folder.sync();
};

const writeText = (
  kit: Kit,
  parts: readonly string[],
  name: string,
  text: string
) => {
  withOwn(kit, parts, (folder) => {
    writeIn(kit, folder, name, {
      bytes: Buffer.from(`${text}\n`),
      mode: PRIVATE,
    });
  });
};

const readOwn = (kit: Kit, ...parts: readonly string[]) => {
  const there = lookSafely(
    kit.data,
    [...DOTFILES_PARTS, ...parts].join("/"),
    kit.disk
  );

  return there.kind === "file"
    ? Option.some(there.bytes.toString("utf-8"))
    : Option.none<string>();
};

/** Where `file` of the version `hash` is, in the folder devbox keeps dotfiles in. */
export const inVersion = (hash: string, file: string) =>
  [VERSIONS, hash, file].join("/");

const keptIn = (n: number, root: string, at: string) =>
  [BEFORE, String(n), root, at].join("/");

/** Where the old file of a run is, in the same folder. */
export const inBefore = (n: number, { at, root }: Pick<Move, "at" | "root">) =>
  keptIn(n, root, at);

/** Puts the files of the version `hash` in devbox's own folder. Nothing in home changes yet. */
export const layDown = (kit: Kit, hash: string, files: readonly DotFile[]) => {
  for (const { path: file, runs, text } of files) {
    const parts = [VERSIONS, hash, ...file.split("/")];
    const name = parts.pop() ?? "";
    const bytes = Buffer.from(text);

    withOwn(kit, parts, (folder) => {
      const there = folder.look(name);

      if (there.kind !== "file" || there.sha256 !== digestOf(bytes)) {
        writeIn(kit, folder, name, { bytes, mode: runs ? RUNS : PRIVATE });
      }
    });
  }
};

const usesFirst = (a: Was, b: Was) => b.n - a.n;

const numbersIn = (kit: Kit) =>
  withOwn(kit, [BEFORE], (folder) =>
    readdirSync(folder.at("."))
      .filter((name) => /^[1-9]\d{0,8}$/u.test(name))
      .map(Number)
  );

/** What each run that is still kept replaced, the newest first. */
export const kept = (kit: Kit) =>
  numbersIn(kit)
    .flatMap((n) =>
      Option.toArray(
        Option.flatMap(
          readOwn(kit, BEFORE, String(n), WAS_FILE),
          Schema.decodeUnknownOption(WasJson)
        )
      )
    )
    .toSorted(usesFirst);

/** The newest use that no way back has undone, or none. */
export const lastUse = (kit: Kit) => {
  const all = kept(kit);
  const undone = new Set(all.map(({ undoes }) => undoes));

  return Option.fromUndefinedOr(
    all.find(({ n, what }) => what === "use" && !undone.has(n))
  );
};

/** Starts a run: its id and the number its old files are kept under. */
export const newRun = (kit: Kit) => ({
  id: randomName(),
  n: Math.max(0, ...numbersIn(kit)) + 1,
});

const encodeRun = Schema.encodeSync(RunJson);

/** Writes down what `run` is about to do. From here on, a run that dies is finished by the next one. */
export const writeDown = (kit: Kit, run: Run) => {
  writeText(kit, [], RUN_FILE, encodeRun(run));
};

const unloads = (kit: Kit, { put }: RunMove) =>
  put.kind === "whole" ||
  (put.kind === "top" && !put.text.includes(`${dotfilesFolder(kit.data)}/`));

const carryAll = (
  kit: Kit,
  { id, moves, n }: Run,
  which: (move: RunMove) => boolean
) =>
  moves.flatMap((move, i) =>
    which(move)
      ? [
          {
            move,
            outcome: carry(kit, move, {
              id: `${id}-${i}`,
              keepIn: [BEFORE, String(n)],
            }),
          },
        ]
      : []
  );

const pointAt = (kit: Kit, to: Run["to"]) => {
  withOwn(kit, [], (folder) => {
    const now = folder.look(CURRENT);

    if (to === null) {
      if (now.kind !== "nothing") {
        kit.disk.unlink(folder.at(CURRENT));
      }

      return;
    }

    const target = `${VERSIONS}/${to.hash}`;

    if (now.kind === "link" && now.target === target) {
      return;
    }

    const part = `.${randomName()}.part`;
    kit.disk.symlink(target, folder.at(part));
    kit.disk.rename(folder.at(part), folder.at(CURRENT));
    folder.sync();
  });
};

/**
 * The files of the set this machine has that would go on loading it from home after a run to a version
 * with `paths` alone. A shell that starts then says that what it loads is missing.
 */
export const stillLoading = (
  kit: Kit,
  from: Run["from"],
  paths: ReadonlySet<string>
) =>
  (from?.files ?? []).filter((file) => {
    if (file.how !== "loaded" || paths.has(file.path)) {
      return false;
    }

    const root = file.root === "home" ? kit.home : kit.data;
    const says = readThrough(path.join(root, file.at))?.toString("utf-8") ?? "";

    return says.split("\n").includes(lineOfCurrent(kit.data, file));
  });

/** How each file of a run went. */
export type Went = readonly {
  readonly move: RunMove;
  readonly outcome: Outcome;
}[];

/**
 * Moves the files of `run`. A file that reads the version in use lets go of it before that changes, and
 * takes the new one after, so no shell that starts meanwhile reads a file that is not there. The run
 * waits where one does not let go.
 */
export const carryOut = (kit: Kit, run: Run) => {
  const before = carryAll(kit, run, (move) => unloads(kit, move));
  const paths = new Set(run.to?.files.map((file) => file.path));
  const [holds] = stillLoading(kit, run.from, paths);

  if (holds !== undefined) {
    throw new DotfilesFailed({
      message: `~/${holds.at} still loads the dotfiles that go, with the line ${lineOfCurrent(kit.data, holds)}`,
      hint: "take that line out, then run `devbox dotfiles`, which finishes what was begun",
    });
  }

  pointAt(kit, run.to);

  return [
    ...before,
    ...carryAll(kit, run, (move) => !unloads(kit, move)),
  ] satisfies Went;
};

const MARKER_PARTS = [".local", "state", "devbox"];
const MARKER = "dotfiles";

/** Whether this home is the one the dotfiles went to, and not one that was made anew since. */
export const isSameHome = ({ disk, home }: Kit) =>
  lookSafely(home, [...MARKER_PARTS, MARKER].join("/"), disk).kind !==
  "nothing";

const mark = (kit: Kit, to: Run["to"]) => {
  const { folder } = openSafely(kit.home, MARKER_PARTS, {
    disk: kit.disk,
    make: true,
  });

  if (folder === null) {
    return;
  }

  try {
    if (to !== null) {
      writeIn(kit, folder, MARKER, {
        bytes: Buffer.from(`${to.hash}\n`),
        mode: PRIVATE,
      });
    } else if (folder.look(MARKER).kind !== "nothing") {
      kit.disk.unlink(folder.at(MARKER));
    }
  } finally {
    folder.close();
  }
};

const removeIn = (
  kit: Kit,
  parts: readonly string[],
  goes: (name: string) => boolean
) => {
  withOwn(kit, parts, (folder) => {
    for (const name of readdirSync(folder.at(".")).filter(goes)) {
      kit.disk.removeFolder(folder.at(name));
    }
  });
};

const prune = (kit: Kit, state: Run["to"], restored: number | null) => {
  const all = kept(kit).filter(({ n }) => n !== restored);
  const uses = all.filter(({ what }) => what === "use");
  const oldest = uses[MOST_USES - 1]?.n ?? 0;
  const stay = all.filter(({ n }) => n >= oldest);

  const hashes = new Set(
    [state, ...stay.map((was) => was.state)].map((each) => each?.hash)
  );

  removeIn(kit, [BEFORE], (name) => !stay.some(({ n }) => String(n) === name));
  removeIn(kit, [VERSIONS], (name) => !hashes.has(name));
  removeIn(kit, [], (name) => name.endsWith(".part"));
};

const sawOf = (kit: Kit, n: number, move: RunMove) => {
  const there = lookSafely(
    kit.data,
    [...DOTFILES_PARTS, inBefore(n, move)].join("/"),
    kit.disk
  );

  if (there.kind === "file") {
    return { kind: "file", sha256: there.sha256 } satisfies Saw;
  }

  return there.kind === "link" ? there : ({ kind: "nothing" } satisfies Saw);
};

const stateAfter = (state: State, went: Went) => {
  const missed = new Set(
    went.flatMap(({ move, outcome }) =>
      outcome.kind === "done" ? [] : [move.path]
    )
  );

  return {
    ...state,
    files: state.files.map((file) =>
      missed.has(file.path) ? { ...file, put: "kept" as const } : file
    ),
  } satisfies State;
};

const encodeWas = Schema.encodeSync(WasJson);
const encodeState = Schema.encodeSync(StateJson);

/** Writes down what this machine has, after which the run is over. */
export const saveState = (kit: Kit, state: State) => {
  writeText(kit, [], STATE_FILE, encodeState(state));
};

/**
 * Ends `run`: writes down what it replaced and what this machine has now, and lets go of what is old. A
 * file that did not go as planned is the user's own from then on.
 */
export const finish = (kit: Kit, run: Run, went: Went) => {
  const { from, moves: _, n, to, undoes, what } = run;

  const was: Was = {
    n,
    what,
    undoes,
    state: from,
    files: went.flatMap(({ move, outcome }) =>
      outcome.kind === "done"
        ? [
            {
              root: move.root,
              at: move.at,
              path: move.path,
              how: move.how,
              alone: move.put.kind === "top" && move.put.alone,
              was: sawOf(kit, n, move),
            },
          ]
        : []
    ),
  };

  const state = to === null ? null : stateAfter(to, went);
  writeText(kit, [BEFORE, String(n)], WAS_FILE, encodeWas(was));

  if (state === null) {
    withOwn(kit, [], (folder) => {
      unless(["ENOENT"], () => {
        kit.disk.unlink(folder.at(STATE_FILE));
      });
    });
  } else {
    saveState(kit, state);
  }

  mark(kit, state);

  withOwn(kit, [], (folder) => {
    unless(["ENOENT"], () => {
      kit.disk.unlink(folder.at(RUN_FILE));
    });
    folder.sync();
  });

  prune(kit, state, what === "restore" ? n : null);

  return state;
};

/** The run that was cut off, null for none. It fails where devbox cannot read what it wrote. */
export const cutOff = (kit: Kit) =>
  Option.match(readOwn(kit, RUN_FILE), {
    onNone: () => null,
    onSome: Schema.decodeUnknownSync(RunJson),
  });

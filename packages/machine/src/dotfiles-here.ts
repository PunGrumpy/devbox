import path from "node:path";

import { Effect, Option, Schema } from "effect";

import { lastSetUp } from "./config.ts";
import { Disk, lookSafely } from "./safe-folder.ts";
import type { DiskCalls, There } from "./safe-folder.ts";
import type { DotfilesHere } from "./vitals.ts";

/** Where a machine keeps the dotfiles it has from a hub, below its data folder. */
export const DOTFILES_PARTS = [".config", "devbox", "dotfiles"] as const;

export const dotfilesFolder = (data: string) =>
  path.join(data, ...DOTFILES_PARTS);

export const STATE_FILE = "state.json";

/** The link to the version in use, which a machine's own files read the set's through. */
export const CURRENT = "current";

/** Where a file of a set is on this machine, below its home or below devbox's data folder. */
export const Place = {
  root: Schema.Literals(["home", "data"]),
  at: Schema.String,
};

/** A shell or Git file is loaded: the machine's own file reads the set's. Every other one is placed. */
export const How = Schema.Literals(["loaded", "placed"]);

const Lists = Schema.Struct({
  agents: Schema.Array(Schema.String),
  skills: Schema.Array(Schema.String),
  tools: Schema.Array(Schema.String),
});

const StateFile = Schema.Struct({
  ...Place,
  path: Schema.String,
  how: How,
  sha256: Schema.String,
  runs: Schema.Boolean,
  put: Schema.Literals(["set", "kept"]),
});

export type StateFile = typeof StateFile.Type;

/**
 * The set a machine has from a hub. A file's `put` says whether the machine took the set's or its user
 * kept what was there, `brought` what is in the machine's lists because of the set, and `owed` what
 * `devbox up` still has to do with them.
 */
export const State = Schema.Struct({
  hub: Schema.Struct({
    at: Schema.String,
    key: Schema.NullOr(Schema.String),
  }),
  set: Schema.String,
  name: Schema.String,
  version: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
  hash: Schema.String,
  later: Schema.Boolean,
  files: Schema.Array(StateFile),
  brought: Lists,
  owed: Schema.NullOr(Schema.Struct({ add: Lists, remove: Lists })),
});

export type State = typeof State.Type;

const decodeState = Schema.decodeUnknownOption(Schema.fromJsonString(State));

/** The set a machine has, null for none, or none where what it wrote down cannot be read. */
export const stateIn = (data: string, disk: DiskCalls) => {
  const there = lookSafely(
    data,
    [...DOTFILES_PARTS, STATE_FILE].join("/"),
    disk
  );

  if (there.kind === "nothing") {
    return Option.some<State | null>(null);
  }

  return there.kind === "file"
    ? decodeState(there.bytes.toString("utf-8"))
    : Option.none();
};

/** The first line of each file devbox keeps a line in. */
export const SOURCED_BY_DEVBOX =
  "# Written by devbox, which keeps the next line. Lines after it are this machine's own.";

const escaped = (file: string, special: RegExp) =>
  file.replaceAll(special, String.raw`\$&`);

const LOADS =
  /^(?:(?:source|\.) "(?:[^"\\]|\\.)*"|\[include\] path = "(?:[^"\\]|\\.)*")$/u;

const lineThatLoads = (at: string, file: string) => {
  if (at.includes("git")) {
    return `[include] path = "${escaped(file, /["\\]/gu)}"`;
  }

  return `${at.startsWith(".z") ? "source" : "."} "${escaped(file, /[$"\\`]/gu)}"`;
};

/** The two lines that make the machine's own file at `at` read `file` first. */
export const loading = (at: string, file: string) =>
  `${SOURCED_BY_DEVBOX}\n${lineThatLoads(at, file)}\n`;

const currentOf = (data: string, file: Pick<StateFile, "path">) =>
  path.join(dotfilesFolder(data), CURRENT, file.path);

/** The two lines that load the version in use into the machine's own file. */
export const loadingCurrent = (
  data: string,
  file: Pick<StateFile, "at" | "path">
) => loading(file.at, currentOf(data, file));

/** The second of the two, which does the loading wherever in the file it stands. */
export const lineOfCurrent = (
  data: string,
  file: Pick<StateFile, "at" | "path">
) => lineThatLoads(file.at, currentOf(data, file));

const LINE_END = 10;

const endOfLine = (bytes: Buffer, from: number) => {
  const at = bytes.indexOf(LINE_END, from);

  return at === -1 ? bytes.length : at + 1;
};

const lineIn = (bytes: Buffer, from: number, to: number) =>
  bytes.subarray(from, to).toString("utf-8").replace(/\n$/u, "");

/** A file as the lines devbox keeps at its top, none where it keeps none, and the machine's own below them. */
export const topOf = (bytes: Buffer) => {
  const first = endOfLine(bytes, 0);

  if (lineIn(bytes, 0, first) !== SOURCED_BY_DEVBOX) {
    return { top: bytes.subarray(0, 0), own: bytes };
  }

  const second = endOfLine(bytes, first);
  const end = LOADS.test(lineIn(bytes, first, second)) ? second : first;

  return { top: bytes.subarray(0, end), own: bytes.subarray(end) };
};

/** How many lines `bytes` holds that say something. */
export const linesIn = (bytes: Buffer) =>
  bytes
    .toString("utf-8")
    .split("\n")
    .filter((line) => line.trim() !== "").length;

/** Whether the machine's file is what the set makes of it, its own lines aside. */
export const isAsPut = (data: string, file: StateFile, now: There) => {
  if (now.kind !== "file") {
    return false;
  }

  return file.how === "loaded"
    ? topOf(now.bytes).top.toString("utf-8") === loadingCurrent(data, file)
    : now.sha256 === file.sha256;
};

const MOST_NAMES = 20;

const MOST_NAME_BYTES = 2048;

const named = (paths: readonly string[]) => {
  let bytes = 0;

  const changed = paths.slice(0, MOST_NAMES).filter((each) => {
    bytes += Buffer.byteLength(each);

    return bytes <= MOST_NAME_BYTES;
  });

  return { changed, more: paths.length - changed.length };
};

const reportOf = (
  home: string,
  data: string,
  { files, hash, hub, later, set, version }: State,
  disk: DiskCalls
) => {
  const seen = files.map((file) => ({
    file,
    now: lookSafely(file.root === "home" ? home : data, file.at, disk),
  }));

  return {
    hub: hub.key,
    set,
    version,
    hash,
    later,
    ...named(
      seen
        .filter(({ file, now }) => !isAsPut(data, file, now))
        .map(({ file }) => file.path)
    ),
    own: seen.flatMap(({ file, now }) =>
      file.how === "loaded" && now.kind === "file"
        ? [{ path: file.path, lines: linesIn(topOf(now.bytes).own) }]
        : []
    ),
  } satisfies DotfilesHere;
};

/** The data folder of the machine's last `devbox up`, or its home where none was recorded. */
export const dataHere = (home: string) =>
  Effect.map(lastSetUp(home), (setUp) =>
    Option.match(setUp, { onNone: () => home, onSome: ({ data }) => data })
  );

/**
 * The dotfiles this machine has from a hub, for a report: null for none, and undefined where it
 * cannot tell. It names files and counts lines, and says no line.
 */
export const dotfilesHere = (home: string) =>
  Effect.gen(function* () {
    const disk = yield* Disk;
    const data = yield* dataHere(home);

    const said = yield* Effect.try({
      try: () =>
        Option.map(stateIn(data, disk), (state) =>
          state === null ? null : reportOf(home, data, state, disk)
        ),
      catch: () => null,
    }).pipe(Effect.option);

    return Option.getOrUndefined(Option.flatten(said));
  });

/**
 * Says of a file of home whether it is in the set this machine has, so nothing else writes it. Every
 * file is where the machine cannot tell.
 */
export const heldByDotfiles = (data: string) =>
  Effect.gen(function* () {
    const disk = yield* Disk;

    const state = yield* Effect.try({
      try: () => stateIn(data, disk),
      catch: () => null,
    }).pipe(Effect.option, Effect.map(Option.flatten));

    return Option.match(state, {
      onNone: () => () => true,
      onSome: (known) => (file: string) =>
        known?.files.some(({ path: each }) => each === file) ?? false,
    });
  });

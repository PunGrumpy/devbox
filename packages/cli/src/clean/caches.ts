import path from "node:path";

import { Host } from "@devbox/machine/host.ts";
import type { Proc } from "@devbox/machine/host.ts";
import type { Cleared } from "@devbox/machine/storage.ts";
import { Effect, FileSystem, Option } from "effect";

import { isFolder, itself, realOf, textOf } from "./folder.ts";
import type { Places } from "./places.ts";
import { runQuietly, variablesOf } from "./quiet.ts";
import type { How } from "./walk.ts";

export type Cache = Exclude<Cleared, "worktrees">;

type Env = Readonly<Record<string, string>>;

interface Owner {
  readonly programs: readonly string[];
  readonly alsoRunsAs: readonly string[];
  readonly asks: readonly string[];
  readonly usual: (places: Places) => string;
  readonly variables: Env;
  readonly settings: (places: Places) => readonly string[];
  readonly turnsAway?: (places: Places, aside: string) => Env;
  readonly clears: ((dir: string) => readonly string[]) | null;
  readonly pins?: (dir: string) => Env;
  readonly goes: {
    readonly under: readonly string[];
    readonly how: How;
  } | null;
}

const HEX = Array.from({ length: 256 }, (_, i) =>
  i.toString(16).padStart(2, "0")
);

const OWNERS: Readonly<Record<Cache, Owner>> = {
  bun: {
    programs: ["bun"],
    alsoRunsAs: ["bunx"],
    asks: ["pm", "cache"],
    usual: ({ home }) => path.join(home, ".bun", "install", "cache"),
    variables: {
      BUN_INSTALL_CACHE_DIR: "",
      BUN_INSTALL: "install/cache",
      XDG_CACHE_HOME: ".bun/install/cache",
    },
    settings: ({ config, home }) => [
      path.join(home, ".bunfig.toml"),
      path.join(config, ".bunfig.toml"),
    ],
    clears: null,
    goes: null,
  },
  pnpm: {
    programs: ["pnpm"],
    alsoRunsAs: ["pnpx"],
    asks: ["store", "path"],
    usual: ({ data }) => path.join(data, "pnpm", "store"),
    variables: { npm_config_store_dir: "", PNPM_HOME: "store" },
    settings: ({ config, home }) => [
      path.join(home, ".npmrc"),
      path.join(config, "pnpm", "rc"),
      path.join(config, "pnpm", "config.yaml"),
    ],
    clears: (dir) => ["store", "prune", "--store-dir", dir],
    goes: { under: ["files"], how: "single" },
  },
  npm: {
    programs: ["npm"],
    alsoRunsAs: ["npx", "npm-cli", "npx-cli"],
    asks: ["config", "get", "cache"],
    usual: ({ home }) => path.join(home, ".npm", "_cacache"),
    variables: { npm_config_cache: "_cacache" },
    settings: ({ home }) => [path.join(home, ".npmrc")],
    clears: (dir) => ["cache", "clean", "--force", "--cache", dir],
    goes: { under: ["_cacache"], how: "files" },
  },
  uv: {
    programs: ["uv"],
    alsoRunsAs: ["uvx"],
    asks: ["cache", "dir"],
    usual: ({ cache }) => path.join(cache, "uv"),
    variables: { UV_CACHE_DIR: "" },
    settings: ({ config }) => [path.join(config, "uv", "uv.toml")],
    clears: (dir) => ["cache", "prune", "--cache-dir", dir],
    goes: null,
  },
  pip: {
    programs: ["pip", "pip3"],
    alsoRunsAs: [],
    asks: ["cache", "dir"],
    usual: ({ cache }) => path.join(cache, "pip"),
    variables: { PIP_CACHE_DIR: "" },
    settings: ({ config, home }) => [
      path.join(config, "pip", "pip.conf"),
      path.join(home, ".pip", "pip.conf"),
    ],
    clears: (dir) => ["cache", "purge", "--cache-dir", dir],
    goes: { under: ["http", "http-v2"], how: "files" },
  },
  go: {
    programs: ["go"],
    alsoRunsAs: [],
    asks: ["env", "GOCACHE"],
    usual: ({ cache }) => path.join(cache, "go-build"),
    variables: { GOCACHE: "" },
    settings: ({ config }) => [path.join(config, "go", "env")],
    clears: () => ["clean", "-cache"],
    pins: (dir) => ({ GOCACHE: dir }),
    turnsAway: ({ config }, aside) => ({
      GOENV: path.join(config, "go", "env"),
      MISE_CONFIG_DIR: path.join(config, "mise"),
      XDG_CONFIG_HOME: aside,
    }),
    goes: { under: HEX, how: "files" },
  },
};

export const CACHES = ["bun", "pnpm", "npm", "uv", "pip", "go"] as const;

const NAMES_A_FOLDER = /cache|store/iu;

const isWorthAsking = (cache: Cache, places: Places) =>
  Effect.gen(function* () {
    const { settings, usual, variables } = OWNERS[cache];
    const set = yield* variablesOf(Object.keys(variables));

    return (
      [
        usual(places),
        ...Object.entries(set).map(([name, dir]) =>
          path.join(dir, variables[name] ?? "")
        ),
      ].some(isFolder) ||
      settings(places).some((file) => NAMES_A_FOLDER.test(textOf(file) ?? ""))
    );
  });

const ownerRan = (
  cache: Cache,
  places: Places,
  {
    args,
    pins = {},
    timeoutMs,
  }: { args: readonly string[]; pins?: Env; timeoutMs: number }
) =>
  Effect.gen(function* () {
    const { programs, turnsAway, variables } = OWNERS[cache];
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const inMemory = yield* host.runtimeDir;

    const aside = yield* fs
      .makeTempDirectoryScoped({ directory: places.own })
      .pipe(
        Effect.orElseSucceed(() => null),
        Effect.flatMap((made) =>
          made === null
            ? fs.makeTempDirectoryScoped({
                directory: Option.getOrElse(inMemory, () => places.own),
              })
            : Effect.succeed(made)
        )
      );

    const empty = path.join(aside, "empty");
    yield* fs.makeDirectory(empty);

    // WARNING: go counts its runs after it ends, in a folder that is gone by then and that it makes again.
    const counts = path.join(aside, "go", "telemetry");
    yield* fs.makeDirectory(counts, { recursive: true });
    yield* fs.writeFileString(path.join(counts, "mode"), "off");

    const [program = cache] = yield* Effect.filter(programs, (name) =>
      host.which(name)
    );

    return yield* runQuietly([program, ...args], {
      timeoutMs,
      cwd: empty,
      env: {
        ...(yield* variablesOf(Object.keys(variables))),
        HOME: places.home,
        npm_config_logs_max: "0",
        npm_config_update_notifier: "false",
        MISE_AUTO_INSTALL: "0",
        MISE_CACHE_DIR: path.join(aside, "mise-cache"),
        MISE_EXEC_AUTO_INSTALL: "0",
        MISE_NOT_FOUND_AUTO_INSTALL: "0",
        MISE_OFFLINE: "1",
        MISE_STATE_DIR: path.join(aside, "mise-state"),
        ...turnsAway?.(places, aside),
        ...pins,
      },
    });
  }).pipe(Effect.scoped);

const ASK_MS = 30_000;

/** A cache as its owner names it. `dir` is null where the owner did not say, or named no folder of this user. */
export interface Found {
  readonly cache: Cache;
  readonly dir: string | null;
}

/**
 * Asks the owner of a cache where it is, or gives nothing where there is no sign of one: an owner
 * that is asked and has no folder makes it. It is asked from an empty folder of devbox's own, where no
 * project has a say, and what it would write for itself goes there.
 */
export const findCache = (cache: Cache, places: Places) =>
  Effect.gen(function* () {
    if (!(yield* isWorthAsking(cache, places))) {
      return [];
    }

    const { uid } = yield* Host;

    const said = yield* ownerRan(cache, places, {
      args: OWNERS[cache].asks,
      timeoutMs: ASK_MS,
    });

    const named = said.stdout.trim();
    const dir = path.isAbsolute(named) ? realOf(named) : "";
    const isOurs = isFolder(dir) && itself(dir)?.uid === uid;

    return [
      { cache, dir: said.code === 0 && isOurs ? dir : null } satisfies Found,
    ];
  });

/** What clearing a cache takes from the disk, or null where only its owner can say. */
export const itemOf = (cache: Cache, dir: string) => {
  const { goes } = OWNERS[cache];

  return goes === null
    ? null
    : {
        how: goes.how,
        dirs: goes.under.map((each) => path.join(dir, each)).filter(isFolder),
      };
};

const CLEAR_MS = 10 * 60 * 1000;

/** Has the owner of a cache clear it, and says whether it did. The folder is on the command line, so no setting names another. */
export const clearByOwner = (cache: Cache, dir: string, places: Places) =>
  Effect.gen(function* () {
    const { clears, pins } = OWNERS[cache];

    if (clears === null) {
      return false;
    }

    const ran = yield* ownerRan(cache, places, {
      args: clears(dir),
      pins: pins?.(dir),
      timeoutMs: CLEAR_MS,
    });

    return ran.code === 0;
  });

const FIRST_WORDS = 3;

const BUN_WORDS = 8;

const BUN_INSTALLS = new Set([
  "a",
  "add",
  "c",
  "ci",
  "create",
  "i",
  "init",
  "install",
  "link",
  "outdated",
  "patch",
  "patch-commit",
  "pm",
  "publish",
  "remove",
  "rm",
  "uninstall",
  "unlink",
  "up",
  "update",
  "x",
]);

const nameOf = (word: string) =>
  path.basename(word).replace(/(?:\.[cm]?js|(?<=^pip3)\.\d+)$/u, "");

/**
 * Whether the owner of a cache runs. devbox and many a program run on bun, so bun counts only while it
 * does what it has a cache for.
 */
export const isRunning = (cache: Cache, processes: readonly Proc[]) => {
  const { alsoRunsAs, programs } = OWNERS[cache];
  const names = new Set([...programs, ...alsoRunsAs]);

  return processes.some(({ argv }) => {
    const words = argv.flatMap((word) => word.split(" "));

    const isOwner = words
      .slice(0, FIRST_WORDS)
      .some((word) => names.has(nameOf(word)));

    return (
      isOwner &&
      (cache !== "bun" ||
        nameOf(words[0] ?? "") === "bunx" ||
        words.slice(1, BUN_WORDS).some((word) => BUN_INSTALLS.has(word)))
    );
  });
};

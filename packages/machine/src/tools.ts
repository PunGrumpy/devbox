import path from "node:path";

import {
  Brand,
  Config,
  Effect,
  FileSystem,
  Option,
  Result,
  Schema,
} from "effect";

import {
  idsJson,
  inOrder,
  parseIdsFlag,
  pickIds,
  readSavedIds,
} from "./choice.ts";
import type { Had, Registry } from "./choice.ts";
import { Output } from "./output.ts";
import { exists } from "./paths.ts";
import { miseDataDir } from "./settings.ts";
import { MAX_OTHER_TOOLS_CHARS } from "./tool-id.ts";
import { isListedTool, TOOL_IDS } from "./tool-list.ts";
import { readTool, toolName, toolSpec } from "./tool-read.ts";
import type { ToolId } from "./tool-read.ts";

export const TOOL_REGISTRY: Registry<ToolId> = {
  noun: "tool",
  ids: TOOL_IDS,
  nameOf: toolName,
  example: "node,python,uv",
  read: readTool,
};

/** Unique, those of TOOLS first in its order and the others by the alphabet. Only `normalizeTools` builds one. */
export type ToolIds = Brand.Branded<readonly ToolId[], "ToolIds">;

const ToolIds = Brand.nominal<ToolIds>();

/** Why a list with too many tools outside `TOOLS` is refused. */
export const TOO_MANY_TOOLS = `Expected fewer tools: a machine takes up to ${MAX_OTHER_TOOLS_CHARS} characters of names outside devbox's own list, about 120 tools.`;

export const normalizeTools = (ids: Iterable<ToolId>) =>
  ToolIds(inOrder(TOOL_REGISTRY, ids));

const NO_TOOLS = normalizeTools([]);

/** The tools of a list outside `TOOLS`. */
export const otherTools = (ids: readonly ToolId[]) =>
  ids.filter((id) => !isListedTool(id));

/**
 * The same list, with the tools outside `TOOLS` left out from the first past their bound. Those in
 * `first` are counted before the others.
 */
export const withinBound = (ids: ToolIds, first: ToolIds = NO_TOOLS) => {
  let chars = -1;

  const counted = [
    ...ids.filter((id) => first.includes(id)),
    ...ids.filter((id) => !first.includes(id)),
  ];

  return normalizeTools(
    counted.filter((id) => {
      chars += isListedTool(id) ? 0 : id.length + 1;

      return isListedTool(id) || chars <= MAX_OTHER_TOOLS_CHARS;
    })
  );
};

/**
 * `--tools`: `pick`, `none`, or a comma list of ids. The failure names the bad word. A tool outside
 * `TOOLS` is one mise may have: only the machine's own mise says whether it does.
 */
export const parseToolsFlag = (text: string) =>
  Result.flatMap(parseIdsFlag(TOOL_REGISTRY, text), (ids) => {
    if (ids === "pick") {
      return Result.succeed<"pick" | ToolIds>(ids);
    }

    const tools = normalizeTools(ids);

    return withinBound(tools).length === tools.length
      ? Result.succeed<"pick" | ToolIds>(tools)
      : Result.fail(TOO_MANY_TOOLS);
  });

const TOOL_SOURCES = ["flag", "picked", "saved", "kept", "default"] as const;

export interface ToolChoice {
  readonly ids: ToolIds;
  /** `default` is no tool, for a machine nobody chose for. */
  readonly from: (typeof TOOL_SOURCES)[number];
}

export const toolsFile = (data: string) =>
  path.join(data, ".config", "devbox", "tools.json");

export const toolsJson = (ids: ToolIds) => idsJson(TOOL_REGISTRY, ids);

/** The saved choice. One that somebody wrote by hand past the bound loses what is over it, with a warning. */
export const readSavedTools = (data: string) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const file = toolsFile(data);

    const saved = Option.map(
      yield* readSavedIds(TOOL_REGISTRY, file),
      normalizeTools
    );

    const kept = Option.map(saved, withinBound);

    const over = Option.match(saved, {
      onNone: () => [],
      onSome: (ids) =>
        ids.filter((id) => !Option.exists(kept, (some) => some.includes(id))),
    });

    if (over.length > 0) {
      yield* out.warn(
        `${file} names more tools than a machine takes, ignoring ${over.join(", ")}`
      );
    }

    return kept;
  });

/** The name mise knows a tool by, such as `node` for `node@lts`. */
export const miseName = (id: ToolId) => toolSpec(id).split("@")[0] ?? id;

const installsName = (id: ToolId) => miseName(id).replaceAll(/[._]+/gu, "-");

const NO_NAMES: readonly string[] = [];

const env = (name: string) =>
  Effect.map(
    Effect.orDie(Config.option(Config.String(name))),
    Option.filter((value) => value !== "")
  );

/**
 * The directory of mise's global config for a process of this user, which `mise use --global`
 * writes: `$MISE_CONFIG_DIR`, else `$XDG_CONFIG_HOME/mise`, else `<home>/.config/mise`. devbox
 * sets neither variable, so mise finds the same directory wherever devbox runs it.
 */
export const miseConfigDir = (home: string) =>
  Effect.gen(function* () {
    const own = yield* env("MISE_CONFIG_DIR");
    const xdg = yield* env("XDG_CONFIG_HOME");

    return Option.getOrElse(own, () =>
      path.join(
        Option.getOrElse(xdg, () => path.join(home, ".config")),
        "mise"
      )
    );
  });

const MiseConfig = Schema.Struct({
  tools: Schema.optional(Schema.Record(Schema.String, Schema.Unknown)),
});

const namedIn = (text: string) =>
  Result.match(
    Result.try(() => Bun.TOML.parse(text)),
    {
      onFailure: () => NO_NAMES,
      onSuccess: (parsed) =>
        Option.match(Schema.decodeUnknownOption(MiseConfig)(parsed), {
          onNone: () => NO_NAMES,
          onSome: ({ tools }) => Object.keys(tools ?? {}),
        }),
    }
  );

const readNames = (file: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return namedIn(
      yield* fs.readFileString(file).pipe(Effect.orElseSucceed(() => ""))
    );
  });

/**
 * mise's global config as devbox sees it. `file` is `config.toml`, the one global file devbox
 * writes and removes tools in, always with `--path`: given `--global`, mise 2026.12 refuses a call
 * whose tools sit in two global files. `own` is what that file names. `theirs` maps each tool a
 * file in `conf.d` names to that file: the user's, which devbox never declares again nor removes.
 */
export const miseGlobalConfig = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = yield* miseConfigDir(home);
    const file = path.join(dir, "config.toml");
    const confD = path.join(dir, "conf.d");

    const extra = yield* fs
      .readDirectory(confD)
      .pipe(Effect.orElseSucceed(() => NO_NAMES));

    const theirs = new Map<string, string>();

    for (const name of extra
      .filter((one) => one.endsWith(".toml"))
      .toSorted()) {
      const userFile = path.join(confD, name);

      for (const tool of yield* readNames(userFile)) {
        if (!theirs.has(tool)) {
          theirs.set(tool, userFile);
        }
      }
    }

    return { own: new Set(yield* readNames(file)), file, theirs };
  });

const someVersion = <R>(
  data: string,
  id: ToolId,
  is: (file: string) => Effect.Effect<boolean, never, R>
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = path.join(miseDataDir(data), "installs", installsName(id));

    const names = yield* fs
      .readDirectory(dir)
      .pipe(Effect.orElseSucceed(() => NO_NAMES));

    const found = yield* Effect.findFirst(
      names.filter((name) => !name.startsWith(".")),
      (name) => is(path.join(dir, name))
    );

    return Option.isSome(found);
  });

/**
 * Whether `<data>` holds a version of a tool, as a directory or a link to one (Rust's points into
 * CARGO_HOME). mise names a tool's directory in kebab case, `llama-cpp` for `llama.cpp`.
 */
export const hasVersion = (data: string, id: ToolId) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* someVersion(data, id, (file) =>
      fs.stat(file).pipe(
        Effect.map((info) => info.type === "Directory"),
        Effect.orElseSucceed(() => false)
      )
    );
  });

/**
 * Whether `<data>` holds a version of a tool that leads nowhere since `<data>` has another path:
 * Rust's is a link to the whole path of CARGO_HOME, so it still names the old one. A link to a place
 * in this `<data>` that leads nowhere, `latest` too, is of a version somebody deleted.
 */
export const hasLostVersion = (data: string, id: ToolId) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    return yield* someVersion(data, id, (file) =>
      Effect.gen(function* () {
        const link = yield* fs.readLink(file).pipe(Effect.option);

        const isOutside = Option.exists(link, (to) =>
          path
            .relative(data, path.resolve(path.dirname(file), to))
            .startsWith("..")
        );

        return isOutside && !(yield* exists(file));
      })
    );
  });

const toolsNamed = (names: Iterable<string>) =>
  [...names].flatMap((name) =>
    Result.match(readTool(name), {
      onFailure: () => [],
      onSuccess: (id) => [id],
    })
  );

/**
 * The tools mise has for this user everywhere, not in one project only: those devbox's own global
 * file names whose installs directory under `<data>` holds a version, and every tool a file in
 * mise's `conf.d` names, which is the user's to install and devbox leaves alone. A version a
 * project's `.mise.toml` alone asked for does not count, since outside that project the tool is not
 * there. A name that is no tool of devbox's, such as gh or a package with its backend, does not count.
 * `devbox up` and the spoke both judge by this, so a tool the hub's page calls missing is one
 * the next `devbox up` installs again. It reads files and directories, and runs nothing.
 */
export const toolsOnDisk = (data: string, home: string) =>
  Effect.gen(function* () {
    const { own, theirs } = yield* miseGlobalConfig(home);

    const has = yield* Effect.filter(toolsNamed(own), (id) =>
      hasVersion(data, id)
    );

    return normalizeTools([...has, ...toolsNamed(theirs.keys())]);
  });

/** The flag wins, then what the machine had, then no tool. Only `--tools pick` asks. */
export const chooseTools = (
  flag: Option.Option<"pick" | ToolIds>,
  had: Had<ToolIds>
) =>
  Effect.gen(function* () {
    if (Option.isSome(flag)) {
      if (flag.value !== "pick") {
        return { ids: flag.value, from: "flag" } satisfies ToolChoice;
      }

      const picked = yield* pickIds(
        TOOL_REGISTRY,
        "Which languages and tools should mise install?",
        had.ids
      );

      return {
        ids: normalizeTools(picked),
        from: "picked",
      } satisfies ToolChoice;
    }

    return had satisfies ToolChoice;
  });

/** Why mise did not take a tool off. It never fails `devbox up`; the next run tries again. */
export class ToolRemovalFailed extends Schema.TaggedError<ToolRemovalFailed>()(
  "ToolRemovalFailed",
  {
    id: Schema.String,
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

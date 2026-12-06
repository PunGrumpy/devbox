import path from "node:path";

import {
  Brand,
  Config,
  Data,
  Effect,
  FileSystem,
  Option,
  Result,
  Schema,
} from "effect";

import { idsJson, parseIdsFlag, pickIds, readSavedIds } from "./choice.ts";
import type { Registry } from "./choice.ts";
import { miseDataDir } from "./settings.ts";
import { TOOL_IDS, TOOLS, toolName, toolSpec } from "./tool-list.ts";
import type { ToolId } from "./tool-list.ts";

export const TOOL_REGISTRY: Registry<ToolId> = {
  noun: "tool",
  ids: TOOL_IDS,
  nameOf: toolName,
  example: "node,python,uv",
};

/** Unique and in TOOLS order. Only `normalizeTools` builds one. */
export type ToolIds = Brand.Branded<readonly ToolId[], "ToolIds">;

const ToolIds = Brand.nominal<ToolIds>();

export const normalizeTools = (ids: Iterable<ToolId>) => {
  const wanted = new Set(ids);

  return ToolIds(TOOL_IDS.filter((id) => wanted.has(id)));
};

/** What every machine had before `--tools` existed, and what one gets that made no choice. */
export const DEFAULT_TOOLS = normalizeTools(
  TOOLS.flatMap((tool) => (tool.byDefault ? [tool.id] : []))
);

export type ToolsFlag = Data.TaggedEnum<{
  Pick: {};
  Set: { readonly ids: ToolIds };
}>;

export const ToolsFlag = Data.taggedEnum<ToolsFlag>();

/** `--tools`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseToolsFlag = (text: string) =>
  Result.map(parseIdsFlag(TOOL_REGISTRY, text), (ids) =>
    ids === "pick"
      ? ToolsFlag.Pick()
      : ToolsFlag.Set({ ids: normalizeTools(ids) })
  );

const TOOL_SOURCES = ["flag", "picked", "saved", "default"] as const;

export interface ToolChoice {
  readonly ids: ToolIds;
  readonly from: (typeof TOOL_SOURCES)[number];
}

/** A person made the choice, so it is saved. The defaults are not, so a later devbox can change them. */
export const rememberedTools = (choice: ToolChoice) =>
  choice.from === "flag" || choice.from === "picked";

export const toolsFile = (data: string) =>
  path.join(data, ".config", "devbox", "tools.json");

export const toolsJson = (ids: ToolIds) => idsJson(TOOL_REGISTRY, ids);

export const readSavedTools = (data: string) =>
  Effect.map(
    readSavedIds(TOOL_REGISTRY, toolsFile(data)),
    Option.map(normalizeTools)
  );

/** Saved, else the defaults. `serve` uses this; it never asks. */
export const currentTools = (data: string) =>
  Effect.map(
    readSavedTools(data),
    Option.getOrElse(() => DEFAULT_TOOLS)
  );

/**
 * The tools a machine chose before this run: the saved list, else the defaults on a machine that ran
 * `devbox up` before, else none.
 */
export const toolsBefore = (saved: Option.Option<ToolIds>, setUp: boolean) =>
  Option.getOrElse(saved, () => (setUp ? DEFAULT_TOOLS : normalizeTools([])));

/** The name mise knows a tool by, such as `node` for `node@lts`. */
export const miseName = (id: ToolId) => toolSpec(id).split("@")[0] ?? id;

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

/**
 * The tools mise has for this user everywhere, not in one project only: those devbox's own global
 * file names whose installs directory under `<data>` holds a version, as a directory or a link to
 * one (Rust's points into CARGO_HOME), and every tool a file in mise's `conf.d` names, which is the
 * user's to install and devbox leaves alone. A version a project's `.mise.toml` alone asked for
 * does not count, since outside that project the tool is not there. `devbox up` and the spoke both
 * judge by this, so a tool the hub's page calls missing is one the next `devbox up` installs again.
 * It reads files and directories, and runs nothing.
 */
export const toolsOnDisk = (data: string, home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const installs = path.join(miseDataDir(data), "installs");
    const { own, theirs } = yield* miseGlobalConfig(home);

    const hasVersion = (id: ToolId) =>
      Effect.gen(function* () {
        const dir = path.join(installs, miseName(id));

        const names = yield* fs
          .readDirectory(dir)
          .pipe(Effect.orElseSucceed(() => NO_NAMES));

        const found = yield* Effect.findFirst(
          names.filter((name) => !name.startsWith(".")),
          (name) =>
            fs.stat(path.join(dir, name)).pipe(
              Effect.map((info) => info.type === "Directory"),
              Effect.orElseSucceed(() => false)
            )
        );

        return Option.isSome(found);
      });

    const has = yield* Effect.filter(
      TOOL_IDS.filter((id) => own.has(miseName(id))),
      hasVersion
    );

    return normalizeTools([
      ...has,
      ...TOOL_IDS.filter((id) => theirs.has(miseName(id))),
    ]);
  });

/** The flag wins, then the saved list, then the defaults. Only `--tools pick` asks. */
export const chooseTools = (
  flag: Option.Option<ToolsFlag>,
  saved: Option.Option<ToolIds>
) =>
  Effect.gen(function* () {
    if (Option.isSome(flag)) {
      if (flag.value._tag === "Set") {
        return { ids: flag.value.ids, from: "flag" } satisfies ToolChoice;
      }

      const picked = yield* pickIds(
        TOOL_REGISTRY,
        "Which languages and tools should mise install?",
        Option.getOrElse(saved, () => DEFAULT_TOOLS)
      );

      return {
        ids: normalizeTools(picked),
        from: "picked",
      } satisfies ToolChoice;
    }

    if (Option.isSome(saved)) {
      return { ids: saved.value, from: "saved" } satisfies ToolChoice;
    }

    return { ids: DEFAULT_TOOLS, from: "default" } satisfies ToolChoice;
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

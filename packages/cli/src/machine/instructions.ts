import path from "node:path";
import { fileURLToPath } from "node:url";

import { Data, Effect, FileSystem, Option, Schema } from "effect";

/**
 * The rules the person who runs this machine wrote for their agents. Claude Code reads CLAUDE.md,
 * not AGENTS.md, so each Claude home gets a link to this one file.
 */
export const instructionsPath = (data: string) =>
  path.join(data, ".config", "devbox", "AGENTS.md");

/**
 * What every machine was linked to before the rules were the person's own. Nothing new links here,
 * but homes from then still do, so the file stays until they have moved.
 */
export const SHIPPED_INSTRUCTIONS = fileURLToPath(
  new URL("../../instructions/AGENTS.md", import.meta.url)
);

const T3Settings = Schema.fromJsonString(
  Schema.Struct({
    providerInstances: Schema.optional(
      Schema.Record(Schema.String, Schema.Unknown)
    ),
  })
);

/** Whether `text` is settings of T3's that `claudeHomes` can read. */
export const isT3Settings = (text: string) =>
  Option.isSome(Schema.decodeUnknownOption(T3Settings)(text));

const ClaudeInstance = Schema.Struct({
  driver: Schema.Literal("claudeAgent"),
  config: Schema.optional(
    Schema.Struct({ homePath: Schema.optional(Schema.String) })
  ),
});

const expandHome = (dir: string, home: string) => {
  if (dir === "~") {
    return home;
  }

  return dir.startsWith("~/") ? path.join(home, dir.slice(2)) : dir;
};

/** The home of a Claude instance with no homePath of its own, which is $CLAUDE_CONFIG_DIR. */
export const defaultClaudeHome = (data: string) => path.join(data, ".claude");

/**
 * Every Claude provider instance in T3's settings has its own config home, and each home reads its
 * own CLAUDE.md. An instance without a homePath uses $CLAUDE_CONFIG_DIR, which comes first. T3 saves
 * a homePath nobody set as "", so an empty one counts as none.
 */
export const claudeHomes = (
  settings: Option.Option<string>,
  home: string,
  data: string
) => {
  const fallback = defaultClaudeHome(data);

  const instances = Option.flatMap(
    settings,
    Schema.decodeUnknownOption(T3Settings)
  ).pipe(
    Option.map((decoded) => Object.values(decoded.providerInstances ?? {})),
    Option.getOrElse(() => [])
  );

  const homes = instances.flatMap((instance) =>
    Option.match(Schema.decodeUnknownOption(ClaudeInstance)(instance), {
      onNone: () => [],
      onSome: ({ config }) => {
        const configured = config?.homePath?.trim() ?? "";

        return [configured === "" ? fallback : expandHome(configured, home)];
      },
    })
  );

  return [...new Set([fallback, ...homes])];
};

export type InstructionsLink = Data.TaggedEnum<{
  Linked: {};
  Link: {};
  NotOurs: {};
}>;

export const InstructionsLink = Data.taggedEnum<InstructionsLink>();

export interface InstructionsSource {
  readonly path: string;
  readonly text: string;
}

/**
 * What `file` says, and none when there is no such file. For one devbox may not read, such as one
 * sudo wrote, it is the error: devbox did not write that file, and the error is no copy of a source,
 * even an empty one, so nothing replaces it.
 */
export const textThere = (file: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.readFileString(file).pipe(
      Effect.map(Option.some),
      Effect.catch((error) =>
        Effect.succeed(
          error.reason._tag === "PermissionDenied"
            ? Option.some(error.message)
            : Option.none()
        )
      )
    )
  );

/**
 * A regular file that is a byte-for-byte copy of the source loses nothing as a link. Neither does a
 * link whose target is gone, which is what a link becomes when its source moves in this repo.
 */
export const instructionsLink = (
  now: {
    readonly target: Option.Option<string>;
    readonly text: Option.Option<string>;
  },
  source: InstructionsSource
) =>
  Option.match(now.target, {
    onSome: (target) => {
      if (target === source.path) {
        return InstructionsLink.Linked();
      }

      return Option.isNone(now.text)
        ? InstructionsLink.Link()
        : InstructionsLink.NotOurs();
    },
    onNone: () =>
      Option.isNone(now.text) || now.text.value === source.text
        ? InstructionsLink.Link()
        : InstructionsLink.NotOurs(),
  });

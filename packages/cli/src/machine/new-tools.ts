import { pathsOf } from "@devbox/machine/config.ts";
import { UsageError } from "@devbox/machine/errors.ts";
import { Host } from "@devbox/machine/host.ts";
import { exists } from "@devbox/machine/paths.ts";
import { processEnv } from "@devbox/machine/settings.ts";
import { isListedTool } from "@devbox/machine/tool-list.ts";
import { otherTools } from "@devbox/machine/tools.ts";
import type { ToolIds } from "@devbox/machine/tools.ts";
import { Effect, Option, Schema } from "effect";

import { ensureMise } from "./setup.ts";

/** Why mise cannot say whether it knows the tools a run names. */
export class MiseSaysNothing extends Schema.TaggedError<MiseSaysNothing>()(
  "MiseSaysNothing",
  { message: Schema.String, hint: Schema.String }
) {}

const Rows = Schema.fromJsonString(
  Schema.Array(
    Schema.Struct({
      short: Schema.String,
      backends: Schema.Array(Schema.String),
      aliases: Schema.optional(Schema.Array(Schema.String)),
    })
  )
);

type Row = (typeof Rows.Type)[number];

const NO_WORDS: readonly string[] = [];

const isPlugin = (backend: string) => /^(?:asdf|vfox):/u.test(backend);

/**
 * Why the machine does not take a tool mise's registry has these rows for, or none. mise installs a
 * tool with the first of its backends, and a plugin there runs a script of the plugin's author, so
 * a tool whose first is a plugin is not taken. Under a second name mise would install the tool, but
 * the hub, the lists and mise's files would then have two names for one thing.
 */
const troubleOf = (rows: readonly Row[], id: string) => {
  const named = rows.filter(({ short }) => short === id);

  const main = rows.find(
    ({ aliases = NO_WORDS, short }) =>
      aliases.includes(id) && !aliases.includes(short)
  );

  const [row] = named;

  if (main !== undefined && main.short !== id) {
    return Option.some(`mise's name for ${id} is ${main.short}`);
  }

  if (row === undefined) {
    return Option.some(`mise knows no tool named ${id}`);
  }

  return isPlugin(row.backends[0] ?? "asdf:")
    ? Option.some(
        `mise installs ${id} with a plugin, which devbox does not run`
      )
    : Option.none<string>();
};

const rowsOf = (mise: string, env: Record<string, string>) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const ran = yield* host.run([mise, "registry", "--json"], {
      env,
      timeoutMs: 30_000,
    });

    return yield* Schema.decodeUnknownEffect(Rows)(ran.stdout).pipe(
      Effect.mapError(
        () =>
          new MiseSaysNothing({
            message: `${mise} does not say which tools it knows`,
            hint: "it may be too old: `devbox update` brings a newer one",
          })
      )
    );
  });

/**
 * Which of the tools a set of dotfiles names the machine's mise does not take, so that the rest of
 * the set can come without them. None where there is no mise yet to ask, or one that does not say:
 * then the `devbox up` that follows asks it again, and refuses.
 */
export const toolsNotTaken = (
  data: string,
  words: readonly string[],
  had: ToolIds
) =>
  Effect.gen(function* () {
    const { mise } = pathsOf(data);

    const fresh = words.filter(
      (word) => !isListedTool(word) && !had.some((id) => id === word)
    );

    if (fresh.length === 0 || !(yield* exists(mise))) {
      return NO_WORDS;
    }

    return yield* rowsOf(mise, processEnv(data)).pipe(
      Effect.map((rows) =>
        fresh.filter((word) => Option.isSome(troubleOf(rows, word)))
      ),
      Effect.orElseSucceed(() => NO_WORDS)
    );
  });

/**
 * Refuses a run that names a tool outside devbox's own list that mise does not know, before anything
 * is written. mise answers from the registry it carries, with no network. A tool in `had` was asked
 * about when it came, so a registry that drops it later stops no run. mise is installed first where
 * there is none, except with `--no-setup`, which installs nothing: then the run that installs the
 * tools is the one that finds out.
 */
export const checkNewTools = (
  { data, setup }: { readonly data: string; readonly setup: boolean },
  chosen: ToolIds,
  had: ToolIds
) =>
  Effect.gen(function* () {
    const fresh = otherTools(chosen).filter((id) => !had.includes(id));
    const { mise } = pathsOf(data);

    if (fresh.length === 0 || (!setup && !(yield* exists(mise)))) {
      return;
    }

    const env = processEnv(data);

    if (!(yield* ensureMise(data, env))) {
      return yield* new MiseSaysNothing({
        message: `cannot download mise, which says whether there is a tool named ${fresh.join(" or ")}`,
        hint: "check that this machine reaches https://mise.run, then run it again",
      });
    }

    const rows = yield* rowsOf(mise, env);
    const troubles = fresh.flatMap((id) => Option.toArray(troubleOf(rows, id)));

    if (troubles.length > 0) {
      return yield* new UsageError({
        message: `${troubles.join(", and ")}. Nothing was changed`,
        hint: "https://mise.jdx.dev/registry.html lists the names. `devbox update` brings a newer mise, which may know more",
      });
    }
  });

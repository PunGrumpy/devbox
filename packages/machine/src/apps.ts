import path from "node:path";

import { Brand, Effect, Option, Result, Schema } from "effect";

import { APP_IDS, appName } from "./app-list.ts";
import type { AppId } from "./app-list.ts";
import {
  idsJson,
  installedFile,
  parseIdsFlag,
  pickIds,
  readSavedIds,
} from "./choice.ts";
import type { Registry } from "./choice.ts";
import { Host } from "./host.ts";
import type { RunOptions } from "./host.ts";
import { exists } from "./paths.ts";

export const APP_REGISTRY: Registry<AppId> = {
  noun: "app",
  ids: APP_IDS,
  nameOf: appName,
  example: "rex,herdr",
};

/** Unique and in APPS order. Only `normalizeApps` builds one. */
export type AppIds = Brand.Branded<readonly AppId[], "AppIds">;

const AppIds = Brand.nominal<AppIds>();

export const normalizeApps = (ids: Iterable<AppId>) => {
  const wanted = new Set(ids);

  return AppIds(APP_IDS.filter((id) => wanted.has(id)));
};

/** `--apps`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseAppsFlag = (text: string) =>
  Result.map(parseIdsFlag(APP_REGISTRY, text), (ids) =>
    ids === "pick" ? ids : normalizeApps(ids)
  );

const APP_SOURCES = ["flag", "picked", "saved", "rex", "default"] as const;

/**
 * Why a run keeps T3 Code that its choice leaves out. `before-apps`: T3 Code was here before it was
 * one of `--apps`, when every saved list and every `--apps` meant the apps beside it. `default`:
 * devbox gave it to a machine that named no apps, back when T3 Code was what such a machine got.
 */
export type KeptT3 = "before-apps" | "default";

/** Where the apps came from. `rex` is the `--rex` that machines set up before `--apps` existed still record. */
export interface AppChoice {
  readonly ids: AppIds;
  readonly from: (typeof APP_SOURCES)[number];
  /** T3 Code was on this machine and the choice left it out, so this run keeps it, and why. */
  readonly keptT3: KeptT3 | null;
}

/**
 * A person made the choice, so it is saved. Saving the one `--rex` made is what lets `--apps none`
 * turn Rex off later, and saving the one that kept T3 Code is what makes it a choice from then on.
 */
export const rememberedApps = (choice: AppChoice) =>
  choice.from === "flag" ||
  choice.from === "picked" ||
  choice.from === "rex" ||
  choice.keptT3 !== null;

export const appsFile = (data: string) =>
  path.join(data, ".config", "devbox", "apps.json");

/** The package.json npm writes for T3 Code under `<data>`. T3 Code is installed when it is there. */
export const t3PackageFile = (data: string) =>
  path.join(data, ".local", "lib", "node_modules", "t3", "package.json");

export const appsJson = (ids: AppIds) => idsJson(APP_REGISTRY, ids);

export const readSavedApps = (data: string) =>
  Effect.map(
    readSavedIds(APP_REGISTRY, appsFile(data)),
    Option.map(normalizeApps)
  );

/** What a machine that names no apps gets: no app, or Rex alone when the legacy `--rex` asks for it. */
export const defaultApps = (rex: boolean) => normalizeApps(rex ? ["rex"] : []);

/** The apps a machine had before this run, when devbox kept no list of what it installed: the saved list, else Rex when `--rex` asks for it. */
export const appsBefore = (saved: Option.Option<AppIds>, rex: boolean) =>
  Option.getOrElse(saved, () => defaultApps(rex));

/**
 * What the machine shows of T3 Code before this run. `listed`: the list of what devbox installed
 * names it, so devbox set it up as an app. `unlisted`: its package is under `<data>` and that list
 * does not name it, so it was here before it was one of `--apps`. `none`: neither.
 */
export type T3Here = "none" | "unlisted" | "listed";

export const t3Here = (data: string) =>
  Effect.gen(function* () {
    const recorded = yield* readSavedIds(
      APP_REGISTRY,
      installedFile(APP_REGISTRY, data)
    );

    if (Option.exists(recorded, (ids) => ids.includes("t3"))) {
      return "listed" satisfies T3Here;
    }

    const installed = yield* exists(t3PackageFile(data));

    return (installed ? "unlisted" : "none") satisfies T3Here;
  });

/** The apps a person named on this run: with `--apps`, or by ticking them for `--apps pick`. */
export interface NamedApps {
  readonly ids: AppIds;
  readonly from: "flag" | "picked";
}

/** What decides a machine's apps: `--apps`, the saved list, the legacy `--rex`, and what it shows of T3 Code. */
export interface AppInputs {
  readonly flag: Option.Option<NamedApps>;
  readonly saved: Option.Option<AppIds>;
  readonly rex: boolean;
  readonly t3: T3Here;
}

const keptT3Of = (inputs: AppInputs) => {
  const nobodyChose = Option.isNone(inputs.flag) && Option.isNone(inputs.saved);

  if (inputs.t3 === "unlisted") {
    return "before-apps" satisfies KeptT3;
  }

  return inputs.t3 === "listed" && nobodyChose
    ? ("default" satisfies KeptT3)
    : null;
};

const named = (inputs: AppInputs) => {
  const fromSaved = Option.map(inputs.saved, (ids) => ({
    from: "saved" as const,
    ids,
  }));

  const nothingNamed = {
    from: inputs.rex ? ("rex" as const) : ("default" as const),
    ids: defaultApps(inputs.rex),
  };

  return Option.getOrElse(
    Option.orElse(inputs.flag, () => fromSaved),
    () => nothingNamed
  );
};

/**
 * The one rule for a machine's apps, which `devbox up` sets up and the spoke and devboxd report as
 * chosen: the flag, else the saved list, else no app (Rex alone for `--rex`). On top of that, T3
 * Code the machine already has stays though the choice leaves it out. T3 Code from before it was
 * one of `--apps` stays whatever the choice, since every saved list and `--apps` then meant the
 * apps beside it. T3 Code devbox listed as installed while nothing was saved came as the default,
 * when a machine that named nothing got it, so it stays until a person chooses.
 */
export const decideApps = (inputs: AppInputs) => {
  const { ids, from } = named(inputs);
  const kept = keptT3Of(inputs);
  const keeps = kept !== null && !ids.includes("t3");

  return {
    from,
    ids: normalizeApps(keeps ? [...ids, "t3"] : ids),
    keptT3: keeps ? kept : null,
  } satisfies AppChoice;
};

/** The apps a run of `devbox up` with no `--apps` sets up, which the spoke and devboxd report as chosen. */
export const chosenApps = (
  saved: Option.Option<AppIds>,
  rex: boolean,
  data: string
) =>
  Effect.map(t3Here(data), (t3) =>
    decideApps({ flag: Option.none(), saved, rex, t3 })
  );

/**
 * The apps `devbox up` sets up: the flag, else what `chosenApps` says. `--apps pick` asks, with what
 * a run without the flag would set up ticked, and the answer counts as the flag.
 */
export const chooseApps = (
  flag: Option.Option<"pick" | AppIds>,
  saved: Option.Option<AppIds>,
  rex: boolean,
  data: string
) =>
  Effect.gen(function* () {
    if (Option.isNone(flag)) {
      return yield* chosenApps(saved, rex, data);
    }

    const t3 = yield* t3Here(data);

    const ids =
      flag.value === "pick"
        ? normalizeApps(
            yield* pickIds(
              APP_REGISTRY,
              "Which apps should this machine run?",
              decideApps({ flag: Option.none(), saved, rex, t3 }).ids
            )
          )
        : flag.value;

    return decideApps({
      flag: Option.some({
        ids,
        from: flag.value === "pick" ? "picked" : "flag",
      }),
      saved,
      rex,
      t3,
    });
  });

/** Why an app is not set up. It never fails `devbox up`; the next run tries again. */
export class AppFailed extends Schema.TaggedError<AppFailed>()("AppFailed", {
  id: Schema.String,
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

export const failedAs =
  (id: AppId) =>
  ({ message }: { readonly message: string }) =>
    Effect.fail(new AppFailed({ id, message }));

/** Runs a command the app is not set up without. */
export const mustRun =
  (id: AppId) => (argv: readonly string[], options?: RunOptions) =>
    Effect.gen(function* () {
      const host = yield* Host;
      const ran = yield* host.run(argv, options);

      if (ran.code !== 0) {
        return yield* new AppFailed({
          id,
          message: `${argv.join(" ")} exited with ${ran.code}`,
          hint: ran.stderr.trim() || undefined,
        });
      }

      return ran;
    });

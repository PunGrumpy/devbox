import path from "node:path";

import {
  Brand,
  Data,
  Effect,
  FileSystem,
  Option,
  Result,
  Schema,
} from "effect";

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

export type AppsFlag = Data.TaggedEnum<{
  Pick: {};
  Set: { readonly ids: AppIds };
}>;

export const AppsFlag = Data.taggedEnum<AppsFlag>();

/** `--apps`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseAppsFlag = (text: string) =>
  Result.map(parseIdsFlag(APP_REGISTRY, text), (ids) =>
    ids === "pick" ? AppsFlag.Pick() : AppsFlag.Set({ ids: normalizeApps(ids) })
  );

const APP_SOURCES = ["flag", "picked", "saved", "rex", "default"] as const;

/** Where the apps came from. `rex` is the `--rex` that machines set up before `--apps` existed still record. */
export interface AppChoice {
  readonly ids: AppIds;
  readonly from: (typeof APP_SOURCES)[number];
  /** T3 Code was here before it was one of `--apps`, and the choice left it out, so this run keeps it. */
  readonly keptT3: boolean;
}

/**
 * A person made the choice, so it is saved. Saving the one `--rex` made is what lets `--apps none`
 * turn Rex off later, and saving the one that kept T3 Code is what makes it a choice from then on.
 */
export const rememberedApps = (choice: AppChoice) =>
  choice.from === "flag" ||
  choice.from === "picked" ||
  choice.from === "rex" ||
  choice.keptT3;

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

/** What a machine that names no apps gets: T3 Code, and Rex as well when the legacy `--rex` asks for it. */
export const defaultApps = (rex: boolean) =>
  normalizeApps(rex ? ["t3", "rex"] : ["t3"]);

/** The apps a machine had before this run, when devbox kept no list of what it installed: the saved list, else Rex when `--rex` asks for it. */
export const appsBefore = (saved: Option.Option<AppIds>, rex: boolean) =>
  Option.getOrElse(saved, () => normalizeApps(rex ? ["rex"] : []));

const hadT3Before = (data: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const installed = yield* fs
      .exists(t3PackageFile(data))
      .pipe(Effect.orElseSucceed(() => false));

    if (!installed) {
      return false;
    }

    const recorded = yield* readSavedIds(
      APP_REGISTRY,
      installedFile(APP_REGISTRY, data)
    );

    return !Option.exists(recorded, (ids) => ids.includes("t3"));
  });

interface Named {
  readonly ids: readonly AppId[];
  readonly from: AppChoice["from"];
}

const keepingT3 = (legacy: boolean, named: Named) =>
  ({
    ids: normalizeApps(legacy ? [...named.ids, "t3"] : named.ids),
    from: named.from,
    keptT3: legacy && !named.ids.includes("t3"),
  }) satisfies AppChoice;

/**
 * The apps a run of `devbox up` with no `--apps` sets up, which the spoke reports as chosen: the
 * saved list, else T3 Code (with Rex for `--rex`). On top of every source sits one rule: when T3
 * Code is installed under `<data>` and the list of what devbox installed does not name it, the
 * machine had T3 Code before it was one of `--apps`, when every saved list and every `--apps` meant
 * the apps beside it, so this run keeps it.
 */
export const chosenApps = (
  saved: Option.Option<AppIds>,
  rex: boolean,
  data: string
) =>
  Effect.map(hadT3Before(data), (legacy) =>
    keepingT3(
      legacy,
      Option.match(saved, {
        onSome: (ids) => ({ ids, from: "saved" }),
        onNone: () => ({
          ids: defaultApps(rex),
          from: rex ? "rex" : "default",
        }),
      })
    )
  );

/**
 * The apps `devbox up` sets up: the flag, else what `chosenApps` says. `--apps pick` asks, with what
 * a run without the flag would set up ticked. T3 Code that was here before it was a choice stays
 * for this run, whatever the choice says.
 */
export const chooseApps = (
  flag: Option.Option<AppsFlag>,
  saved: Option.Option<AppIds>,
  rex: boolean,
  data: string
) =>
  Effect.gen(function* () {
    if (Option.isNone(flag)) {
      return yield* chosenApps(saved, rex, data);
    }

    const legacy = yield* hadT3Before(data);

    if (flag.value._tag === "Set") {
      return keepingT3(legacy, { ids: flag.value.ids, from: "flag" });
    }

    const picked = yield* pickIds(
      APP_REGISTRY,
      "Which apps should this machine run?",
      (yield* chosenApps(saved, rex, data)).ids
    );

    return keepingT3(legacy, { ids: picked, from: "picked" });
  });

/** Why an app is not set up. It never fails `devbox up`; the next run tries again. */
export class AppFailed extends Schema.TaggedError<AppFailed>()("AppFailed", {
  id: Schema.String,
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

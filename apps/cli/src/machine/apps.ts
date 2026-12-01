import path from "node:path";

import { Brand, Data, Effect, Option, Result, Schema } from "effect";

import { idsJson, parseIdsFlag, pickIds, readSavedIds } from "./choice.ts";
import type { Registry } from "./choice.ts";

/** Programs a machine can run beside T3 Code. The order is the display order and the order of apps.json. */
export const APPS = [
  { id: "rex", name: "Rex Server" },
  { id: "herdr", name: "herdr" },
  { id: "orca", name: "Orca" },
] as const;

export type AppId = (typeof APPS)[number]["id"];

export const isAppId = (word: string): word is AppId =>
  APPS.some((app) => app.id === word);

export const appName = (id: AppId) =>
  APPS.find((app) => app.id === id)?.name ?? id;

const REGISTRY: Registry<AppId> = {
  noun: "app",
  ids: APPS.map((app) => app.id),
  nameOf: appName,
  example: "rex,herdr",
};

/** Unique and in APPS order. Only `normalizeApps` builds one. */
export type AppIds = Brand.Branded<readonly AppId[], "AppIds">;

const AppIds = Brand.nominal<AppIds>();

export const normalizeApps = (ids: Iterable<AppId>) => {
  const wanted = new Set(ids);

  return AppIds(APPS.flatMap((app) => (wanted.has(app.id) ? [app.id] : [])));
};

export type AppsFlag = Data.TaggedEnum<{
  Pick: {};
  Set: { readonly ids: AppIds };
}>;

export const AppsFlag = Data.taggedEnum<AppsFlag>();

/** `--apps`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseAppsFlag = (text: string) =>
  Result.map(parseIdsFlag(REGISTRY, text), (ids) =>
    ids === "pick" ? AppsFlag.Pick() : AppsFlag.Set({ ids: normalizeApps(ids) })
  );

const APP_SOURCES = ["flag", "picked", "saved", "rex", "default"] as const;

/** Where the apps came from. `rex` is the `--rex` that machines set up before `--apps` existed still record. */
export interface AppChoice {
  readonly ids: AppIds;
  readonly from: (typeof APP_SOURCES)[number];
}

/** A person made the choice, so it is saved. Saving the one `--rex` made is what lets `--apps none` turn Rex off later. */
export const rememberedApps = (choice: AppChoice) =>
  choice.from === "flag" || choice.from === "picked" || choice.from === "rex";

export const appsFile = (data: string) =>
  path.join(data, ".config", "devbox", "apps.json");

export const appsJson = (ids: AppIds) => idsJson(REGISTRY, ids);

export const readSavedApps = (data: string) =>
  Effect.map(readSavedIds(REGISTRY, appsFile(data)), Option.map(normalizeApps));

/** The apps a machine had before this run: the saved list, else Rex when `--rex` asks for it. */
export const appsBefore = (saved: Option.Option<AppIds>, rex: boolean) =>
  Option.getOrElse(saved, () => normalizeApps(rex ? ["rex"] : []));

/** The flag wins, then the saved list, then `--rex`, then none. Only `--apps pick` asks. */
export const chooseApps = (
  flag: Option.Option<AppsFlag>,
  saved: Option.Option<AppIds>,
  rex: boolean
) =>
  Effect.gen(function* () {
    if (Option.isSome(flag)) {
      if (flag.value._tag === "Set") {
        return { ids: flag.value.ids, from: "flag" } satisfies AppChoice;
      }

      const picked = yield* pickIds(
        REGISTRY,
        "Which apps should run beside T3 Code?",
        appsBefore(saved, rex)
      );

      return {
        ids: normalizeApps(picked),
        from: "picked",
      } satisfies AppChoice;
    }

    if (Option.isSome(saved)) {
      return { ids: saved.value, from: "saved" } satisfies AppChoice;
    }

    return (
      rex
        ? { ids: normalizeApps(["rex"]), from: "rex" }
        : { ids: normalizeApps([]), from: "default" }
    ) satisfies AppChoice;
  });

/** Why an app is not set up. It never fails `devbox up`; the next run tries again. */
export class AppFailed extends Schema.TaggedError<AppFailed>()("AppFailed", {
  id: Schema.String,
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

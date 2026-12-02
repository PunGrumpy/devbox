import path from "node:path";

import { Brand, Data, Effect, Option, Result } from "effect";

import { Output } from "../output.ts";
import { idsJson, parseIdsFlag, pickIds, readSavedIds } from "./choice.ts";
import type { Registry } from "./choice.ts";
import { TOOL_IDS, TOOLS, toolName, toolSpec } from "./tool-list.ts";
import type { ToolId } from "./tool-list.ts";

const REGISTRY: Registry<ToolId> = {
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
  Result.map(parseIdsFlag(REGISTRY, text), (ids) =>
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

export const toolsJson = (ids: ToolIds) => idsJson(REGISTRY, ids);

export const readSavedTools = (data: string) =>
  Effect.map(
    readSavedIds(REGISTRY, toolsFile(data)),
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

const isToolId = (word: string): word is ToolId =>
  TOOL_IDS.some((id) => id === word);

export const toolsStamp = (ids: ToolIds) => `${ids.join(",")}\n`;

/**
 * The tools mise is known to have installed. The stamp is written only after mise succeeds, so a
 * failed or skipped install is tried again. A machine from before the stamp, which saved no choice,
 * has the defaults.
 */
export const toolsInstalled = (
  stamp: Option.Option<string>,
  saved: Option.Option<ToolIds>,
  setUp: boolean
) =>
  Option.match(stamp, {
    onNone: () =>
      Option.isNone(saved) && setUp ? DEFAULT_TOOLS : normalizeTools([]),
    onSome: (text) => normalizeTools(text.trim().split(",").filter(isToolId)),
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
        REGISTRY,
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

const miseName = (id: ToolId) => toolSpec(id).split("@")[0] ?? id;

/** A tool no longer chosen stays installed, with a line on how to remove it. */
export const noteDroppedTools = (chosen: ToolIds, before: ToolIds) =>
  Effect.gen(function* () {
    const out = yield* Output;

    for (const id of before) {
      if (!chosen.includes(id)) {
        yield* out.note(
          `skipped ${toolName(id)}: no longer chosen, left installed. \`mise unuse --global ${miseName(id)}\` removes it`
        );
      }
    }
  });

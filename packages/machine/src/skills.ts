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

import { idsJson, parseIdsFlag, pickIds, readSavedIds } from "./choice.ts";
import type { Registry } from "./choice.ts";
import { SKILL_IDS, skillName } from "./skill-list.ts";
import type { SkillId } from "./skill-list.ts";

/** A repo `npx skills` adds from, and the skills in it. No skills adds the one named after the repo. */
export interface SkillSource {
  readonly repo: string;
  readonly skills: readonly string[];
}

export const skillsAddArgs = (
  source: SkillSource,
  agents: readonly string[]
) => [
  "npx",
  "-y",
  "skills",
  "add",
  source.repo,
  ...(source.skills.length === 0 ? [] : ["--skill", ...source.skills]),
  "--global",
  "--yes",
  "--copy",
  "--agent",
  ...agents,
];

/** Takes skills off every agent `skills` put them on. */
export const skillsRemoveArgs = (skills: readonly string[]) => [
  "npx",
  "-y",
  "skills",
  "remove",
  ...skills,
  "--global",
  "--yes",
];

export const SKILL_REGISTRY: Registry<SkillId> = {
  noun: "skill",
  ids: SKILL_IDS,
  nameOf: skillName,
  example: "grilling,emil",
};

/** Unique and in SKILLS order. Only `normalizeSkills` builds one. */
export type SkillIds = Brand.Branded<readonly SkillId[], "SkillIds">;

const SkillIds = Brand.nominal<SkillIds>();

export const normalizeSkills = (ids: Iterable<SkillId>) => {
  const wanted = new Set(ids);

  return SkillIds(SKILL_IDS.filter((id) => wanted.has(id)));
};

/** What a machine that chose nothing gets. */
export const NO_SKILLS = normalizeSkills([]);

/** What devbox put on every machine before `--skills` existed. */
export const ALL_SKILLS = normalizeSkills(SKILL_IDS);

export type SkillsFlag = Data.TaggedEnum<{
  Pick: {};
  Set: { readonly ids: SkillIds };
}>;

export const SkillsFlag = Data.taggedEnum<SkillsFlag>();

/** `--skills`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseSkillsFlag = (text: string) =>
  Result.map(parseIdsFlag(SKILL_REGISTRY, text), (ids) =>
    ids === "pick"
      ? SkillsFlag.Pick()
      : SkillsFlag.Set({ ids: normalizeSkills(ids) })
  );

const SKILL_SOURCES = ["flag", "picked", "saved", "kept", "default"] as const;

export interface SkillChoice {
  readonly ids: SkillIds;
  /** `kept` is a machine devbox put every skill on before they were a choice, which keeps them. */
  readonly from: (typeof SKILL_SOURCES)[number];
}

/** A person made the choice, or the machine kept what it had, so it is saved. Choosing nothing is not. */
export const rememberedSkills = (choice: SkillChoice) =>
  choice.from === "flag" || choice.from === "picked" || choice.from === "kept";

export const skillsFile = (data: string) =>
  path.join(data, ".config", "devbox", "skills.json");

export const skillsJson = (ids: SkillIds) => idsJson(SKILL_REGISTRY, ids);

/**
 * The stamp devbox wrote once it put the whole list from its author's dotfiles on a machine. It is
 * read only to tell such a machine apart, and `devbox up` deletes it once it has recorded the skills
 * as installed.
 */
export const oldSkillsStamp = (data: string) =>
  path.join(data, ".devbox-skills");

/**
 * Which agents `installSkills` added skills for, on its first line, then one line per entry it
 * added: its repo and its skills. The next run adds only what that does not name.
 */
export const skillsAddedFile = (data: string) =>
  path.join(data, ".config", "devbox", "skills-added");

export const readSavedSkills = (data: string) =>
  Effect.map(
    readSavedIds(SKILL_REGISTRY, skillsFile(data)),
    Option.map(normalizeSkills)
  );

/** Whether devbox put every skill on this machine before they were a choice. */
export const hadEverySkill = (data: string) =>
  Effect.flatMap(FileSystem.FileSystem, (fs) =>
    fs.exists(oldSkillsStamp(data)).pipe(Effect.orElseSucceed(() => false))
  );

const savedOrKept = (saved: Option.Option<SkillIds>, hadAll: boolean) =>
  Option.getOrElse(saved, () => (hadAll ? ALL_SKILLS : NO_SKILLS));

/** Saved, else every skill on a machine that had them all, else none. `serve` uses this; it never asks. */
export const currentSkills = (data: string) =>
  Effect.gen(function* () {
    const saved = yield* readSavedSkills(data);

    return savedOrKept(saved, yield* hadEverySkill(data));
  });

/**
 * The skills a machine had before this run, when devbox kept no list of what it installed: every
 * one on a machine that had them all, else the saved list, else none.
 */
export const skillsBefore = (saved: Option.Option<SkillIds>, hadAll: boolean) =>
  hadAll ? ALL_SKILLS : Option.getOrElse(saved, () => NO_SKILLS);

/**
 * The flag wins, then the saved list, then every skill on a machine that had them all, then none.
 * Only `--skills pick` asks, with what a run without the flag would install ticked.
 */
export const chooseSkills = (
  flag: Option.Option<SkillsFlag>,
  saved: Option.Option<SkillIds>,
  hadAll: boolean
) =>
  Effect.gen(function* () {
    const current = savedOrKept(saved, hadAll);

    if (Option.isSome(flag)) {
      if (flag.value._tag === "Set") {
        return { ids: flag.value.ids, from: "flag" } satisfies SkillChoice;
      }

      const picked = yield* pickIds(
        SKILL_REGISTRY,
        "Which agent skills should this machine install?",
        current
      );

      return {
        ids: normalizeSkills(picked),
        from: "picked",
      } satisfies SkillChoice;
    }

    if (Option.isSome(saved)) {
      return { ids: saved.value, from: "saved" } satisfies SkillChoice;
    }

    return {
      ids: current,
      from: hadAll ? "kept" : "default",
    } satisfies SkillChoice;
  });

/** Why `npx skills` did not take an entry off. It never fails `devbox up`; the next run tries again. */
export class SkillRemovalFailed extends Schema.TaggedError<SkillRemovalFailed>()(
  "SkillRemovalFailed",
  {
    id: Schema.String,
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

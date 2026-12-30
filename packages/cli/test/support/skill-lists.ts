import { createHash } from "node:crypto";

import { actionsHere } from "@devbox/daemon/actions.ts";
import type { SkillsReader } from "@devbox/daemon/skills.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import {
  MOST_DESCRIPTION_CHARS,
  SKILLS_CHANGED,
  skillsAskOf,
} from "@devbox/machine/skills-list.ts";
import type {
  SkillRow,
  SkillsList,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import { Effect, Option, Result } from "effect";
import { constNull, constVoid } from "effect/Function";

import { cleanReader } from "../../src/clean/reader.ts";
import { readSkills } from "../../src/hub/skill-lists.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import type { FakeMachine } from "./host.ts";
import { runWith } from "./run.ts";

/** What a machine answers a request for its skills. */
export interface SkillsAnswer {
  readonly status: number;
  readonly body: string;
}

const answering = (m: FakeMachine, skillsReader: SkillsReader) =>
  Effect.map(
    actionsHere({
      cleanReader,
      skillsReader,
      home: m.home,
      untrust: constVoid,
      who: "spoke",
    }),
    (actions) => {
      const skills = actions.get("skills");

      if (skills === undefined) {
        throw new Error("a spoke has no action for skills");
      }

      return (fields: Fields) =>
        Effect.map(
          skills({
            fields,
            hasMore: false,
            hubUrl: Option.none(),
            key: "",
            via: "socket",
          }),
          ({ body, status }) =>
            ({ status, body: JSON.stringify(body) }) satisfies SkillsAnswer
        );
    }
  );

/**
 * What `m` answers a hub that asks for its skills, as its spoke does, with every answer it gave.
 * One reader answers them all, as in a spoke that keeps running.
 */
export const skillsFrom = (m: FakeMachine) => {
  const skillsReader = newSkillsReader();

  const answer = async (fields: Fields) => {
    const { value } = await runWith(
      m,
      Effect.scoped(
        Effect.flatMap(answering(m, skillsReader), (says) => says(fields))
      )
    );

    return value;
  };

  return { answer };
};

/** The whole list of `m`, as a hub reads it, and every page it came in. */
export const listFrom = async (m: FakeMachine) => {
  const asked: SkillsAnswer[] = [];

  const { value } = await runWith(
    m,
    Effect.scoped(
      Effect.flatMap(answering(m, newSkillsReader()), (says) =>
        readSkills((fields) =>
          Effect.map(says(fields), (answered) => {
            asked.push(answered);

            return Option.some(answered);
          })
        )
      )
    )
  );

  return { asked, list: Result.getOrThrow(value) };
};

const HASH_CHARS = 12;

const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, HASH_CHARS);

/** What a skill in the list of a made-up machine says it is for. */
export type Says = (name: string) => string | null;

/** The list of a made-up machine that has one skill of each name. */
export const listNamed = (names: readonly string[], says: Says = constNull) =>
  ({
    rev: hashOf(JSON.stringify(names.map((name) => [name, says(name)]))),
    readAt: "2026-11-30T12:00:00.000Z",
    knowsSources: true,
    accounts: ["claudeAgent"],
    left: 0,
    cutAt: MOST_DESCRIPTION_CHARS,
    skills: names.toSorted().map(
      (name) =>
        ({
          name,
          hashes: [hashOf(name).slice(0, 8)],
          source: null,
          seenBy: [0],
          broken: null,
          description: says(name),
          isCut: false,
        }) satisfies SkillRow
    ),
  }) satisfies SkillsList;

/** What a machine that has `list` says of it each minute, read at `readAt`. */
export const summaryOf = (
  { rev, skills }: SkillsList,
  readAt = "2026-11-30T12:00:00.000Z"
) =>
  ({
    rev,
    readAt,
    count: skills.length,
    unsourced: skills.length,
    repos: 0,
    broken: 0,
    unread: 0,
    unseen: {},
    unlisted: 0,
  }) satisfies SkillsHere;

const refusing = (status: number, error: string) =>
  ({ status, body: JSON.stringify({ error }) }) satisfies SkillsAnswer;

/** What a made-up machine whose list `now` gives answers a request for it, `most` skills in a page. */
export const answersWith =
  (now: () => SkillsList, most = 2) =>
  (fields: Fields) =>
    Result.match(skillsAskOf(fields), {
      onFailure: (why) => refusing(400, why),
      onSuccess: ({ from, rev }) => {
        const list = now();

        if (rev !== null && rev !== list.rev) {
          return refusing(409, SKILLS_CHANGED);
        }

        const to = from + most;

        const page = {
          ...list,
          skills: list.skills.slice(from, to),
          next: to < list.skills.length ? to : null,
        } satisfies SkillsPage;

        return {
          status: 200,
          body: JSON.stringify(page),
        } satisfies SkillsAnswer;
      },
    });

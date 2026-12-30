import { createHash } from "node:crypto";

import { actionsHere } from "@devbox/daemon/actions.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { SKILLS_CHANGED, skillsAskOf } from "@devbox/machine/skills-list.ts";
import type {
  SkillRow,
  SkillsList,
  SkillsPage,
} from "@devbox/machine/skills-list.ts";
import type { SkillsHere } from "@devbox/machine/vitals.ts";
import { Effect, Option, Result } from "effect";
import { constVoid } from "effect/Function";

import { cleanReader } from "../../src/clean/reader.ts";
import { newSkillsReader } from "../../src/machine/skills-here.ts";
import type { FakeMachine } from "./host.ts";
import { runWith } from "./run.ts";

/** What a machine answers a request for its skills. */
export interface SkillsAnswer {
  readonly status: number;
  readonly body: string;
}

/**
 * What `m` answers a hub that asks for its skills, as its spoke does, with every answer it gave.
 * One reader answers them all, as in a spoke that keeps running.
 */
export const skillsFrom = (m: FakeMachine) => {
  const skillsReader = newSkillsReader();
  const asked: SkillsAnswer[] = [];
  let said = "";

  const answer = async (fields: Fields) => {
    const { err, value } = await runWith(
      m,
      Effect.scoped(
        Effect.gen(function* () {
          const actions = yield* actionsHere({
            cleanReader,
            skillsReader,
            home: m.home,
            untrust: constVoid,
            who: "spoke",
          });

          const skills = actions.get("skills");

          if (skills === undefined) {
            throw new Error("a spoke has no action for skills");
          }

          return yield* skills({
            fields,
            hasMore: false,
            hubUrl: Option.none(),
            key: "",
            via: "socket",
          });
        })
      )
    );

    said += err;
    const { body, status } = value;
    const answered = { status, body: JSON.stringify(body) };
    asked.push(answered);

    return answered;
  };

  return { answer, asked, said: () => said };
};

const HASH_CHARS = 12;

const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("hex").slice(0, HASH_CHARS);

/** The list of a made-up machine that has one skill of each name. */
export const listNamed = (names: readonly string[]) =>
  ({
    rev: hashOf(JSON.stringify(names)),
    readAt: "2026-11-30T12:00:00.000Z",
    knowsSources: true,
    accounts: ["claudeAgent"],
    left: 0,
    skills: names.toSorted().map(
      (name) =>
        ({
          name,
          hashes: [hashOf(name).slice(0, 8)],
          source: null,
          seenBy: [0],
          broken: null,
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

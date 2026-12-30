import { actionsHere } from "@devbox/daemon/actions.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Effect, Option } from "effect";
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

import { skillRefOf } from "@devbox/machine/fields.ts";
import { Http } from "@devbox/machine/http.ts";
import { refText, sameRef } from "@devbox/machine/skill-refs.ts";
import { Effect, Option, Result, Schema } from "effect";

import { json, refuse } from "./login.ts";
import type { HubRequest } from "./login.ts";

/** A search of skills.sh the hub admitted, for the page, which cannot ask skills.sh itself. */
export interface SkillsAsk {
  readonly ask: "skills";
  readonly q: string;
}

export const SKILLS_PATH = "/api/skills";

const SEARCH = "https://skills.sh/api/search";
const SEARCH_MS = 5000;
export const MAX_FOUND = 20;

const MIN_QUERY = 2;
const MAX_QUERY = 64;

/**
 * `GET /api/skills?q=<text>`. The caller is already logged in. The reply when the request is not
 * one, or the search to run.
 */
export const skillsAsk = (request: HubRequest) => {
  if (request.method !== "GET") {
    return refuse(405, "Use GET.", { allow: "GET" });
  }

  const q = (
    new URL(request.url, "http://hub").searchParams.get("q") ?? ""
  ).trim();

  if (q.length < MIN_QUERY || q.length > MAX_QUERY) {
    return refuse(
      400,
      `Search for ${MIN_QUERY} to ${MAX_QUERY} characters, as in /api/skills?q=turborepo.`
    );
  }

  return { q, ask: "skills" } satisfies SkillsAsk;
};

const Installs = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).pipe(
  Schema.catchDecoding(() => Effect.succeed(Option.some(0)))
);

const Found = Schema.fromJsonString(
  Schema.Struct({
    skills: Schema.Array(
      Schema.Struct({
        source: Schema.String,
        skillId: Schema.String,
        installs: Schema.optional(Installs),
      })
    ),
  })
);

const NOT_ANSWERING = refuse(502, "skills.sh did not answer the search.");

/**
 * What skills.sh finds for `q`: each entry that is a ref, once, in its order, with how many times
 * it was installed, or 0 when skills.sh gives no such count. Only `q` reaches skills.sh, and none
 * of what skills.sh says but those reaches the page. Only the `MAX_FOUND` entries asked for are
 * read, so an answer far longer than that costs the hub no more.
 */
export const searchSkills = (q: string) =>
  Effect.gen(function* () {
    const http = yield* Http;
    const url = new URL(SEARCH);
    url.searchParams.set("q", q);
    url.searchParams.set("limit", String(MAX_FOUND));

    const found = Option.flatMap(
      yield* http.fetchText(url.href, SEARCH_MS),
      ({ body }) => Schema.decodeUnknownOption(Found)(body)
    );

    if (Option.isNone(found)) {
      return NOT_ANSWERING;
    }

    const entries = found.value.skills.slice(0, MAX_FOUND).flatMap((entry) =>
      Result.match(skillRefOf(`${entry.source}@${entry.skillId}`), {
        onFailure: () => [],
        onSuccess: (ref) => [{ ref, installs: entry.installs ?? 0 }],
      })
    );

    return json(200, {
      skills: entries
        .filter(
          ({ ref }, i) =>
            entries.findIndex((other) => sameRef(other.ref, ref)) === i
        )
        .map(({ ref, installs }) => ({ installs, ref: refText(ref) })),
    });
  });

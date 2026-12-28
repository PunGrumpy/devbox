import { Http, okBody } from "@devbox/machine/http.ts";
import { Effect, Option, Schema } from "effect";

import type { Kv } from "./enroll.ts";

const REGISTRY = "https://registry.npmjs.org/t3/nightly";

const RELEASES = "https://api.github.com/repos/pingdotgg/t3os/releases/latest";

const ASK_MS = 10_000;

const Manifest = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String })
);

const Release = Schema.fromJsonString(
  Schema.Struct({
    tag_name: Schema.String.check(
      Schema.isPattern(/^v\d{1,4}\.\d{1,4}\.\d{1,4}$/u)
    ),
  })
);

const versionAt = (registry: string) =>
  Effect.gen(function* () {
    const http = yield* Http;

    return Option.flatMap(yield* http.fetchText(registry, ASK_MS), ({ body }) =>
      Option.map(
        Schema.decodeUnknownOption(Manifest)(body),
        ({ version }) => version
      )
    );
  });

const releaseAt = (releases: string) =>
  Effect.gen(function* () {
    const http = yield* Http;

    const answer = yield* http.request(
      releases,
      {
        method: "GET",
        headers: {
          accept: "application/vnd.github+json",
          "user-agent": "devbox-hub",
        },
      },
      ASK_MS
    );

    return Option.flatMap(okBody(answer), (body) =>
      Option.map(Schema.decodeUnknownOption(Release)(body), (release) =>
        release.tag_name.slice(1)
      )
    );
  });

/** The newest T3 Code the npm registry names, or none when it does not answer. */
export const latestT3 = versionAt(REGISTRY);

/** The newest t3os GitHub names, as a machine writes its own, or none when it does not answer. */
export const latestT3os = releaseAt(RELEASES);

const HOUR_MS = 60 * 60 * 1000;

type Of = "t3" | "t3os";

const askHourly = <E, R>(
  kv: Kv,
  now: number,
  of: Of,
  ask: Effect.Effect<Option.Option<string>, E, R>
) =>
  Effect.gen(function* () {
    const asked = Number(kv.get(`${of}-asked`));

    if (Number.isSafeInteger(asked) && now - asked < HOUR_MS) {
      return;
    }

    kv.put(`${of}-asked`, String(now));

    const version = yield* ask;

    if (Option.isSome(version)) {
      kv.put(`${of}-latest`, version.value);
    }
  });

/**
 * Asks the registry for the newest T3 Code when the hub has not asked in the last hour, and keeps
 * what it answers. A registry that does not answer leaves the version kept before. `registry` is
 * the manifest's URL, npm's unless a test points it at a fake.
 */
export const askLatestT3 = (kv: Kv, now: number, registry = REGISTRY) =>
  askHourly(kv, now, "t3", versionAt(registry));

/** Asks GitHub for the newest t3os, as `askLatestT3` asks npm for T3 Code. */
export const askLatestT3os = (kv: Kv, now: number, releases = RELEASES) =>
  askHourly(kv, now, "t3os", releaseAt(releases));

/** The newest T3 Code and t3os the hub was last told of, each null before it has been. */
export const keptLatest = (kv: Kv) => ({
  t3: kv.get("t3-latest") ?? null,
  t3os: kv.get("t3os-latest") ?? null,
});

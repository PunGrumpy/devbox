import { Http } from "@devbox/machine/http.ts";
import { Effect, Option, Schema } from "effect";

import type { Kv } from "./enroll.ts";

const REGISTRY = "https://registry.npmjs.org/t3/nightly";

const Manifest = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String })
);

const versionAt = (registry: string) =>
  Effect.gen(function* () {
    const http = yield* Http;

    return Option.flatMap(yield* http.fetchText(registry, 10_000), ({ body }) =>
      Option.map(
        Schema.decodeUnknownOption(Manifest)(body),
        ({ version }) => version
      )
    );
  });

/** The newest T3 Code the npm registry names, or none when it does not answer. */
export const latestT3 = versionAt(REGISTRY);

const ASKED = "t3-asked";
const LATEST = "t3-latest";
const HOUR_MS = 60 * 60 * 1000;

/**
 * Asks the registry for the newest T3 Code when the hub has not asked in the last hour, and keeps
 * what it answers. A registry that does not answer leaves the version kept before. `registry` is
 * the manifest's URL, npm's unless a test points it at a fake.
 */
export const askLatestT3 = (kv: Kv, now: number, registry = REGISTRY) =>
  Effect.gen(function* () {
    const asked = Number(kv.get(ASKED));

    if (Number.isSafeInteger(asked) && now - asked < HOUR_MS) {
      return;
    }

    kv.put(ASKED, String(now));

    const version = yield* versionAt(registry);

    if (Option.isSome(version)) {
      kv.put(LATEST, version.value);
    }
  });

/** The newest T3 Code the registry last named, or null before it has answered. */
export const keptLatestT3 = (kv: Kv) => kv.get(LATEST) ?? null;

import { hubUrlFlag, lastSetUp, recordUp } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { PublicKey } from "@devbox/machine/signed.ts";
import { SPOKE_UNIT } from "@devbox/machine/unit-names.ts";
import { unitFilePath } from "@devbox/machine/unit-scope.ts";
import { Effect, FileSystem, Option, Schema } from "effect";
import { Command, Flag } from "effect/cli";

import { hubJoinFile, tradedFile } from "./dial.ts";
import { anyRunning, runsDir } from "./runs.ts";

/**
 * The hub a machine stops answering: the key it signed with, and the address it reports to when the
 * machine reaches that hub over a socket with a join token.
 */
export interface Leaving {
  readonly key: string;
  readonly hubUrl: Option.Option<string>;
}

/** The value `up[i]` gives `flag`, as `--flag=value` or `--flag value`, with the words it takes. */
export const flagValue = (up: readonly string[], flag: string, i: number) => {
  const arg = up[i] ?? "";

  if (arg.startsWith(`${flag}=`)) {
    return { value: arg.slice(flag.length + 1), words: 1 };
  }

  return arg === flag ? { value: up[i + 1] ?? "", words: 2 } : undefined;
};

const originOf = (url: string) =>
  URL.canParse(url) ? new URL(url).origin : url;

/** Whether two hub URLs name the same origin, however each writes it. */
export const sameOrigin = (a: string, b: string) => originOf(a) === originOf(b);

/**
 * The recorded flags of `devbox up` without that hub: its `--trust`, and its `--hub-url` when the
 * machine reports there. `--spoke` goes too once no hub is left to answer, so the next `devbox up`
 * removes the spoke. The same flags give the same answer, so leaving twice changes nothing more.
 */
export const withoutHub = (up: readonly string[], leaving: Leaving) => {
  const kept: string[] = [];

  const wordsOfHub = (i: number) => {
    const trust = flagValue(up, "--trust", i);

    if (trust?.value === leaving.key) {
      return trust.words;
    }

    const hubUrl = flagValue(up, "--hub-url", i);

    return hubUrl !== undefined &&
      Option.exists(leaving.hubUrl, (url) => sameOrigin(hubUrl.value, url))
      ? hubUrl.words
      : 0;
  };

  for (let i = 0; i < up.length;) {
    const words = wordsOfHub(i);

    if (words === 0) {
      kept.push(up[i] ?? "");
    }

    i += Math.max(words, 1);
  }

  const answers = kept.some(
    (_, i) =>
      flagValue(kept, "--trust", i) !== undefined ||
      flagValue(kept, "--hub-url", i) !== undefined
  );

  return answers ? kept : kept.filter((arg) => arg !== "--spoke");
};

const SCOPES = ["user", "system"] as const;

const inSpokeUnit = (home: string, keys: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { etc } = yield* Host;

    const units = yield* Effect.forEach(SCOPES, (scope) =>
      fs
        .readFileString(unitFilePath(scope, SPOKE_UNIT, { etc, home }))
        .pipe(Effect.orElseSucceed(() => ""))
    );

    return keys.filter((key) =>
      units.some((text) => text.includes(`--trust=${key}`))
    );
  });

/**
 * The keys of `trust` a spoke that starts here takes requests from. It leaves out one its unit
 * names and the flags `devbox up` recorded do not: a hub the machine left, whose `devbox up` has
 * yet to write the unit again, or failed to.
 */
export const stillTrusted = (home: string, trust: readonly string[]) =>
  Effect.gen(function* () {
    const setUp = yield* lastSetUp(home);

    if (Option.isNone(setUp)) {
      return trust;
    }

    const { up } = setUp.value;
    const named = yield* inSpokeUnit(home, trust);

    return trust.filter(
      (key) =>
        !named.includes(key) ||
        up.some((_, i) => flagValue(up, "--trust", i)?.value === key)
    );
  });

/**
 * Forgets that hub here: its flags in what `devbox up` recorded, then the join token when the
 * machine reports to it, since recorded flags that name a hub need its token. The flags to run
 * `devbox up` with now, or none when nothing changed and no spoke unit names the hub's key either.
 */
export const forgetHub = (
  home: string,
  up: readonly string[],
  leaving: Leaving
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const next = withoutHub(up, leaving);
    const changed = next.length !== up.length;

    if (changed) {
      yield* recordUp(home, next);
    }

    if (Option.isSome(leaving.hubUrl)) {
      yield* fs.remove(hubJoinFile(home), { force: true });
      yield* fs.remove(tradedFile(hubJoinFile(home)), { force: true });
    }

    return changed || (yield* inSpokeUnit(home, [leaving.key])).length > 0
      ? Option.some<readonly string[]>(next)
      : Option.none();
  });

export class LeaveFailed extends Schema.TaggedError<LeaveFailed>()(
  "LeaveFailed",
  {
    message: Schema.String,
    hint: Schema.optional(Schema.String),
  }
) {}

/** What a machine runs to leave a hub that cannot reach it to ask. */
export const leave = Command.make(
  "leave",
  {
    trust: Flag.String("trust").pipe(
      Flag.withDescription(
        "the hub key to stop trusting, as `devbox hub key` prints it"
      ),
      Flag.withSchema(PublicKey)
    ),
    hubUrl: hubUrlFlag(
      "the hub this machine reports to over a socket, whose join token goes too"
    ),
  },
  ({ trust, hubUrl }) =>
    Effect.gen(function* () {
      const host = yield* Host;
      const out = yield* Output;
      const { home } = yield* Locations;
      const setUp = yield* lastSetUp(home);

      if (Option.isNone(setUp)) {
        return yield* new LeaveFailed({
          message: "devbox up has not recorded how it set this machine up",
          hint: "run `devbox up` with this machine's flags, leaving out the hub's --trust and --hub-url",
        });
      }

      if (yield* anyRunning(runsDir(setUp.value.data))) {
        return yield* new LeaveFailed({
          message: "a run a hub asked for is still going here",
          hint: "run this again when it ends",
        });
      }

      const forgot = yield* forgetHub(home, setUp.value.up, {
        key: trust,
        hubUrl,
      }).pipe(
        Effect.mapError(
          () =>
            new LeaveFailed({
              message: "cannot change what devbox up recorded",
            })
        )
      );

      if (Option.isNone(forgot)) {
        yield* out.log("leave: this machine already does not trust that hub");

        return;
      }

      const up = yield* host.run([...host.self, "up", ...forgot.value], {
        inherit: true,
      });

      if (up.code !== 0) {
        return yield* new LeaveFailed({
          message: `devbox up ended with status ${up.code}`,
        });
      }
    })
).pipe(
  Command.withDescription(
    "Stop trusting a hub: forget its key and join token, and run `devbox up` again without them, which removes the spoke once no hub is left"
  )
);

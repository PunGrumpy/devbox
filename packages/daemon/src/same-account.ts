import { createHash } from "node:crypto";

import type { AccountDriver } from "@devbox/machine/accounts.ts";
import { fingerprint, moment } from "@devbox/machine/signed.ts";
import type { Account } from "@devbox/machine/vitals.ts";
import { Effect, Option, Semaphore } from "effect";

import type { AccountPlace, T3Reader } from "./t3-reader.ts";

/** How long an answer to who is signed in to an account holds. */
export const WHO_HOLDS_MS = 60 * 60_000;

const LOOKS_AT_ONCE = 2;

const TAG_CHARS = 8;

/**
 * The tag that says which account `who` of `driver` is, for the hub whose key is `key` and no other.
 * `who` holds an email and an organisation's id. The id is what keeps a tag from telling whose it
 * is: without it, whoever has the hub's key could try emails until one gives the tag.
 */
export const sameTag = (key: string, driver: AccountDriver, who: string) =>
  createHash("sha256")
    .update(JSON.stringify([key, driver, who]))
    .digest("hex")
    .slice(0, TAG_CHARS);

/** Whether devbox can tell which login `place` holds: not where T3 Code's settings name no folder it reads. */
export const isKnownPlace = ({ dir, home }: AccountPlace) =>
  home !== "own" || dir !== null;

interface Known {
  readonly at: number;
  readonly who: string | null;
}

const slotOf = ({ dir, id }: AccountPlace) => JSON.stringify([id, dir]);

/**
 * Tags the accounts a `T3Reader` finds, by who their agents say is signed in. `whoAt` asks an agent,
 * and gives none where it did not answer and null where it did not say enough for a tag. It is asked
 * in the background, after a sign-in and once an hour, so an account has no tag until its agent
 * answered. What it said stays in this process and is never written down.
 *
 * `tagged` is a reader with those tags for the hub whose key `hubKey` gives when it is read, and
 * `learn` takes what a sign-in has just found out.
 */
export const tagsHere = (
  whoAt: (place: AccountPlace) => Effect.Effect<Option.Option<string | null>>
) =>
  Effect.gen(function* () {
    const scope = yield* Effect.scope;
    const asking = yield* Semaphore.make(1);
    const known = new Map<string, Known>();

    const learn = (place: AccountPlace, who: string | null) =>
      Effect.map(moment, ({ steady }) => {
        known.set(slotOf(place), { who, at: steady });
      });

    const ask = (place: AccountPlace) =>
      Effect.gen(function* () {
        const before = known.get(slotOf(place));
        const said = yield* whoAt(place);

        if (known.get(slotOf(place)) === before) {
          yield* learn(
            place,
            Option.getOrElse(said, () => before?.who ?? null)
          );
        }
      });

    const askDue = (places: readonly AccountPlace[]) =>
      Effect.gen(function* () {
        const { steady } = yield* moment;

        const due = places.filter((place) => {
          const at = known.get(slotOf(place))?.at;

          return at === undefined || steady - at >= WHO_HOLDS_MS;
        });

        yield* Effect.forEach(due, ask, {
          concurrency: LOOKS_AT_ONCE,
          discard: true,
        });
      }).pipe(asking.withPermitsIfAvailable(1));

    const tagsOf = (
      key: string,
      accounts: readonly Account[],
      places: readonly AccountPlace[]
    ) =>
      Effect.gen(function* () {
        const signedIn = new Set(
          accounts.flatMap((each) => (each.signedIn === true ? [each.id] : []))
        );

        const told = places.filter(
          (place) => place.driver === "claudeAgent" && isKnownPlace(place)
        );

        for (const place of told.filter(({ id }) => !signedIn.has(id))) {
          known.delete(slotOf(place));
        }

        const here = told.filter(({ id }) => signedIn.has(id));
        yield* Effect.forkIn(askDue(here), scope);

        return new Map(
          here.flatMap((place) => {
            const who = known.get(slotOf(place))?.who ?? null;

            return who === null
              ? []
              : [[place.id, sameTag(key, place.driver, who)] as const];
          })
        );
      });

    const tagged = (reader: T3Reader, hubKey: () => string | undefined) =>
      ({
        ...reader,
        accounts: (baseDir) =>
          Effect.gen(function* () {
            const found = yield* reader.accounts(baseDir);
            const key = hubKey();

            if (key === undefined || Option.isNone(found)) {
              return found;
            }

            const { on } = found.value;
            const tags = yield* tagsOf(key, on, yield* reader.places(baseDir));

            if (tags.size === 0) {
              return found;
            }

            return Option.some({
              ...found.value,
              sameFor: fingerprint(key),
              on: on.map((account) => {
                const same = tags.get(account.id);

                return same === undefined ? account : { ...account, same };
              }),
            });
          }),
      }) satisfies T3Reader;

    return { learn, tagged };
  });

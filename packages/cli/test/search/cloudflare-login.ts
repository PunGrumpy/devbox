import { Clock, Effect, Layer, Option, Semaphore } from "effect";

import {
  bearerOf,
  forgetCloudflare,
  loadCloudflare,
  saveCloudflare,
} from "../../src/hub/cloudflare-auth.ts";
import type { CloudflareAccount } from "../../src/hub/cloudflare-auth.ts";
import { OAuthFailed } from "../../src/hub/cloudflare-oauth.ts";
import type { Answer, PostForm } from "../../src/hub/cloudflare-oauth.ts";
import { HubStore, HubStoreFailed } from "../../src/hub/store.ts";
import type { HubDocument } from "../../src/hub/store.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const HOUR_MS = 3_600_000;
const START_MS = Date.parse("2026-11-30T12:00:30.000Z");
const SECRET = "made-up-secret";
const ANSWERS = ["renewed", "renewed", "renewed", "lost", "busy"] as const;

type Step =
  | { readonly do: "sign in"; readonly kind: "oauth" | "token" }
  | { readonly do: "sign out" }
  | { readonly do: "ask Cloudflare" }
  | {
      readonly do: "Cloudflare answers";
      readonly how: (typeof ANSWERS)[number];
    }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "disk"; readonly full: boolean };

const KINDS = [
  "sign in",
  "sign out",
  "ask Cloudflare",
  "ask Cloudflare",
  "ask Cloudflare",
  "Cloudflare answers",
  "Cloudflare answers",
  "Cloudflare answers",
  "wait",
  "wait",
  "disk",
] as const satisfies readonly Step["do"][];

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  "sign in": (random) => ({
    do: "sign in",
    kind: random.chance(0.7) ? "oauth" : "token",
  }),
  "sign out": () => ({ do: "sign out" }),
  "ask Cloudflare": () => ({ do: "ask Cloudflare" }),
  "Cloudflare answers": (random) => ({
    do: "Cloudflare answers",
    how: random.pick(ANSWERS),
  }),
  wait: (random) => ({
    do: "wait",
    ms: random.pick([1000, HOUR_MS - 60_000, HOUR_MS, 5 * HOUR_MS]),
  }),
  disk: (random) => ({ do: "disk", full: random.chance(0.5) }),
};

const world = () => {
  const documents = new Map<HubDocument, string>();
  const spent = new Set<string>();
  const ends = new Map<string, number>();
  const waiting: ((how: (typeof ANSWERS)[number]) => void)[] = [];
  let now = START_MS;
  let made = 0;
  let isFull = false;
  let isDead = false;
  let owns: string | null = null;
  let broken: string | null = null;

  let done = 0;

  const settled: (quietFor?: number) => Promise<void> = async (
    quietFor = 0
  ) => {
    const before = done;
    await Bun.sleep(0);

    if (quietFor < 4) {
      await settled(done === before ? quietFor + 1 : 0);
    }
  };

  const reaches = Effect.andThen(
    Effect.yieldNow,
    Effect.sync(() => {
      done += 1;
    })
  );

  const fail = (why: string) => {
    broken ??= why;
  };

  const mint = (what: string) => {
    made += 1;

    return `${SECRET}-${what}-${made}`;
  };

  const store = Layer.succeed(HubStore, {
    get: (key) =>
      Effect.map(reaches, () => Option.fromUndefinedOr(documents.get(key))),
    put: (key, text) =>
      Effect.andThen(
        reaches,
        Effect.suspend(() => {
          if (isFull) {
            return Effect.fail(new HubStoreFailed({ message: "cannot write" }));
          }

          documents.set(key, text);

          return Effect.void;
        })
      ),
    remove: (key) =>
      Effect.andThen(
        reaches,
        Effect.sync(() => documents.delete(key))
      ),
  });

  const clock: Clock.Clock = {
    currentTimeMillisUnsafe: () => now,
    currentTimeMillis: Effect.sync(() => now),
    currentTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    currentTimeNanos: Effect.sync(() => BigInt(now) * 1_000_000n),
    monotonicTimeNanosUnsafe: () => BigInt(now) * 1_000_000n,
    monotonicTimeNanos: Effect.sync(() => BigInt(now) * 1_000_000n),
    sleep: () => Effect.yieldNow,
  };

  const run = async <A>(effect: Effect.Effect<A, never, HubStore>) =>
    await Effect.runPromise(
      effect.pipe(
        Effect.provide(store),
        Effect.provideService(Clock.Clock, clock)
      )
    );

  const renewed = () => {
    const access = mint("access");
    ends.set(access, now + HOUR_MS);

    return {
      status: 200,
      body: JSON.stringify({
        access_token: access,
        token_type: "bearer",
        expires_in: HOUR_MS / 1000,
        refresh_token: mint("refresh"),
      }),
    } satisfies Answer;
  };

  const post: PostForm = (_, form) =>
    Effect.callback((resume) => {
      const token = form.refresh_token ?? "";
      done += 1;

      waiting.push((how) => {
        if (how === "busy") {
          resume(Effect.succeed({ status: 503, body: token }));

          return;
        }

        if (spent.has(token)) {
          resume(Effect.succeed({ status: 400, body: token }));

          if (form.client_id === owns) {
            fail("the hub renews a login it already renewed, and loses it");
          }

          return;
        }

        if (how === "lost") {
          isDead = true;
          resume(Effect.fail(new OAuthFailed({ message: "no answer" })));
        } else {
          spent.add(token);
          resume(Effect.succeed(renewed()));
        }
      });
    });

  const ask = Effect.gen(function* () {
    const saved = yield* loadCloudflare;

    if (Option.isNone(saved)) {
      return "";
    }

    return yield* bearerOf(saved.value, post);
  }).pipe(
    Effect.catch((error) => {
      if (error.message.includes(SECRET)) {
        fail("an error holds a secret");
      }

      return Effect.succeed("");
    })
  );

  const asking = async () => {
    const bearer = await run(ask);

    if (bearer !== "" && (ends.get(bearer) ?? 0) <= now) {
      fail("the hub calls Cloudflare with a login that ended");
    }

    return bearer !== "";
  };

  const signIn = async (kind: "oauth" | "token") => {
    const clientId = `client-${made}`;
    const token = mint("access");
    ends.set(token, kind === "token" ? Infinity : now + HOUR_MS);

    const account: CloudflareAccount = {
      accountId: clientId,
      zoneId: "zone",
      zone: "example.com",
      login:
        kind === "token"
          ? { kind, token }
          : {
              kind,
              clientId,
              accessToken: token,
              refreshToken: mint("refresh"),
              expiresAt: new Date(now + HOUR_MS).toISOString(),
            },
    };

    const isSaved = await run(
      saveCloudflare(account).pipe(
        Effect.as(true),
        Effect.catch(() => Effect.succeed(false))
      )
    );

    if (isSaved) {
      owns = clientId;
      isDead = false;
    }
  };

  const check = async () => {
    const saved = await run(loadCloudflare);
    const account = Option.getOrNull(Option.map(saved, (a) => a.accountId));

    if (account !== owns) {
      fail(
        owns === null
          ? "a login that was forgotten came back"
          : "the login saved last is not the one the hub keeps"
      );
    }

    return broken;
  };

  const play = async (step: Step) => {
    switch (step.do) {
      case "sign in": {
        await signIn(step.kind);
        break;
      }

      case "sign out": {
        await run(Effect.orDie(forgetCloudflare));
        owns = null;
        break;
      }

      case "ask Cloudflare": {
        void asking();
        break;
      }

      case "Cloudflare answers": {
        waiting.shift()?.(step.how);
        break;
      }

      case "wait": {
        now += step.ms;
        break;
      }

      case "disk": {
        isFull = waiting.length === 0 && step.full;
        break;
      }

      default: {
        return step satisfies never;
      }
    }

    await settled();

    return await check();
  };

  const answerAll: () => Promise<void> = async () => {
    await settled();
    const answer = waiting.shift();

    if (answer !== undefined) {
      answer("renewed");
      await answerAll();
    }
  };

  const end = async () => {
    isFull = false;
    await answerAll();

    const last = asking();
    await answerAll();
    const isUsable = await last;

    if (owns !== null && !isDead && !isUsable) {
      fail("a login that Cloudflare never refused does not work");
    }

    return await check();
  };

  return { play, end };
};

const worlds = Semaphore.makeUnsafe(1);

/**
 * Whatever is asked at once, and whenever Cloudflare answers, the hub keeps the login its owner saved
 * last or none, renews it once, calls Cloudflare with one that works, and says no secret.
 */
export const cloudflareLogin: Search<Step> = {
  steps: (random) => [
    { do: "sign in", kind: "oauth" },
    ...Array.from({ length: 2 + random.int(20) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),
  ],
  broken: async (steps) =>
    await Effect.runPromise(
      worlds.withPermits(1)(
        Effect.promise(async () => {
          const { end, play } = world();
          const why = await firstBroken(steps, play);

          const whyAtTheEnd = await end();

          return why ?? whyAtTheEnd;
        })
      )
    ),
};

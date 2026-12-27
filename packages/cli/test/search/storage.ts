import { isDeepStrictEqual } from "node:util";

import { Schema } from "effect";

import { CODE_MS } from "../../src/hub/enroll.ts";
import {
  durableObject,
  ORIGIN,
  pageCookie,
} from "../support/durable-object.ts";
import type { MachineEnd } from "../support/durable-object.ts";
import { readJson } from "../support/json.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const START = Date.parse("2026-12-02T10:00:30.000Z");
const MINUTE_MS = 60_000;
const NAMES = ["edge-7", "EDGE-7", "edge-8"] as const;

type Name = (typeof NAMES)[number];

type Act =
  | { readonly do: "code"; readonly name: Name }
  | {
      readonly do: "take";
      readonly back: number;
      readonly replaces: number | null;
    }
  | { readonly do: "dial"; readonly back: number }
  | { readonly do: "forget"; readonly name: Name }
  | { readonly do: "check" }
  | { readonly do: "wait"; readonly ms: number };

type Step = Act & { readonly fails: number | null };

const hasFailed = async (acting: Promise<unknown>) => {
  try {
    await acting;

    return false;
  } catch {
    return true;
  }
};

const DOES = [
  "code",
  "code",
  "take",
  "take",
  "take",
  "dial",
  "dial",
  "forget",
  "forget",
  "check",
  "check",
  "wait",
] as const satisfies readonly Step["do"][];

const STEPS: Readonly<
  Record<Step["do"], (random: Random, fails: number | null) => Step>
> = {
  code: (random, fails) => ({ fails, do: "code", name: random.pick(NAMES) }),
  take: (random, fails) => ({
    fails,
    do: "take",
    back: random.int(2),
    replaces: random.chance(0.5) ? random.int(3) : null,
  }),
  dial: (random, fails) => ({ fails, do: "dial", back: random.int(3) }),
  forget: (random, fails) => ({
    fails,
    do: "forget",
    name: random.pick(NAMES),
  }),
  check: () => ({ fails: null, do: "check" }),
  wait: (random, fails) => ({
    fails,
    do: "wait",
    ms: random.pick([MINUTE_MS, CODE_MS]),
  }),
};

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const REPORT = JSON.stringify({
  name: "edge-7",
  kind: "computer",
  trusts: [],
  vitals: null,
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
});

const HOST = JSON.stringify({
  kind: "host",
  host: {
    root: true,
    disks: [],
    swap: null,
    processes: [],
    services: [],
    ports: [],
    updates: null,
  },
});

let signedIn: Promise<string> | undefined;

const cookieOf = async () => {
  signedIn ??= pageCookie(durableObject().send);

  return await signedIn;
};

/**
 * What the hub on Cloudflare could not write whole it did not write at all. A request that ends
 * with an error, because its storage took none of its writes or only the first few, leaves the
 * storage as it was, so a code can be taken again, a machine keeps its token and its history, and
 * the next ask does all of it.
 */
export const storage: Search<Step> = {
  steps: (random) => [
    STEPS.code(random, null),
    { fails: null, do: "take", back: 0, replaces: null },
    { fails: null, do: "dial", back: 0 },
    STEPS.check(random, null),
    ...Array.from({ length: 3 + random.int(14) }, () =>
      STEPS[random.pick(DOES)](
        random,
        random.chance(0.4) ? random.int(6) : null
      )
    ),
  ],

  broken: async (steps) => {
    const cookie = await cookieOf();
    let now = START;
    const hub = durableObject({}, () => now);
    const codes: string[] = [];
    const tokens: string[] = [];
    const ends: MachineEnd[] = [];

    const kept = () =>
      Object.fromEntries(hub.keys().map((key) => [key, hub.value(key)]));

    const page = async (method: string, pathname: string, body = "") =>
      await hub.send(method, pathname, { cookie, origin: ORIGIN }, body);

    const takes = async (step: Extract<Step, { readonly do: "take" }>) => {
      const code = codes.at(-1 - step.back) ?? "made-up";

      const replaces =
        step.replaces === null ? undefined : tokens.at(-1 - step.replaces);

      return await hub.send(
        "POST",
        "/api/enroll/take",
        {},
        JSON.stringify({ code, replaces })
      );
    };

    const act = async (step: Step) => {
      switch (step.do) {
        case "code": {
          const answered = await page(
            "POST",
            "/api/enroll",
            JSON.stringify({ name: step.name })
          );

          codes.push(readJson(Code, await answered.text()).code);
          break;
        }

        case "take": {
          const answered = await takes(step);

          if (answered.status === 200) {
            tokens.push(readJson(Token, await answered.text()).token);
          }

          break;
        }

        case "dial": {
          const { end } = await hub.dial(tokens.at(-1 - step.back) ?? "");

          if (end !== null) {
            ends.push(end);
          }

          break;
        }

        case "forget": {
          await page("DELETE", `/api/machines/${step.name}`);
          break;
        }

        case "check": {
          for (const end of ends) {
            end.say(REPORT);
            end.say(HOST);
          }

          now += MINUTE_MS;
          await hub.ring();
          break;
        }

        case "wait": {
          now += step.ms;
          break;
        }

        default: {
          step satisfies never;
        }
      }
    };

    const play = async (step: Step) => {
      const before = kept();
      hub.breaking.puts(step.fails === null ? 0 : 1, step.fails ?? 0);

      const failed = await hasFailed(act(step));

      hub.breaking.puts(0);

      if (failed && step.fails === null) {
        return `failed a ${step.do} that nothing kept it from`;
      }

      return failed && !isDeepStrictEqual(kept(), before)
        ? `left half of a ${step.do} it could not write`
        : null;
    };

    return await firstBroken(steps, play);
  },
};

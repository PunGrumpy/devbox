import {
  handOut,
  KEY_HEADER,
  newChallenges,
  publicKeyOf,
  SIGNATURE_HEADER,
  signRequest,
  verifyRequest,
  WINDOW_MS,
} from "@devbox/machine/signed.ts";
import type { Challenges, Signed } from "@devbox/machine/signed.ts";

import { keyFrom } from "./keys.ts";
import { firstBroken } from "./search.ts";
import type { Random, Search } from "./search.ts";

const TRUSTED_BY_BOTH = [keyFrom(1), keyFrom(2)] as const;
const TRUSTED_BY_FIRST = keyFrom(3);
const TRUSTED_BY_NONE = keyFrom(4);

const HUBS = [...TRUSTED_BY_BOTH, TRUSTED_BY_FIRST, TRUSTED_BY_NONE] as const;

const TRUSTED = [
  [...TRUSTED_BY_BOTH, TRUSTED_BY_FIRST].map(publicKeyOf),
  TRUSTED_BY_BOTH.map(publicKeyOf),
] as const;

const TAMPERED = ["no", "body", "signature", "key"] as const;

const WAITS = [1, 1000, WINDOW_MS - 1, WINDOW_MS, WINDOW_MS + 1] as const;

type Step =
  | { readonly do: "challenge"; readonly spoke: number }
  | { readonly do: "flood"; readonly spoke: number; readonly times: number }
  | {
      readonly do: "sign";
      readonly hub: number;
      readonly back: number;
      readonly aheadMs: number;
    }
  | {
      readonly do: "send";
      readonly spoke: number;
      readonly back: number;
      readonly tampered: (typeof TAMPERED)[number];
    }
  | { readonly do: "wait"; readonly ms: number }
  | { readonly do: "clock"; readonly spoke: number; readonly aheadMs: number }
  | { readonly do: "restart"; readonly spoke: number };

const skew = (random: Random) =>
  random.chance(0.6) ? 0 : random.pick(WAITS) * random.pick([1, -1]);

const KINDS = [
  "challenge",
  "challenge",
  "sign",
  "sign",
  "sign",
  "send",
  "send",
  "send",
  "send",
  "wait",
  "clock",
  "flood",
  "restart",
] as const satisfies readonly Step["do"][];

const spokeOf = (random: Random) => random.int(2);

const STEPS: Readonly<Record<Step["do"], (random: Random) => Step>> = {
  challenge: (random) => ({ do: "challenge", spoke: spokeOf(random) }),
  sign: (random) => ({
    do: "sign",
    hub: random.int(HUBS.length),
    back: random.int(3),
    aheadMs: skew(random),
  }),
  send: (random) => ({
    do: "send",
    spoke: spokeOf(random),
    back: random.int(3),
    tampered: random.chance(0.8) ? "no" : random.pick(TAMPERED),
  }),
  wait: (random) => ({ do: "wait", ms: random.pick(WAITS) }),
  clock: (random) => ({
    do: "clock",
    spoke: spokeOf(random),
    aheadMs: skew(random),
  }),
  flood: (random) => ({
    do: "flood",
    spoke: spokeOf(random),
    times: random.pick([1, 63, 64]),
  }),
  restart: (random) => ({ do: "restart", spoke: spokeOf(random) }),
};

interface Nonce {
  readonly text: string;
  readonly spoke: number;
  readonly steadyAt: number;
  open: boolean;
}

interface Request extends Signed {
  readonly hub: number;
  readonly nonce: Nonce;
  readonly at: number;
}

const otherFirst = (text: string) =>
  text.replace(/^./u, (first) => (first === "A" ? "B" : "A"));

const tamper = (
  { body, headers }: Signed,
  tampered: (typeof TAMPERED)[number]
) => {
  const sent = {
    body,
    key: headers[KEY_HEADER],
    signature: headers[SIGNATURE_HEADER],
  };

  return {
    no: sent,
    body: { ...sent, body: body.replace('"update"', '"leave"') },
    key: { ...sent, key: otherFirst(sent.key) },
    signature: { ...sent, signature: otherFirst(sent.signature) },
  }[tampered];
};

const START = Date.parse("2026-12-02T10:00:00.000Z");

/**
 * A machine takes a request once, only when it handed out its nonce, within a minute, from a key it
 * trusts and with the body that was signed. It takes every such request, however many nonces it
 * handed out since and whatever its clock was set to in between.
 */
export const signed: Search<Step> = {
  steps: (random) =>
    Array.from({ length: 4 + random.int(36) }, () =>
      STEPS[random.pick(KINDS)](random)
    ),

  broken: async (steps) => {
    let now = START;
    const ahead = [0, 0];
    const open: Challenges[] = [newChallenges(), newChallenges()];
    const nonces: Nonce[] = [];
    const requests: Request[] = [];

    const challenge = (spoke: number) => {
      const text = handOut(open[spoke] ?? newChallenges(), now);
      nonces.push({ text, spoke, steadyAt: now, open: true });
    };

    const send = ({
      spoke,
      back,
      tampered,
    }: Extract<Step, { readonly do: "send" }>) => {
      const request = requests.at(-1 - back);

      if (request === undefined) {
        return null;
      }

      const { hub, nonce } = request;
      const clock = now + (ahead[spoke] ?? 0);
      const trusted = TRUSTED[spoke] ?? [];

      const verdict = verifyRequest(
        tamper(request, tampered),
        trusted,
        { wall: clock, steady: now },
        open[spoke] ?? newChallenges()
      );

      const may = [
        tampered === "no",
        nonce.spoke === spoke,
        nonce.open,
        trusted.includes(publicKeyOf(HUBS[hub] ?? TRUSTED_BY_NONE)),
        Math.abs(clock - request.at) <= WINDOW_MS,
        now - nonce.steadyAt <= WINDOW_MS,
      ].every(Boolean);

      if (!verdict.ok) {
        return may ? `refused a request it should take: ${verdict.why}` : null;
      }

      ({ challenges: open[spoke] } = verdict);

      if (!may) {
        return "took a request it should refuse";
      }

      nonce.open = false;

      return null;
    };

    const play = (step: Step) => {
      switch (step.do) {
        case "challenge": {
          challenge(step.spoke);

          return null;
        }

        case "flood": {
          for (let i = 0; i < step.times; i += 1) {
            challenge(step.spoke);
          }

          return null;
        }

        case "sign": {
          const nonce = nonces.at(-1 - step.back);
          const at = now + step.aheadMs;

          if (nonce !== undefined) {
            requests.push({
              ...signRequest(
                HUBS[step.hub] ?? TRUSTED_BY_NONE,
                new Date(at),
                nonce.text,
                "update"
              ),
              hub: step.hub,
              at,
              nonce,
            });
          }

          return null;
        }

        case "send": {
          return send(step);
        }

        case "wait": {
          now += step.ms;

          return null;
        }

        case "clock": {
          ahead[step.spoke] = step.aheadMs;

          return null;
        }

        case "restart": {
          open[step.spoke] = newChallenges();

          for (const nonce of nonces) {
            nonce.open &&= nonce.spoke !== step.spoke;
          }

          return null;
        }

        default: {
          return step satisfies never;
        }
      }
    };

    return await firstBroken(
      steps,
      async (step) => await Promise.resolve(play(step))
    );
  },
};

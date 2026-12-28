import { z } from "zod";

import type { Answered, Requested } from "./browser";
import { HTTP_UNREADABLE } from "./model-hub";
import type { Asked, ModelHub, Reply } from "./model-hub";

const SECOND = 1000;
const READ_MS = 10 * SECOND;
const CHANGE_MS = 25 * SECOND;
const HTTP_OK = 200;
const HTTP_REFUSED = 300;

const BUSY: Reply = { body: '{"error":"The hub restarts."}', status: 503 };

export type LineState = "down" | "quick" | "slow";

/** A change the hub refused, by how many were sent before it. */
export interface Refused {
  readonly before: number;
  readonly why: string;
}

interface Waiting {
  readonly asked: Asked;
  readonly before: number;
  readonly fail: (cause: Error) => void;
  readonly give: (reply: Reply) => void;
  readonly order: number;
  readonly reply: Reply;
  readonly until: number;
}

const isChange = ({ method }: Asked) => method !== "GET";

const POLLED: ReadonlySet<string> = new Set([
  "/api/login",
  "/api/machines",
  "/api/projects",
  "/api/record",
]);

const wordsOf = ({ body, method, path, query }: Asked) =>
  JSON.stringify([method, path, query.toString(), body]);

const askedFor = ({ body, method, url }: Requested) => {
  const { pathname, searchParams } = new URL(url);

  return {
    body: body === "" ? null : z.json().parse(JSON.parse(body)),
    path: pathname,
    query: searchParams,
    method,
  } satisfies Asked;
};

const errorIn = ({ body }: Reply) =>
  z.object({ error: z.string() }).parse(JSON.parse(body)).error;

const gaveUp = () =>
  Object.assign(new Error("It took too long."), { name: "TimeoutError" });

/**
 * The way to the model hub. It can be slow, lose an answer after the hub acted on what was asked,
 * or be down. The page gives up on what nobody answers, as its own waits have it do. A person who
 * leaves a page and asks for the same again on another visit means to, so `twice` tells of one visit.
 */
export const createLine = (hub: ModelHub, onTaken: (asked: Asked) => void) => {
  let asks = 0;
  let now: LineState = "quick";
  let waiting: readonly Waiting[] = [];
  let sent: readonly Asked[] = [];
  let taken = 0;
  let twice = false;
  let unreadable = false;
  let visitFrom = 0;
  let refused: readonly Refused[] = [];
  const heard = new Map<string, number>();
  let told: ReadonlyMap<string, string> = new Map();

  const settle = (one: Waiting) => {
    waiting = waiting.filter((each) => each !== one);
  };

  const answer = (one: Waiting) => {
    const { asked, before, reply } = one;

    settle(one);

    if (isChange(asked) && reply.status < HTTP_REFUSED) {
      taken += 1;
      onTaken(asked);
    } else if (isChange(asked)) {
      refused = [...refused, { before, why: errorIn(reply) }];
    } else if (
      reply.status === HTTP_OK &&
      one.order > (heard.get(asked.path) ?? 0)
    ) {
      heard.set(asked.path, one.order);
      told = new Map([...told, [asked.path, reply.body]]);
    }

    one.give(reply);
  };

  return {
    answer: (at: number, lost: boolean) => {
      const one = waiting[at];

      if (one !== undefined && lost) {
        settle(one);
        one.fail(new TypeError("fetch failed"));
      } else if (one !== undefined) {
        answer(one);
      }
    },
    answerAll: () => {
      for (const one of waiting) {
        answer(one);
      }
    },
    at: () => ({
      refused: refused.length,
      sent: sent.length,
      waiting: waiting.length,
      asks,
      taken,
      told,
      twice,
      unreadable,
    }),
    giveUp: () => {
      for (const one of waiting.filter(({ until }) => until <= Date.now())) {
        settle(one);
        one.fail(gaveUp());
      }
    },
    request: async (requested: Requested) => {
      const asked = askedFor(requested);
      const before = sent.length;

      asks += 1;

      if (isChange(asked)) {
        twice ||= waiting.some(
          (each) =>
            each.before >= visitFrom && wordsOf(each.asked) === wordsOf(asked)
        );
        sent = [...sent, asked];
      }

      const reply = now === "down" ? BUSY : hub.answer(asked);

      unreadable ||= reply.status === HTTP_UNREADABLE;

      const { promise, reject, resolve } =
        Promise.withResolvers<Awaited<Answered>>();

      const one = {
        asked,
        before,
        reply,
        fail: reject,
        give: resolve,
        order: asks,
        until: Date.now() + (POLLED.has(asked.path) ? READ_MS : CHANGE_MS),
      } satisfies Waiting;

      waiting = [...waiting, one];

      if (now !== "slow") {
        answer(one);
      }

      return await promise;
    },
    leave: () => {
      visitFrom = sent.length;
    },
    refusedSince: (before: number) => refused.slice(before),
    sentSince: (before: number) => sent.slice(before),
    set: (next: LineState) => {
      now = next;
    },
  };
};

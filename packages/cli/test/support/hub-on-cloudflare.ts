import { Http } from "@devbox/machine/http.ts";
import type { Request } from "@devbox/machine/http.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";

import { answerRequest } from "../../src/hub/api.ts";
import type { Edge } from "../../src/hub/api.ts";
import type { Caller } from "../../src/hub/login.ts";
import { Calls } from "../../src/hub/relay.ts";
import { SIGNED_IN, SIGNED_OUT } from "./callers.ts";
import { noDotfiles } from "./dotfiles-store.ts";
import { NO_GIVER } from "./giving.ts";
import { readJson } from "./json.ts";
import { memoryKv } from "./kv.ts";
import { nobody } from "./people.ts";
import { noNoticePlaces } from "./places.ts";
import { emptyRecord } from "./record.ts";
import { NOTHING_SET } from "./settings.ts";
import { NO_TOKENS } from "./tokens.ts";

/** Where the fake hub on Cloudflare answers. */
export const HUB = "https://hub.example.com";

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const noHttp = Layer.succeed(Http, {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("the hub on Cloudflare dials nothing"),
});

/**
 * The hub on Cloudflare as the Worker answers it, in memory: it makes and trades join codes, and
 * says which machine a join token is for.
 */
export const hubOnCloudflare = () => {
  const closed: string[] = [];

  const edge: Edge = {
    kv: memoryKv(),
    calls: new Calls(),
    signer: null,
    sealer: Option.none(),
    tokens: NO_TOKENS,
    settings: NOTHING_SET,
    attachments: () => [],
    listSkills: () => Effect.void,
    linesOf: () => [],
    close: (name) => {
      closed.push(name);
    },
    atomically: (write) => write(),
    give: NO_GIVER,
    tunnels: Semaphore.makeUnsafe(1),
    record: emptyRecord(),
    people: nobody(),
    github: Option.none(),
    noticePlaces: noNoticePlaces(),
    dotfiles: noDotfiles(),
    now: Date.now,
  };

  const ask = (
    method: string,
    url: string,
    body: string,
    headers: Readonly<Record<string, string>> = {},
    caller: Caller = SIGNED_OUT
  ) =>
    Effect.runSync(
      answerRequest({ method, url, body, caller, headers }, edge).pipe(
        Effect.provide(noHttp)
      )
    );

  const replied = (asked: ReturnType<typeof ask>) => {
    if ("accept" in asked) {
      throw new Error("a request that is no socket opened one");
    }

    return { status: asked.status, body: String(asked.body) };
  };

  const answer = (url: string, { method, body = "" }: Request) =>
    url.startsWith(HUB)
      ? replied(ask(method, url.slice(HUB.length), body))
      : undefined;

  const makeCode = (name: string) =>
    readJson(
      Code,
      replied(
        ask("POST", "/api/enroll", JSON.stringify({ name }), {}, SIGNED_IN)
      ).body
    ).code;

  const join = (name: string) =>
    readJson(
      Token,
      replied(
        ask(
          "POST",
          "/api/enroll/take",
          JSON.stringify({ code: makeCode(name) })
        )
      ).body
    ).token;

  const nameOf = (token: string) => {
    const dialed = ask("GET", "/api/spoke", "", {
      authorization: `Bearer ${token}`,
      upgrade: "websocket",
    });

    return "accept" in dialed ? dialed.accept : null;
  };

  return { answer, closed, join, makeCode, nameOf };
};

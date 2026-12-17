import { describe, expect, test } from "bun:test";

import { Http } from "@devbox/machine/http.ts";
import { handOut, verifyRequest } from "@devbox/machine/signed.ts";
import { Down } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";

import { answerRequest } from "../src/hub/api.ts";
import type { Edge } from "../src/hub/api.ts";
import type { Caller, Reply } from "../src/hub/login.ts";
import { Calls, signerOf } from "../src/hub/relay.ts";
import type { Line } from "../src/hub/relay.ts";
import { tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { memoryKv } from "./support/kv.ts";

const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const NONCE = "made-up-nonce-0123456789";
const RUN = "20261130T120030000Z-a1b2c3";

const SIGNER = Option.getOrThrow(
  signerOf(dashedHubKey().export({ format: "pem", type: "pkcs8" }))
);

const reporting = (name: string) =>
  ({
    name,
    latest: {
      report: {
        name,
        trusts: [SIGNER.fingerprint],
        kind: "computer" as const,
        vitals: {
          load: 0.12,
          memory: { used: 5_100_000_000, total: 16_000_000_000 },
          disk: { used: 61, total: 100 },
          cpu: null,
          network: null,
        },
        t3: null,
        platform: "linux",
        links: [],
        tailnet: null,
      },
      receivedAt: NOW,
    },
  }) satisfies Attachment;

const noHttp = Layer.succeed(Http, {
  request: () => Effect.succeed(Option.none()),
  fetchText: () => Effect.succeed(Option.none()),
  post: () => Effect.succeed(Option.none()),
  dial: () => Effect.die("the hub on Cloudflare dials nothing"),
});

const Shown = Schema.Struct({
  machines: Schema.Array(Schema.Struct({ name: Schema.String })),
  history: Schema.Struct({
    states: Schema.Record(Schema.String, Schema.String),
  }),
});

const Code = Schema.Struct({ code: Schema.String });
const Token = Schema.Struct({ token: Schema.String });

const bodyOf = (reply: Reply) => readJson(Schema.Unknown, String(reply.body));

const statusOf = async (replied: Promise<Reply>) => {
  const reply = await replied;

  return reply.status;
};

const PUBLISHED = JSON.stringify({
  "edge-7": {
    hostname: "t3-edge-7.example.com",
    accountId: "made-up-account",
    zoneId: "made-up-zone",
    published: true,
  },
});

const hubWithEdge7 = async () => {
  const kv = memoryKv();
  const calls = new Calls();
  let open: Attachment[] = [reporting("edge-7"), reporting("edge-8")];
  const closed: string[] = [];
  const spoke = { trusts: true, takes: true };

  const answer = (down: Down) => {
    if (down.ask === "challenge") {
      return { id: down.id, nonce: NONCE } satisfies Up;
    }

    const verdict = verifyRequest(
      down,
      spoke.trusts ? [SIGNER.key] : [],
      NOW,
      handOut(new Map(), NONCE, NOW)
    );

    if (!verdict.ok) {
      return {
        id: down.id,
        status: 403,
        body: JSON.stringify({ error: verdict.why }),
      } satisfies Up;
    }

    if (!spoke.takes) {
      return { id: down.id, status: 500, body: "{}" } satisfies Up;
    }

    spoke.trusts = false;

    return {
      id: down.id,
      status: 202,
      body: JSON.stringify({ asked: true, run: RUN }),
    } satisfies Up;
  };

  const line: Line = {
    send: (text) => {
      const up = answer(Schema.decodeUnknownSync(Down)(text));
      queueMicrotask(() => {
        calls.answer(line, up);
      });
    },
  };

  const edge: Edge = {
    kv,
    calls,
    signer: SIGNER,
    sealer: Option.none(),
    readToken: Option.none(),
    attachments: () => open,
    linesOf: (name) => (open.some((a) => a.name === name) ? [line] : []),
    close: (name) => {
      closed.push(name);
      open = open.filter((a) => a.name !== name);
    },
    tunnels: Semaphore.makeUnsafe(1),
    now: () => NOW,
  };

  const ask = async (
    method: string,
    url: string,
    body: string,
    authorization: string,
    caller: Caller = SIGNED_OUT
  ) =>
    await Effect.runPromise(
      answerRequest(
        {
          method,
          url,
          body,
          caller,
          headers: { authorization, upgrade: "websocket" },
        },
        edge
      ).pipe(Effect.provide(noHttp))
    );

  const reply = async (method: string, url: string, body = "") => {
    const answered = await ask(method, url, body, "", SIGNED_IN);

    if ("accept" in answered) {
      throw new Error("a page's request opened a socket");
    }

    return answered;
  };

  const dials = async (token: string) =>
    await ask("GET", "/api/spoke", "", `Bearer ${token}`);

  const makeCode = async (name: string) => {
    const made = await reply("POST", "/api/enroll", JSON.stringify({ name }));

    return readJson(Code, String(made.body)).code;
  };

  const joinAs = async (name: string) => {
    const code = await makeCode(name);

    const taken = await reply(
      "POST",
      "/api/enroll/take",
      JSON.stringify({ code })
    );

    return readJson(Token, String(taken.body)).token;
  };

  const shown = async () => {
    const machines = await reply("GET", "/api/machines");

    return readJson(Shown, String(machines.body));
  };

  const historyOf = async () => {
    const { history } = await shown();

    return Object.keys(history.states);
  };

  const token = await joinAs("edge-7");
  const other = await joinAs("edge-8");
  tick(kv, open, NOW);

  return {
    kv,
    spoke,
    closed,
    token,
    other,
    reply,
    dials,
    shown,
    historyOf,
    makeCode,
  };
};

describe("removing a machine from the hub on Cloudflare", () => {
  test("the machine leaves, its socket closes, its join token stops and its history goes", async () => {
    const hub = await hubWithEdge7();
    expect(await hub.historyOf()).toContain("edge-7");

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(200);
    expect(bodyOf(left)).toEqual({ left: true, run: RUN });
    expect(hub.closed).toEqual(["edge-7"]);
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });

    const { machines } = await hub.shown();
    expect(machines.map((m) => m.name)).toEqual(["edge-8"]);
    expect(await hub.historyOf()).toEqual(["edge-8"]);
    expect(await hub.dials(hub.other)).toEqual({ accept: "edge-8" });
  });

  test("a machine that already left answers the same", async () => {
    const hub = await hubWithEdge7();
    hub.spoke.trusts = false;

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(200);
    expect(bodyOf(left)).toEqual({ left: true, run: null });
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });
  });

  test("a spoke that does not take the leave keeps its place, and the page is told", async () => {
    const hub = await hubWithEdge7();
    hub.spoke.takes = false;

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(502);
    expect(hub.closed).toEqual([]);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });

  test("a machine that is public is not removed until it is unpublished", async () => {
    const hub = await hubWithEdge7();
    hub.kv.put("store:tunnels", PUBLISHED);

    const left = await hub.reply("POST", "/api/machines/edge-7/leave");

    expect(left.status).toBe(409);
    expect(bodyOf(left)).toEqual({
      error:
        "edge-7 is public at https://t3-edge-7.example.com. Unpublish it first, then remove it.",
    });
    expect(hub.spoke.trusts).toBe(true);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });

  test("forgetting a machine on the hub alone stops its token and its codes, and asking twice answers the same", async () => {
    const hub = await hubWithEdge7();
    const code = await hub.makeCode("edge-7");

    const forgot = await hub.reply("DELETE", "/api/machines/edge-7");

    expect(forgot.status).toBe(204);
    expect(hub.spoke.trusts).toBe(true);
    expect(hub.closed).toEqual(["edge-7"]);
    expect(await hub.dials(hub.token)).toMatchObject({ status: 401 });
    expect(
      await statusOf(
        hub.reply("POST", "/api/enroll/take", JSON.stringify({ code }))
      )
    ).toBe(403);
    expect(await hub.historyOf()).toEqual(["edge-8"]);
    expect(await statusOf(hub.reply("DELETE", "/api/machines/edge-7"))).toBe(
      204
    );
    expect(await statusOf(hub.reply("DELETE", "/api/machines/edge-9"))).toBe(
      204
    );
  });

  test("forgetting takes DELETE alone, and a name no machine could have is 404", async () => {
    const hub = await hubWithEdge7();

    expect(await statusOf(hub.reply("POST", "/api/machines/edge-7"))).toBe(405);
    expect(
      await statusOf(hub.reply("DELETE", "/api/machines/not%20a%20name"))
    ).toBe(404);
    expect(await hub.dials(hub.token)).toEqual({ accept: "edge-7" });
  });
});

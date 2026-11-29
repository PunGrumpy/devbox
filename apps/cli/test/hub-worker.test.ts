import { describe, expect, test } from "bun:test";

import { Schema } from "effect";

import { heard, route } from "../src/hub/api.ts";
import type { EdgeHub, Routed } from "../src/hub/api.ts";
import type { Kv } from "../src/hub/enroll.ts";
import type { HubRequest, Reply } from "../src/hub/login.ts";
import { nextSampleAt, served, tick } from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { Down, FromSpoke } from "../src/hub/wire.ts";
import { readJson } from "./support/json.ts";

const TOKEN = "made-up-hub-token-0123456789abcdefghijklmnop";
const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const MINUTE = 60_000;

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
};

const tailnetOf = (name: string, online = true) => ({
  online,
  ip: "100.64.0.21",
  dns: `${name}.tail1234.ts.net`,
  os: "linux",
  lastSeen: null,
});

const reportOf = (
  name: string,
  peers: readonly { readonly name: string; readonly online: boolean }[] = []
) => ({
  name,
  kind: "computer" as const,
  vitals: VITALS,
  trusts: [],
  t3: null,
  platform: "linux",
  links: [],
  tailnet: {
    self: tailnetOf(name),
    peers: peers.map((peer) => ({
      ...tailnetOf(peer.name, peer.online),
      name: peer.name,
    })),
  },
});

const seeing = (online: boolean, at: number) =>
  reported("edge-7", at, reportOf("edge-7", [{ name: "edge-8", online }]));

const memoryKv = () => {
  const map = new Map<string, string>();

  const kv: Kv = {
    get: (key) => map.get(key),
    put: (key, value) => {
      map.set(key, value);
    },
    delete: (key) => {
      map.delete(key);
    },
    list: (prefix) => [...map].filter(([key]) => key.startsWith(prefix)),
  };

  return kv;
};

const reported = (name: string, receivedAt = NOW, report = reportOf(name)) =>
  ({ name, latest: { report, receivedAt } }) satisfies Attachment;

const request = (
  method: string,
  url: string,
  headers: HubRequest["headers"] = {},
  body: string | null = ""
) => ({ method, url, headers, body }) satisfies HubRequest;

const replyOf = (routed: Routed) => {
  if (!("status" in routed)) {
    throw new Error(`expected a reply, got ${JSON.stringify(routed)}`);
  }

  return routed;
};

const Enrolled = Schema.Struct({
  code: Schema.String,
  expiresAt: Schema.String,
});

const Joined = Schema.Struct({ name: Schema.String, token: Schema.String });

const bodyOf = <T, E>(schema: Schema.Codec<T, E>, reply: Reply) =>
  readJson(schema, String(reply.body));

const hubWith = (kv: Kv, attachments: readonly Attachment[] = [], now = NOW) =>
  ({
    token: TOKEN,
    attachments: () => attachments,
    kv,
    now,
  }) satisfies EdgeHub;

const loggedIn = (kv: Kv) => {
  const login = replyOf(
    route(
      request("POST", "/api/login", {}, JSON.stringify({ token: TOKEN })),
      hubWith(kv)
    )
  );

  return login.headers["set-cookie"]?.split(";")[0] ?? "";
};

const enrollAs = (kv: Kv, name: string, now = NOW) => {
  const cookie = loggedIn(kv);

  const enrolled = replyOf(
    route(
      request("POST", "/api/enroll", { cookie }, JSON.stringify({ name })),
      hubWith(kv, [], now)
    )
  );

  return bodyOf(Enrolled, enrolled);
};

const takeCode = (kv: Kv, code: string, now = NOW) =>
  replyOf(
    route(
      request("POST", "/api/enroll/take", {}, JSON.stringify({ code })),
      hubWith(kv, [], now)
    )
  );

const dial = (kv: Kv, token: string) =>
  route(
    request("GET", "/api/spoke", {
      upgrade: "websocket",
      authorization: `Bearer ${token}`,
    }),
    hubWith(kv)
  );

describe("enrolling a machine", () => {
  test("a logged-in page gets a one-time code valid for ten minutes", () => {
    const { code, expiresAt } = enrollAs(memoryKv(), "edge-7");
    expect(code).toMatch(/^[\w-]{22}$/u);
    expect(expiresAt).toBe("2026-11-30T12:10:30.000Z");
  });

  test("enrolling needs a login", () => {
    const r = replyOf(
      route(
        request("POST", "/api/enroll", {}, JSON.stringify({ name: "edge-7" })),
        hubWith(memoryKv())
      )
    );

    expect(r.status).toBe(401);
  });

  test("a name that is not a machine name is refused", () => {
    const kv = memoryKv();
    const cookie = loggedIn(kv);

    const r = replyOf(
      route(
        request(
          "POST",
          "/api/enroll",
          { cookie },
          JSON.stringify({ name: "../edge" })
        ),
        hubWith(kv)
      )
    );

    expect(r.status).toBe(400);
  });

  test("the code is exchanged once for a join token that opens the machine's socket", () => {
    const kv = memoryKv();
    const { code } = enrollAs(kv, "edge-7");
    const taken = takeCode(kv, code);
    expect(taken.status).toBe(200);

    const { name, token } = bodyOf(Joined, taken);
    expect(name).toBe("edge-7");
    expect(token).toMatch(/^[\w-]{43}$/u);
    expect(dial(kv, token)).toEqual({ accept: "edge-7" });
    expect(takeCode(kv, code).status).toBe(403);
  });

  test("a code past its ten minutes is refused", () => {
    const kv = memoryKv();
    const { code } = enrollAs(kv, "edge-7");
    expect(takeCode(kv, code, NOW + 10 * MINUTE).status).toBe(403);
  });

  test("enrolling a machine again stops the token it held before", () => {
    const kv = memoryKv();

    const before = bodyOf(
      Joined,
      takeCode(kv, enrollAs(kv, "edge-7").code)
    ).token;

    const after = bodyOf(
      Joined,
      takeCode(kv, enrollAs(kv, "Edge-7").code)
    ).token;

    expect(replyOf(dial(kv, before)).status).toBe(401);
    expect(dial(kv, after)).toEqual({ accept: "Edge-7" });
  });

  test("the hub keeps neither the code nor the token it handed out", () => {
    const kv = memoryKv();
    const { code } = enrollAs(kv, "edge-7");
    const { token } = bodyOf(Joined, takeCode(kv, code));
    const kept = JSON.stringify([...kv.list("")]);
    expect(kept).not.toContain(code);
    expect(kept).not.toContain(token);
  });
});

describe("a spoke's socket", () => {
  test("a wrong or missing join token is refused", () => {
    const kv = memoryKv();
    expect(replyOf(dial(kv, "made-up-guess")).status).toBe(401);
    expect(
      replyOf(
        route(
          request("GET", "/api/spoke", { upgrade: "websocket" }),
          hubWith(kv)
        )
      ).status
    ).toBe(401);
  });

  test("a request that is not a WebSocket upgrade is told to open one", () => {
    const r = replyOf(route(request("GET", "/api/spoke"), hubWith(memoryKv())));
    expect(r.status).toBe(426);
  });

  test("a report is kept under the name the machine enrolled as", () => {
    const meant = heard(
      { name: "edge-7", latest: null },
      JSON.stringify(reportOf("edge-8")),
      NOW
    );

    expect(meant).toMatchObject({
      kind: "report",
      attachment: {
        name: "edge-7",
        latest: { report: { name: "edge-7", vitals: VITALS }, receivedAt: NOW },
      },
    });
  });

  test("a frame that is not a report or an answer closes the socket", () => {
    expect(heard({ name: "edge-7", latest: null }, "{}", NOW)).toMatchObject({
      kind: "refused",
      code: 1007,
    });
    expect(
      heard({ name: "edge-7", latest: null }, "x".repeat(13_000), NOW)
    ).toMatchObject({ kind: "refused", code: 1009 });
  });

  test("an answer to the hub is told apart from a report", () => {
    expect(
      heard({ name: "edge-7", latest: null }, '{"id":"1","nonce":"n"}', NOW)
    ).toEqual({ kind: "answer", answer: { id: "1", nonce: "n" } });
  });
});

describe("the frames on the wire", () => {
  test("a signed request goes down verbatim and a reply comes up", () => {
    const down = {
      id: "7",
      ask: "do",
      body: "{}",
      key: "made-up-key",
      signature: "made-up-signature",
    } as const;

    expect(
      Schema.decodeUnknownSync(Down)(Schema.encodeSync(Down)(down))
    ).toEqual(down);
    expect(
      Schema.decodeUnknownSync(FromSpoke)('{"id":"7","status":200,"body":"ok"}')
    ).toEqual({ id: "7", status: 200, body: "ok" });
  });
});

describe("the machines the page reads", () => {
  test("show each open socket's machine with its vitals, in the shape the page reads", () => {
    const kv = memoryKv();
    const cookie = loggedIn(kv);

    const r = replyOf(
      route(
        request("GET", "/api/machines", { cookie }),
        hubWith(kv, [reported("edge-7"), { name: "edge-8", latest: null }])
      )
    );

    expect(r.status).toBe(200);

    expect(bodyOf(Schema.Unknown, r)).toEqual({
      generatedAt: "2026-11-30T12:00:30.000Z",
      tailscale: true,
      machines: [
        {
          name: "edge-7",
          here: false,
          kind: "computer",
          state: "online",
          tailscale: reportOf("edge-7").tailnet.self,
          t3: null,
          vitals: VITALS,
          spoke: null,
          tunnel: null,
        },
      ],
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-30T12:00:30.000Z",
        states: {},
        latency: {},
      },
      latest: { t3: null },
      key: null,
      cloudflare: null,
    });
  });

  test("a report older than 150 s shows no machine", () => {
    const snapshot = served(
      memoryKv(),
      [reported("edge-7", NOW - 151_000)],
      NOW
    );

    expect(snapshot.machines).toEqual([]);
  });
});

describe("the sample each minute", () => {
  test("is due at the start of the next minute", () => {
    expect(new Date(nextSampleAt(NOW)).toISOString()).toBe(
      "2026-11-30T12:01:00.000Z"
    );
  });

  test("adds one state per minute to the history the page reads", () => {
    const kv = memoryKv();
    const sockets = [reported("edge-7")];
    tick(kv, sockets, NOW);
    tick(kv, [reported("edge-7", NOW + MINUTE)], NOW + MINUTE);
    expect(served(kv, [], NOW + MINUTE).history.states).toEqual({
      "edge-7": "11",
    });
  });

  test("an alarm that runs twice in one minute samples once", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7")], NOW);
    tick(kv, [reported("edge-7")], NOW + 20_000);
    expect(served(kv, [], NOW + 20_000).history.states).toEqual({
      "edge-7": "1",
    });
  });

  test("minutes no alarm ran in become unknown", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7")], NOW);
    tick(kv, [reported("edge-7", NOW + 3 * MINUTE)], NOW + 3 * MINUTE);
    expect(served(kv, [], NOW + 3 * MINUTE).history.states).toEqual({
      "edge-7": "1  1",
    });
  });

  test("a peer that goes offline is announced once it holds for two samples", () => {
    const kv = memoryKv();

    tick(kv, [seeing(true, NOW)], NOW);
    expect(tick(kv, [seeing(false, NOW + MINUTE)], NOW + MINUTE)).toEqual([]);
    expect(
      tick(kv, [seeing(false, NOW + 2 * MINUTE)], NOW + 2 * MINUTE)
    ).toEqual([
      {
        machine: "edge-8",
        from: "online",
        to: "offline",
        at: "2026-11-30T12:02:30.000Z",
      },
    ]);
  });
});

describe("the hub with no HUB_TOKEN", () => {
  test("answers 503 and lets no one in", () => {
    const r = replyOf(
      route(request("POST", "/api/login", {}, JSON.stringify({ token: "" })), {
        ...hubWith(memoryKv()),
        token: null,
      })
    );

    expect(r.status).toBe(503);
  });
});

describe("actions the Worker does not take yet", () => {
  test("answer 501 to a logged-in page", () => {
    const kv = memoryKv();
    const cookie = loggedIn(kv);

    for (const [method, url] of [
      ["POST", "/api/machines/edge-7/pair"],
      ["PUT", "/api/cloudflare"],
    ] as const) {
      expect(
        replyOf(route(request(method, url, { cookie }), hubWith(kv))).status
      ).toBe(501);
    }
  });
});

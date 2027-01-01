import { afterAll, describe, expect, spyOn, test } from "bun:test";

import { Http } from "@devbox/machine/http.ts";
import {
  AGENT_DROPPED,
  handOut,
  newChallenges,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";
import { Down } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";
import { constUndefined } from "effect/Function";

import { NO_LOGIN } from "../src/hub/act.ts";
import { answerRequest } from "../src/hub/api.ts";
import type { Edge } from "../src/hub/api.ts";
import type { Kv } from "../src/hub/enroll.ts";
import type { Reply } from "../src/hub/login.ts";
import { Calls, signerOf } from "../src/hub/relay.ts";
import type { Line } from "../src/hub/relay.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { NO_STORE_KEY, sealerOf } from "../src/hub/sealed.ts";
import { expressionFor, RECORD_COMMENT } from "../src/hub/tunnel.ts";
import { SIGNED_IN } from "./support/callers.ts";
import {
  CLOUDFLARE_TOKEN,
  makeCloudflare,
  stateOf,
  TUNNEL_TOKEN,
} from "./support/cloudflare.ts";
import type { Call, FakeCloudflare } from "./support/cloudflare.ts";
import { noDotfiles } from "./support/dotfiles-store.ts";
import { NO_GIVER } from "./support/giving.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { memoryKv } from "./support/kv.ts";
import { nobody } from "./support/people.ts";
import { noNoticePlaces } from "./support/places.ts";
import { emptyRecord } from "./support/record.ts";
import { statusOf } from "./support/run.ts";
import { NOTHING_SET } from "./support/settings.ts";
import { NO_TOKENS } from "./support/tokens.ts";

const STORE_KEY = "made-up-store-key-0123456789abcdefghijklmnop";
const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const HOSTNAME = "t3-edge-7.example.com";
const T3_ORIGIN = "http://edge-7.tail1234.ts.net:3773";

const PEM = dashedHubKey().export({ format: "pem", type: "pkcs8" });
const SIGNER = Option.getOrThrow(signerOf(PEM));

const reportOf = (name: string, t3: boolean) => ({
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
  t3: t3
    ? {
        environmentId: `env-${name}`,
        label: name,
        version: null,
        url: T3_ORIGIN.replace("edge-7", name),
        latencyMs: 4,
      }
    : null,
  platform: "linux",
  links: [],
  tailnet: null,
});

const reporting = (name: string, t3 = true) =>
  ({
    name,
    latest: { report: reportOf(name, t3), receivedAt: NOW },
  }) satisfies Attachment;

interface Told {
  readonly action: string;
  readonly fields: Fields;
}

interface Spoke {
  takes: boolean;
  answers: boolean | "for its agent";
}

const httpOf = (cf: FakeCloudflare) =>
  Layer.succeed(Http, {
    request: (url, request) =>
      Effect.sync(() => Option.fromUndefinedOr(cf.answer(url, request))),
    fetchText: () => Effect.succeed(Option.none()),
    post: () => Effect.succeed(Option.none()),
    dial: () => Effect.die("the hub on Cloudflare dials nothing"),
  });

const hubOf = ({
  storeKey = STORE_KEY,
  signed = true,
  kv = memoryKv(),
  cf = makeCloudflare(),
  joinedAs = "edge-7",
}: {
  readonly storeKey?: string;
  readonly signed?: boolean;
  readonly kv?: Kv;
  readonly cf?: FakeCloudflare;
  readonly joinedAs?: string;
} = {}) => {
  const calls = new Calls();
  const frames: string[] = [];
  const told: Told[] = [];
  const spoke: Spoke = { takes: true, answers: true };

  const challenges = newChallenges();

  const answer = (down: Down) => {
    if (down.ask === "challenge") {
      return { id: down.id, nonce: handOut(challenges, NOW) } satisfies Up;
    }

    const verdict = verifyRequest(
      down,
      [SIGNER.key],
      { wall: NOW, steady: NOW },
      challenges
    );

    if (!verdict.ok || !spoke.takes) {
      return { id: down.id, status: 403, body: "{}" } satisfies Up;
    }

    told.push({ action: verdict.do, fields: verdict.fields });

    if (spoke.answers === "for its agent") {
      return {
        id: down.id,
        status: 502,
        body: JSON.stringify({ error: AGENT_DROPPED }),
      } satisfies Up;
    }

    return {
      id: down.id,
      status: 202,
      body: JSON.stringify({ asked: true }),
    } satisfies Up;
  };

  const line: Line = {
    send: (text) => {
      frames.push(text);
      const up = answer(Schema.decodeUnknownSync(Down)(text));

      setTimeout(() => {
        if ("status" in up && spoke.answers === false) {
          calls.drop(line);
        } else {
          calls.answer(line, up);
        }
      }, 5);
    },
  };

  const edge: Edge = {
    kv,
    calls,
    signer: signed ? SIGNER : null,
    sealer: sealerOf(storeKey),
    tokens: NO_TOKENS,
    settings: NOTHING_SET,
    attachments: () => [reporting(joinedAs), reporting("edge-8", false)],
    listSkills: () => Effect.void,
    linesOf: (name) => (name === "edge-8" ? [] : [line]),
    close: () => {},
    atomically: (write) => write(),
    give: NO_GIVER,
    tunnels: Semaphore.makeUnsafe(1),
    record: emptyRecord(),
    people: nobody(),
    github: Option.none(),
    noticePlaces: noNoticePlaces(),
    dotfiles: noDotfiles(),
    now: () => NOW,
  };

  const ask = async (method: string, url: string, body = "") => {
    const answered = await Effect.runPromise(
      answerRequest(
        {
          method,
          url,
          body,
          caller: SIGNED_IN,
          headers: {},
        },
        edge
      ).pipe(Effect.provide(httpOf(cf)))
    );

    if ("accept" in answered) {
      throw new Error("a page's request opened a socket");
    }

    return answered;
  };

  return { kv, cf, frames, told, spoke, ask };
};

type Hub = ReturnType<typeof hubOf>;

const bodyOf = (reply: Reply) => readJson(Schema.Unknown, String(reply.body));

const errorOf = (reply: Reply) =>
  readJson(Schema.Struct({ error: Schema.String }), String(reply.body)).error;

const Shown = Schema.Struct({
  cloudflare: Schema.NullOr(
    Schema.Struct({ zone: Schema.String, kind: Schema.String })
  ),
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      tunnel: Schema.NullOr(Schema.Struct({ url: Schema.String })),
    })
  ),
  tunnels: Schema.optionalKey(
    Schema.Array(Schema.Struct({ name: Schema.String, url: Schema.String }))
  ),
});

const shown = async (hub: Hub) => {
  const reply = await hub.ask("GET", "/api/machines");

  return readJson(Shown, String(reply.body));
};

const tunnelOf = async (hub: Hub, name = "edge-7") => {
  const { machines } = await shown(hub);

  return machines.find((m) => m.name === name)?.tunnel;
};

const listed = async (hub: Hub) => {
  const { tunnels } = await shown(hub);

  return tunnels;
};

const takeDown = async (hub: Hub, name = "edge-7", method = "DELETE") =>
  await hub.ask(method, `/api/cloudflare/tunnels/${encodeURIComponent(name)}`);

const loginOf = async (hub: Hub) => {
  const { cloudflare } = await shown(hub);

  return cloudflare;
};

const connect = async (hub: Hub) =>
  await hub.ask(
    "PUT",
    "/api/cloudflare",
    JSON.stringify({ token: CLOUDFLARE_TOKEN })
  );

const connected = async (options: Parameters<typeof hubOf>[0] = {}) => {
  const hub = hubOf(options);
  expect(await statusOf(connect(hub))).toBe(200);

  return hub;
};

const tunnel = async (hub: Hub, method: string, name = "edge-7") =>
  await hub.ask(method, `/api/machines/${name}/tunnel`);

const publishedHub = async () => {
  const hub = await connected();
  expect(await statusOf(tunnel(hub, "POST"))).toBe(202);

  return hub;
};

const joinedAgain = async () => {
  const { kv, cf } = await publishedHub();

  return hubOf({ kv, cf, joinedAs: "Edge-7" });
};

const PUBLISHED = {
  rules: [
    {
      ref: "devbox-t3-edge-7",
      expression: expressionFor(HOSTNAME),
      action: "block",
    },
  ],
  tunnels: [{ name: "devbox-edge-7", config_src: "cloudflare" }],
  ingress: [
    {
      ingress: [
        { hostname: HOSTNAME, service: T3_ORIGIN },
        { service: "http_status:404" },
      ],
    },
  ],
  records: [
    {
      type: "CNAME",
      name: HOSTNAME,
      comment: RECORD_COMMENT,
      proxied: true,
      pointsAtTunnel: true,
    },
  ],
};

const NOTHING = { rules: [], tunnels: [], ingress: [], records: [] };

const firstCall = (cf: FakeCloudflare, made: (c: Call) => boolean) =>
  cf.calls.findIndex(made);

describe("the Cloudflare login on the Worker", () => {
  test("without HUB_STORE_KEY, saving one answers 503 naming the secret, and Cloudflare is not asked", async () => {
    const hubs = ["", "made-up-short-key"].map((storeKey) =>
      hubOf({ storeKey })
    );

    const replies = await Promise.all(hubs.map(connect));
    const logins = await Promise.all(hubs.map(loginOf));

    expect(replies.map((r) => r.status)).toEqual([503, 503]);
    expect(replies.map(errorOf)).toEqual([NO_STORE_KEY, NO_STORE_KEY]);
    expect(hubs.flatMap((hub) => hub.cf.calls)).toEqual([]);
    expect(logins).toEqual([null, null]);
  });

  test("a token is checked with Cloudflare and saved, and the very next snapshot names the zone", async () => {
    const hub = hubOf();
    const reply = await connect(hub);

    expect(reply.status).toBe(200);
    expect(bodyOf(reply)).toEqual({ zone: "example.com", kind: "token" });
    expect(await loginOf(hub)).toEqual({
      zone: "example.com",
      kind: "token",
    });
  });

  test("is sealed at rest, and opens only under the same HUB_STORE_KEY", async () => {
    const kv = memoryKv();
    await connected({ kv });

    const stored = kv.list("").map(([, text]) => text);
    expect(stored.join("\n")).not.toContain(CLOUDFLARE_TOKEN);
    expect(stored.join("\n")).not.toContain("example.com");

    expect(await loginOf(hubOf({ kv }))).toEqual({
      zone: "example.com",
      kind: "token",
    });
    expect(
      await loginOf(hubOf({ kv, storeKey: `${STORE_KEY}-other` }))
    ).toBeNull();
    expect(await loginOf(hubOf({ kv, storeKey: "" }))).toBeNull();
  });

  test("DELETE forgets it: 204, the next snapshot has none, and again is 204", async () => {
    const hub = await connected();

    expect(await statusOf(hub.ask("DELETE", "/api/cloudflare"))).toBe(204);
    expect(await loginOf(hub)).toBeNull();
    expect(hub.kv.list("store:cloudflare")).toEqual([]);
    expect(await statusOf(hub.ask("DELETE", "/api/cloudflare"))).toBe(204);
  });

  test("a token that sees two accounts: 409 that names them, and nothing is saved", async () => {
    const cf = makeCloudflare();
    cf.accounts.push({ id: "acc0000000000000000000000000002", name: "Other" });
    const hub = hubOf({ cf });
    const reply = await connect(hub);

    expect(reply.status).toBe(409);
    expect(bodyOf(reply)).toMatchObject({
      accounts: cf.accounts.map(({ id, name }) => ({ id, name })),
    });
    expect(await loginOf(hub)).toBeNull();
  });
});

describe("publishing a machine from the Worker", () => {
  test("makes the WAF rule first, then the tunnel to the T3 Code the spoke reports, and its record, then hands the token over the socket", async () => {
    const hub = await connected();
    const reply = await tunnel(hub, "POST");

    expect(reply.status).toBe(202);
    expect(bodyOf(reply)).toEqual({ url: `https://${HOSTNAME}` });
    expect(stateOf(hub.cf)).toEqual(PUBLISHED);
    expect(hub.cf.guarded).toEqual([true]);
    expect(
      firstCall(
        hub.cf,
        (c) => c.method === "POST" && c.path.endsWith("/rulesets")
      )
    ).toBeLessThan(
      firstCall(
        hub.cf,
        (c) => c.method === "POST" && c.path.endsWith("/cfd_tunnel")
      )
    );
    expect(hub.told).toEqual([
      {
        action: "tunnel",
        fields: { token: TUNNEL_TOKEN, url: `https://${HOSTNAME}` },
      },
    ]);
    expect(await tunnelOf(hub)).toEqual({ url: `https://${HOSTNAME}` });
    expect(await tunnelOf(hub, "edge-8")).toBeNull();
  });

  test("unpublishing tells the spoke, then deletes the record, the tunnel and the rule", async () => {
    const hub = await connected();
    await tunnel(hub, "POST");
    const reply = await tunnel(hub, "DELETE");

    expect(reply.status).toBe(204);
    expect(hub.told.map((t) => t.action)).toEqual(["tunnel", "untunnel"]);
    expect(hub.told[1]?.fields).toEqual({});
    expect(stateOf(hub.cf)).toEqual(NOTHING);
    expect(await tunnelOf(hub)).toBeNull();
  });

  test("an unpublish that stopped after the machine took it still shows the machine as public, and is finished by asking again", async () => {
    const hub = await publishedHub();
    hub.cf.refuse = ({ method }) => (method === "DELETE" ? "no" : undefined);

    expect(await statusOf(tunnel(hub, "DELETE"))).toBe(502);
    expect(await tunnelOf(hub)).toEqual({ url: `https://${HOSTNAME}` });
    expect(await statusOf(hub.ask("POST", "/api/machines/edge-7/leave"))).toBe(
      409
    );

    hub.cf.refuse = constUndefined;

    expect(await statusOf(tunnel(hub, "DELETE"))).toBe(204);
    expect(await tunnelOf(hub)).toBeNull();
    expect(stateOf(hub.cf)).toEqual(NOTHING);
  });

  test("a publish and an unpublish at once run one after the other, in either order", async () => {
    const hub = await connected();

    const ended = async () => ({
      cloudflare: stateOf(hub.cf),
      shown: await tunnelOf(hub),
    });

    const NOT_PUBLISHED = { cloudflare: NOTHING, shown: null };

    const IS_PUBLISHED = {
      cloudflare: PUBLISHED,
      shown: { url: `https://${HOSTNAME}` },
    };

    const toldLast = () =>
      hub.told.at(-1)?.action === "tunnel" ? IS_PUBLISHED : NOT_PUBLISHED;

    const [published, unpublished] = await Promise.all([
      tunnel(hub, "POST"),
      tunnel(hub, "DELETE"),
    ]);

    expect([published.status, unpublished.status]).toEqual([202, 204]);
    expect(hub.told.map((t) => t.action).toSorted()).toEqual([
      "tunnel",
      "untunnel",
    ]);
    expect(await ended()).toEqual(toldLast());

    const [again, last] = await Promise.all([
      tunnel(hub, "DELETE"),
      tunnel(hub, "POST"),
    ]);

    expect([again.status, last.status]).toEqual([204, 202]);
    expect(hub.told).toHaveLength(4);
    expect(await ended()).toEqual(toldLast());
  });

  test("when the spoke does not take the token: 502 that names the step, and nothing shows as published", async () => {
    const hub = await connected();
    hub.spoke.takes = false;
    const reply = await tunnel(hub, "POST");

    expect(reply.status).toBe(502);
    expect(bodyOf(reply)).toMatchObject({
      step: "hand the tunnel to the machine",
    });
    expect(await tunnelOf(hub)).toBeNull();
  });

  for (const [how, answers] of [
    ["the socket closes before the machine answers", false],
    ["devboxd loses its workspace agent before it answers", "for its agent"],
  ] as const) {
    test(`when ${how}, the machine may be public: it shows as public, and stays on the hub until it is unpublished`, async () => {
      const hub = await connected();
      hub.spoke.answers = answers;
      const reply = await tunnel(hub, "POST");

      expect(hub.told.map((t) => t.action)).toEqual(["tunnel"]);
      expect(await tunnelOf(hub)).toEqual({ url: `https://${HOSTNAME}` });
      expect(reply.status).toBe(502);
      expect(errorOf(reply)).toContain("may be public");

      hub.spoke.answers = true;

      const leaving = await hub.ask("POST", "/api/machines/edge-7/leave");
      expect(leaving.status).toBe(409);
      expect(await statusOf(tunnel(hub, "DELETE"))).toBe(204);
      expect(await tunnelOf(hub)).toBeNull();
      expect(stateOf(hub.cf)).toEqual(NOTHING);
    });
  }

  describe("a machine that joined again under another spelling of its name", () => {
    test("still shows as public, and stays on the hub until it is unpublished", async () => {
      const hub = await joinedAgain();

      expect(await tunnelOf(hub, "Edge-7")).toEqual({
        url: `https://${HOSTNAME}`,
      });
      expect(
        await statusOf(hub.ask("POST", "/api/machines/Edge-7/leave"))
      ).toBe(409);
    });

    for (const asked of ["Edge-7", "edge-7"]) {
      test(`comes off the internet when ${asked} is unpublished`, async () => {
        const hub = await joinedAgain();

        expect(await statusOf(tunnel(hub, "DELETE", asked))).toBe(204);
        expect(stateOf(hub.cf)).toEqual(NOTHING);
        expect(await tunnelOf(hub, "Edge-7")).toBeNull();
      });
    }

    test("can be published again, and then unpublished", async () => {
      const hub = await joinedAgain();

      expect(await statusOf(tunnel(hub, "POST", "Edge-7"))).toBe(202);
      expect(stateOf(hub.cf).records).toEqual(PUBLISHED.records);
      expect(await statusOf(tunnel(hub, "DELETE", "Edge-7"))).toBe(204);
      expect(stateOf(hub.cf)).toEqual(NOTHING);
      expect(await tunnelOf(hub, "Edge-7")).toBeNull();
    });

    test("published in a zone under each spelling by an older hub, loses only the hostname that was taken down", async () => {
      const hub = await connected({ joinedAs: "Edge-7" });
      expect(await statusOf(tunnel(hub, "POST", "Edge-7"))).toBe(202);

      const kept = readJson(
        Schema.Record(Schema.String, Schema.Unknown),
        hub.kv.get("store:tunnels") ?? ""
      );

      const older = {
        hostname: "t3-edge-7.example.org",
        accountId: "account-of-example-org",
        zoneId: "zone-of-example-org",
        published: true,
      };

      hub.kv.put("store:tunnels", JSON.stringify({ "edge-7": older, ...kept }));

      expect(await statusOf(tunnel(hub, "DELETE", "Edge-7"))).toBe(204);
      expect(stateOf(hub.cf)).toEqual(NOTHING);
      expect(await tunnelOf(hub, "Edge-7")).toEqual({
        url: "https://t3-edge-7.example.org",
      });
    });
  });

  test("without a Cloudflare login: 409, and nothing is asked", async () => {
    const hub = hubOf();

    const replies = await Promise.all(
      ["POST", "DELETE"].map(async (method) => await tunnel(hub, method))
    );

    expect(replies.map((r) => r.status)).toEqual([409, 409]);
    expect(replies.map(errorOf)).toEqual([NO_LOGIN, NO_LOGIN].map(errorOf));

    expect(hub.cf.calls).toEqual([]);
    expect(hub.frames).toEqual([]);
  });

  test("a machine that reports no T3 Code: 409, and Cloudflare is not asked", async () => {
    const hub = await connected();
    const from = hub.cf.calls.length;
    const reply = await tunnel(hub, "POST", "edge-8");

    expect(reply.status).toBe(409);
    expect(errorOf(reply)).toBe(
      "edge-8 reports no T3 Code for a tunnel to reach."
    );
    expect(hub.cf.calls).toHaveLength(from);
  });

  test("without HUB_KEY: 503 naming the secret, and nothing is asked", async () => {
    const hub = await connected({ signed: false });
    const from = hub.cf.calls.length;
    const reply = await tunnel(hub, "POST");

    expect(reply.status).toBe(503);
    expect(errorOf(reply)).toContain("HUB_KEY");
    expect(hub.cf.calls).toHaveLength(from);
  });
});

const LISTED = [{ name: "edge-7", url: `https://${HOSTNAME}` }];

const LEFT_BEHIND = [
  [
    "a machine that is public and trusts the hub",
    async () => await publishedHub(),
  ],
  [
    "a machine that does not take the request",
    async () => {
      const hub = await publishedHub();
      hub.spoke.takes = false;
      expect(await statusOf(tunnel(hub, "DELETE"))).toBe(502);

      return hub;
    },
  ],
  [
    "a machine whose publish stopped half way",
    async () => {
      const hub = await connected();
      hub.cf.refuse = ({ path }) =>
        path.endsWith("/token") ? "no" : undefined;
      expect(await statusOf(tunnel(hub, "POST"))).toBe(502);
      hub.cf.refuse = constUndefined;

      return hub;
    },
  ],
  [
    "a machine the hub forgot",
    async () => {
      const { kv, cf, ask } = await publishedHub();
      expect(await statusOf(ask("DELETE", "/api/machines/edge-7"))).toBe(204);

      return hubOf({ kv, cf, joinedAs: "edge-1" });
    },
  ],
  [
    "a machine that has another name now",
    async () => {
      const { kv, cf } = await publishedHub();

      return hubOf({ kv, cf, joinedAs: "edge-9" });
    },
  ],
] as const;

describe("what the hub made at Cloudflare", () => {
  for (const [of, leave] of LEFT_BEHIND) {
    test(`for ${of} is listed, and comes down without the machine`, async () => {
      const hub = await leave();
      const told = hub.told.length;

      expect(await listed(hub)).toEqual(LISTED);
      expect(await statusOf(takeDown(hub))).toBe(204);
      expect(stateOf(hub.cf)).toEqual(NOTHING);
      expect(await listed(hub)).toEqual([]);
      expect(hub.told).toHaveLength(told);
      expect(await statusOf(takeDown(hub))).toBe(204);
    });
  }

  test("stays listed when Cloudflare refuses to delete it, and comes down by asking again", async () => {
    const hub = await publishedHub();
    hub.cf.refuse = ({ method, path }) =>
      method === "DELETE" && path.includes("/cfd_tunnel/") ? "no" : undefined;

    const stopped = await takeDown(hub);

    expect(stopped.status).toBe(502);
    expect(bodyOf(stopped)).toMatchObject({ step: "delete the tunnel" });
    expect(await listed(hub)).toEqual(LISTED);

    hub.cf.refuse = constUndefined;

    expect(await statusOf(takeDown(hub))).toBe(204);
    expect(stateOf(hub.cf)).toEqual(NOTHING);
    expect(await listed(hub)).toEqual([]);
  });

  test("stays listed without a Cloudflare login, which taking it down needs: 409", async () => {
    const hub = await publishedHub();
    await hub.ask("DELETE", "/api/cloudflare");

    expect(await listed(hub)).toEqual(LISTED);
    expect(errorOf(await takeDown(hub))).toBe(errorOf(NO_LOGIN));
    expect(await listed(hub)).toEqual(LISTED);
  });

  test("is only ever deleted: any other method is 405, and changes nothing", async () => {
    const hub = await publishedHub();

    expect(await takeDown(hub, "edge-7", "PUT")).toMatchObject({
      status: 405,
      headers: { allow: "DELETE" },
    });
    expect(stateOf(hub.cf)).toEqual(PUBLISHED);
    expect(await loginOf(hub)).not.toBeNull();
  });
});

describe("the Cloudflare token", () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map(
    (level) => spyOn(console, level)
  );

  afterAll(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  test("appears in no reply, no frame, no log line and no stored document", async () => {
    const hub = hubOf();

    const replies = [
      await connect(hub),
      await hub.ask("GET", "/api/machines"),
      await tunnel(hub, "POST"),
      await hub.ask("GET", "/api/machines"),
      await tunnel(hub, "DELETE"),
      await hub.ask(
        "PUT",
        "/api/cloudflare",
        JSON.stringify({ token: CLOUDFLARE_TOKEN, extra: true })
      ),
    ];

    const everything = [
      ...replies.map((r) => JSON.stringify(r)),
      ...hub.frames,
      ...hub.kv.list("").map(([key, text]) => `${key} ${text}`),
      ...spies.flatMap((spy) => spy.mock.calls.flat().map(String)),
    ].join("\n");

    expect(replies.map((r) => r.status)).toEqual([
      200, 200, 202, 200, 204, 400,
    ]);
    expect(hub.frames.length).toBeGreaterThan(0);
    expect(everything).not.toContain(CLOUDFLARE_TOKEN);
  });
});

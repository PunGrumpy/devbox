import { afterAll, describe, expect, spyOn, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import { Http } from "@devbox/machine/http.ts";
import type { Rex } from "@devbox/machine/snapshot.ts";
import { Down, FromSpoke, Heard } from "@devbox/machine/wire.ts";
import type { Up } from "@devbox/machine/wire.ts";
import { Effect, Layer, Option, Schema, Semaphore } from "effect";
import { constVoid } from "effect/Function";

import type { SpokeAction } from "../src/hub/act.ts";
import { answerRequest, heard, joining, route } from "../src/hub/api.ts";
import type { Edge, EdgeHub, Routed } from "../src/hub/api.ts";
import { enroll, stillJoined } from "../src/hub/enroll.ts";
import type { Kv } from "../src/hub/enroll.ts";
import { askLatestT3, askLatestT3os } from "../src/hub/latest.ts";
import type { HubRequest, Reply } from "../src/hub/login.ts";
import { nextOutages, nextWatched } from "../src/hub/outages.ts";
import { Calls, relay, signerOf } from "../src/hub/relay.ts";
import type { Line, Signer } from "../src/hub/relay.ts";
import {
  Attachment,
  forget,
  nextSampleAt,
  served,
  servedMonth,
  tick,
} from "../src/hub/sample.ts";
import type { Served } from "../src/hub/sample.ts";
import { sentence } from "../src/hub/watch.ts";
import { NOT_SET_UP, SIGNED_IN, SIGNED_OUT } from "./support/callers.ts";
import { noDotfiles } from "./support/dotfiles-store.ts";
import { NO_GIVER } from "./support/giving.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { memoryKv } from "./support/kv.ts";
import { nobody } from "./support/people.ts";
import { noNoticePlaces } from "./support/places.ts";
import { emptyRecord } from "./support/record.ts";
import { NOTHING_SET } from "./support/settings.ts";
import { NO_TOKENS } from "./support/tokens.ts";

const NOW = Date.parse("2026-11-30T12:00:30.000Z");
const MINUTE = 60_000;
const RUN_FOR_ACTIONS = "20261130T120030000Z-a1b2c3";

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: 23.5,
  network: { received: 48_000, sent: 3200 },
};

const ipOf = (name: string) =>
  `100.64.${name.length}.${name.codePointAt(name.length - 1) ?? 0}`;

const tailnetOf = (name: string, online = true) => ({
  online,
  ip: ipOf(name),
  dns: `${name}.tail1234.ts.net`,
  os: "linux",
  lastSeen: null,
});

const reportOf = (
  name: string,
  peers: readonly { readonly name: string; readonly online: boolean }[] = [],
  trusts: readonly string[] = []
) => ({
  name,
  trusts,
  kind: "computer" as const,
  vitals: VITALS,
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

const reported = (
  name: string,
  receivedAt = NOW,
  report: Report = reportOf(name)
) => ({ name, latest: { report, receivedAt } }) satisfies Attachment;

const minuteAt = (minute: number) => NOW + minute * MINUTE;

const DEVBOXD_SAYS = {
  daemon: { version: "0.2.0" },
  workspace: {
    user: "dev",
    heardAt: "2026-11-30T12:00:00.000Z",
    missing: null,
  },
};

const claudeIs = (status: "working" | "blocked", receivedAt: number) =>
  ({
    name: "edge-7",
    latest: {
      receivedAt,
      report: { ...reportOf("edge-7"), rex: rexWith(status) },
    },
  }) satisfies Attachment;

const rexWith = (status: "working" | "blocked") =>
  ({
    version: "0.1.0-preview.25",
    startedAt: "2026-11-30T08:00:00.000Z",
    sessions: [
      {
        id: "session:1",
        label: null,
        programs: [{ block: "block:2", name: "claude", app: "claude", status }],
      },
    ],
    address: null,
    dnsName: null,
  }) satisfies Rex;

const SESSION = "devbox.session_token=made-up-session";

const request = (
  method: string,
  url: string,
  headers: HubRequest["headers"] = {},
  body: string | null = ""
) =>
  ({
    method,
    url,
    headers,
    body,
    caller: headers.cookie === SESSION ? SIGNED_IN : SIGNED_OUT,
  }) satisfies HubRequest;

const replyOf = (routed: Routed) => {
  if ("enrolled" in routed) {
    return routed.enrolled();
  }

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

const hubWith = (
  kv: Kv,
  attachments: readonly Attachment[] = [],
  now = NOW,
  signer: Signer | null = null
) =>
  ({
    settings: NOTHING_SET,
    attachments: () => attachments,
    sealed: false,
    saved: { tunnels: {}, cloudflare: null },
    kv,
    now,
    signer,
  }) satisfies EdgeHub;

const enrollAs = (kv: Kv, name: string, now = NOW) => {
  const cookie = SESSION;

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
    const cookie = SESSION;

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

  test("a kept report is answered with a frame the spoke times the hub by, and never reads as a request", () => {
    const meant = heard(
      { name: "edge-7", latest: null },
      JSON.stringify(reportOf("edge-7")),
      NOW
    );

    if (meant.kind !== "report") {
      throw new Error(`the report was not kept: ${meant.kind}`);
    }

    expect(Schema.decodeUnknownSync(Heard)(meant.reply)).toEqual({
      kind: "heard",
    });
    expect(Option.isNone(Schema.decodeUnknownOption(Down)(meant.reply))).toBe(
      true
    );
  });

  test("a report from a spoke too old to time the hub is kept, with no time", () => {
    const meant = heard(
      { name: "edge-7", latest: null },
      JSON.stringify(reportOf("edge-7")),
      NOW
    );

    expect(meant).toMatchObject({
      kind: "report",
      attachment: { latest: { report: { name: "edge-7" } } },
    });
    expect(meant).not.toHaveProperty("attachment.latest.report.hubMs");
  });

  test("a report that says how long the hub took to answer the one before keeps it", () => {
    expect(
      heard(
        { name: "edge-7", latest: null },
        JSON.stringify({ ...reportOf("edge-7"), hubMs: 38 }),
        NOW
      )
    ).toMatchObject({
      kind: "report",
      attachment: { latest: { report: { hubMs: 38 } } },
    });
  });

  test("a report whose run has a status this hub does not know is still kept", () => {
    const runs = [
      {
        id: "20261202T100000000Z-a1b2c3",
        what: "apply",
        startedAt: "2026-12-02T10:00:00.000Z",
        endedAt: null,
        status: "paused",
        tail: [],
      },
    ];

    expect(
      heard(
        { name: "edge-7", latest: null },
        JSON.stringify({ ...reportOf("edge-7"), runs }),
        NOW
      )
    ).toMatchObject({
      kind: "report",
      attachment: { latest: { report: { runs } } },
    });
  });

  test("a report whose machine judges no tools is kept, with its tools as null", () => {
    const installed = { agents: ["claude"], tools: null };

    expect(
      heard(
        { name: "edge-7", latest: null },
        JSON.stringify({ ...reportOf("edge-7"), installed }),
        NOW
      )
    ).toMatchObject({
      kind: "report",
      attachment: { latest: { report: { installed } } },
    });
  });

  test("a report that names an agent or tool this hub does not know is still kept", () => {
    const installed = { agents: ["kiro"], tools: ["zig"] };

    expect(
      heard(
        { name: "edge-7", latest: null },
        JSON.stringify({ ...reportOf("edge-7"), installed }),
        NOW
      )
    ).toMatchObject({
      kind: "report",
      attachment: { latest: { report: { installed } } },
    });
  });

  test("a report from devboxd keeps what it says of itself and its workspace, as the socket's attachment", () => {
    const meant = heard(
      { name: "edge-7", latest: null },
      JSON.stringify({ ...reportOf("edge-7"), ...DEVBOXD_SAYS }),
      NOW
    );

    if (meant.kind !== "report") {
      throw new Error(`the report was not kept: ${meant.kind}`);
    }

    const stored = Schema.decodeUnknownSync(Attachment)(
      structuredClone(meant.attachment)
    );

    expect(stored.latest?.report).toMatchObject(DEVBOXD_SAYS);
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

const releaseNamed = (tag: string) => ({
  status: 200,
  body: JSON.stringify({ tag_name: tag, name: `Release ${tag}` }),
});

describe("the machines the page reads", () => {
  test("show each open socket's machine with its vitals, in the shape the page reads", () => {
    const kv = memoryKv();
    const cookie = SESSION;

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
          latencyMs: null,
          t3: null,
          vitals: VITALS,
          spoke: null,
          rex: null,
          apps: [],
          chosen: null,
          installed: null,
          settingUp: false,
          backup: null,
          units: null,
          devbox: null,
          runs: null,
          lastHeard: null,
          tunnel: null,
        },
      ],
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-30T12:00:30.000Z",
        states: {},
        latency: {},
        vitals: {},
      },
      latest: { t3: null, t3os: null },
      looping: {},
      backupTroubles: {},
      projectTroubles: {},
      outages: [],
      watched: {},
      key: null,
      tunnels: [],
      cloudflare: null,
      enroll: true,
    });
  });

  test("name the newest T3 Code the registry last answered, asked at most once an hour, and keep it when the registry fails", async () => {
    const kv = memoryKv();
    const HOUR = 60 * MINUTE;
    const asked: string[] = [];
    let answer: string | null = null;

    const registry = Layer.succeed(Http, {
      fetchText: (url) =>
        Effect.sync(() => {
          asked.push(url);

          return Option.map(Option.fromNullishOr(answer), (body) => ({
            body,
            ms: 1,
          }));
        }),
      request: () => Effect.succeed(Option.none()),
      post: () => Effect.succeed(Option.none()),
      dial: () => Effect.die("the hub on Cloudflare dials nothing"),
    });

    const askAt = async (now: number) => {
      await Effect.runPromise(
        askLatestT3(kv, now).pipe(Effect.provide(registry))
      );
    };

    const newestAt = (now: number) =>
      bodyOf(
        Schema.Struct({
          latest: Schema.Struct({ t3: Schema.NullOr(Schema.String) }),
        }),
        replyOf(
          route(
            request("GET", "/api/machines", { cookie: SESSION }),
            hubWith(kv, [], now)
          )
        )
      ).latest.t3;

    expect(newestAt(NOW)).toBeNull();

    await askAt(NOW);
    expect(newestAt(NOW)).toBeNull();

    answer = '{"version":"0.0.30-nightly.20261130"}';
    await askAt(NOW + MINUTE);
    expect(newestAt(NOW + MINUTE)).toBeNull();

    await askAt(NOW + HOUR);
    expect(newestAt(NOW + HOUR)).toBe("0.0.30-nightly.20261130");

    answer = null;
    await askAt(NOW + 2 * HOUR);
    expect(newestAt(NOW + 2 * HOUR)).toBe("0.0.30-nightly.20261130");

    expect(asked).toEqual([
      "https://registry.npmjs.org/t3/nightly",
      "https://registry.npmjs.org/t3/nightly",
      "https://registry.npmjs.org/t3/nightly",
    ]);
  });

  test("name the newest t3os GitHub last answered, asked at most once an hour under a name of the hub's own, and keep it when GitHub fails", async () => {
    const kv = memoryKv();
    const HOUR = 60 * MINUTE;
    const asked: { url: string; agent: string | undefined }[] = [];
    let answer = { status: 403, body: '{"message":"rate limit exceeded"}' };

    const github = Layer.succeed(Http, {
      request: (url, { headers }) =>
        Effect.sync(() => {
          asked.push({ url, agent: headers?.["user-agent"] });

          return Option.some({ ...answer, headers: {} });
        }),
      fetchText: () => Effect.succeed(Option.none()),
      post: () => Effect.succeed(Option.none()),
      dial: () => Effect.die("the hub on Cloudflare dials nothing"),
    });

    const newestAfter = async (now: number) => {
      await Effect.runPromise(
        askLatestT3os(kv, now).pipe(Effect.provide(github))
      );

      return bodyOf(
        Schema.Struct({
          latest: Schema.Struct({ t3os: Schema.NullOr(Schema.String) }),
        }),
        replyOf(
          route(
            request("GET", "/api/machines", { cookie: SESSION }),
            hubWith(kv, [], now)
          )
        )
      ).latest.t3os;
    };

    expect(await newestAfter(NOW)).toBeNull();

    answer = releaseNamed("v0.0.8");
    expect(await newestAfter(NOW + MINUTE)).toBeNull();
    expect(await newestAfter(NOW + HOUR)).toBe("0.0.8");

    answer = releaseNamed("nightly");
    expect(await newestAfter(NOW + 2 * HOUR)).toBe("0.0.8");

    answer = { status: 500, body: releaseNamed("v0.0.9").body };
    expect(await newestAfter(NOW + 3 * HOUR)).toBe("0.0.8");

    expect(asked).toEqual(
      Array.from({ length: 4 }, () => ({
        url: "https://api.github.com/repos/pingdotgg/t3os/releases/latest",
        agent: "devbox-hub",
      }))
    );
  });

  test("show the devboxd a machine reports from and the workspace it keeps, and neither key for a spoke", () => {
    const kv = memoryKv();
    const cookie = SESSION;

    const r = replyOf(
      route(
        request("GET", "/api/machines", { cookie }),
        hubWith(kv, [
          reported("edge-7", NOW, { ...reportOf("edge-7"), ...DEVBOXD_SAYS }),
          reported("edge-8"),
        ])
      )
    );

    const { machines } = bodyOf(
      Schema.Struct({
        machines: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
      }),
      r
    );

    const [devboxd, spoke] = machines;

    expect(machines.map(({ name }) => name)).toEqual(["edge-7", "edge-8"]);
    expect(devboxd).toMatchObject(DEVBOXD_SAYS);
    expect(spoke).not.toHaveProperty("daemon");
    expect(spoke).not.toHaveProperty("workspace");
  });

  test("show what a machine has chosen when its report says, and null from an older spoke", () => {
    const chosen = {
      agents: ["claude"],
      apps: ["herdr"],
      tools: ["node"],
      skills: ["emil"],
    };

    const snapshot = served(
      memoryKv(),
      [
        reported("edge-7", NOW, { ...reportOf("edge-7"), chosen }),
        reported("edge-8"),
      ],
      NOW
    );

    expect(snapshot.machines.map((m) => [m.name, m.chosen])).toEqual([
      ["edge-7", chosen],
      ["edge-8", null],
    ]);
  });

  test("pass on the skills a machine chose as refs, beside old ids or null, and no refs from a spoke from before them", () => {
    const asIds = {
      agents: ["claude"],
      apps: ["t3"],
      tools: [],
      skills: ["emil"],
      skillRefs: [
        "emilkowalski/skills@emil-design-eng",
        "emilkowalski/skills@review-animations",
      ],
    };

    const asRefs = {
      ...asIds,
      skills: null,
      skillRefs: ["acme/skills", "mattpocock/skills@grilling"],
    };

    const older = { agents: ["claude"], apps: ["t3"], tools: [], skills: [] };

    const snapshot = served(
      memoryKv(),
      [
        reported("edge-7", NOW, { ...reportOf("edge-7"), chosen: asIds }),
        reported("edge-8", NOW, { ...reportOf("edge-8"), chosen: asRefs }),
        reported("edge-9", NOW, { ...reportOf("edge-9"), chosen: older }),
      ],
      NOW
    );

    expect(snapshot.machines.map((m) => m.chosen)).toEqual([
      asIds,
      asRefs,
      older,
    ]);
    expect(snapshot.machines.at(-1)?.chosen).not.toHaveProperty("skillRefs");
  });

  test("show what a machine has installed when its report says, and null from an older spoke", () => {
    const installed = { agents: ["claude", "kiro"], tools: ["node", "zig"] };

    const snapshot = served(
      memoryKv(),
      [
        reported("edge-7", NOW, { ...reportOf("edge-7"), installed }),
        reported("edge-8"),
      ],
      NOW
    );

    expect(snapshot.machines.map((m) => [m.name, m.installed])).toEqual([
      ["edge-7", installed],
      ["edge-8", null],
    ]);
  });

  test("show an app its machine could not judge as such, and an app from an older spoke as it was sent", () => {
    const apps = [
      { id: "orca", version: null, running: false, judged: false },
      { id: "herdr", version: "0.4.1", running: false },
    ];

    const snapshot = served(
      memoryKv(),
      [reported("edge-7", NOW, { ...reportOf("edge-7"), apps })],
      NOW
    );

    expect(snapshot.machines[0]?.apps).toEqual(apps);
  });

  test("show a machine as setting itself up when its report says, and not from an older spoke", () => {
    const snapshot = served(
      memoryKv(),
      [
        reported("edge-7", NOW, { ...reportOf("edge-7"), settingUp: true }),
        reported("edge-8"),
      ],
      NOW
    );

    expect(snapshot.machines.map((m) => [m.name, m.settingUp])).toEqual([
      ["edge-7", true],
      ["edge-8", false],
    ]);
  });

  test("show a machine's runs when its report has them, and null from an older spoke", () => {
    const runs = [
      {
        id: "20261202T100000000Z-a1b2c3",
        what: "apply",
        startedAt: "2026-12-02T10:00:00.000Z",
        endedAt: "2026-12-02T10:02:00Z",
        status: "failed",
        tail: ["herdr: install failed"],
      },
    ] as const;

    const snapshot = served(
      memoryKv(),
      [
        reported("edge-7", NOW, { ...reportOf("edge-7"), runs }),
        reported("edge-8"),
      ],
      NOW
    );

    expect(snapshot.machines.map((m) => [m.name, m.runs])).toEqual([
      ["edge-7", runs],
      ["edge-8", null],
    ]);
  });

  test("a report older than 150 s shows no machine on a hub that never sampled it", () => {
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

  test("a program that blocks is announced once, from what the hub kept between alarms", () => {
    const kv = memoryKv();

    expect(tick(kv, [claudeIs("working", minuteAt(0))], minuteAt(0))).toEqual(
      []
    );
    expect(tick(kv, [claudeIs("blocked", minuteAt(1))], minuteAt(1))).toEqual([
      {
        kind: "program",
        machine: "edge-7",
        session: "session:1",
        program: "claude",
        to: "blocked",
        at: "2026-11-30T12:01:30.000Z",
        block: "block:2",
      },
    ]);
    expect(tick(kv, [claudeIs("blocked", minuteAt(2))], minuteAt(2))).toEqual(
      []
    );
  });

  test.each(["constructor", "toString", "__proto__"])(
    "goes on for every other machine when one report names a machine, a link and a unit %s",
    (name) => {
      const kv = memoryKv();
      const link = { environmentId: "env-1", label: name, urls: [] };

      const sockets = (at: number) => [
        reported("edge-7", at, {
          ...reportOf("edge-7", [{ name, online: true }]),
          links: [{ ...link, access: "", expiresAt: "", status: "reachable" }],
          units: [{ unit: name, active: "active", restarts: 0 }],
        }),
        reported("edge-8", at),
      ];

      const said = [0, 1, 2].flatMap((minute) =>
        tick(kv, sockets(minuteAt(minute)), minuteAt(minute))
      );

      expect(said).toEqual([]);
      expect(served(kv, [], minuteAt(2)).history.states).toMatchObject({
        "edge-7": "111",
        "edge-8": "111",
      });
    }
  );

  test("says nothing of a machine whose old T3 Code another machine still links to", () => {
    const kv = memoryKv();

    const t3 = {
      environmentId: "env-new",
      label: "edge-7",
      version: null,
      url: null,
      latencyMs: 3,
    };

    const link = {
      environmentId: "env-old",
      label: "edge-7",
      urls: [],
      access: "",
      expiresAt: "",
      status: "unreachable",
    };

    const full = { ...VITALS, disk: { used: 90, total: 100 } };

    const said = [0, 1, 2, 3, 4, 5].flatMap((minute) =>
      tick(
        kv,
        [
          reported("edge-7", minuteAt(minute), {
            ...reportOf("edge-7"),
            t3,
            vitals: full,
          }),
          reported("edge-8", minuteAt(minute), {
            ...reportOf("edge-8"),
            links: [link],
          }),
        ],
        minuteAt(minute)
      )
    );

    expect(said.map(sentence)).toEqual(["The disk on edge-7 is 90% full"]);
    expect(served(kv, [], minuteAt(5)).outages).toEqual([]);
  });

  test("a peer that goes offline is announced once it holds for two samples", () => {
    const kv = memoryKv();

    tick(kv, [seeing(true, NOW)], NOW);
    expect(tick(kv, [seeing(false, NOW + MINUTE)], NOW + MINUTE)).toEqual([]);
    expect(
      tick(kv, [seeing(false, NOW + 2 * MINUTE)], NOW + 2 * MINUTE)
    ).toEqual([
      {
        kind: "change",
        machine: "edge-8",
        from: "online",
        to: "offline",
        at: "2026-11-30T12:02:30.000Z",
      },
    ]);
  });
});

const silent = (kind: Report["kind"], lastHeard: string) =>
  ({
    kind,
    lastHeard,
    name: "edge-7",
    here: false,
    state: "offline",
    tailscale: { ...tailnetOf("edge-7"), online: false },
    latencyMs: null,
    t3: null,
    vitals: null,
    spoke: null,
    rex: null,
    apps: [],
    chosen: null,
    installed: null,
    settingUp: false,
    backup: null,
    units: null,
    devbox: null,
    runs: null,
    tunnel: null,
  }) satisfies Served["machines"][number];

describe("a machine that stops reporting", () => {
  test("stays on the page once, offline, as it last reported its kind, with when the hub last heard from it", () => {
    const kv = memoryKv();
    const vm = reported("edge-7", NOW, { ...reportOf("edge-7"), kind: "vm" });
    tick(kv, [vm], NOW);

    for (const sockets of [[], [vm]]) {
      expect(served(kv, sockets, NOW + 10 * MINUTE).machines).toEqual([
        silent("vm", "2026-11-30T12:00:30.000Z"),
      ]);
    }
  });

  test("off the tailnet stays, with no tailnet", () => {
    const kv = memoryKv();

    tick(
      kv,
      [reported("box-3", NOW, { ...reportOf("box-3"), tailnet: null })],
      NOW
    );

    expect(served(kv, [], NOW + 10 * MINUTE).machines).toMatchObject([
      {
        name: "box-3",
        state: "offline",
        tailscale: null,
        lastHeard: "2026-11-30T12:00:30.000Z",
      },
    ]);
  });

  test("is still remembered by a hub that sampled nothing for two days", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7")], NOW);
    const later = NOW + 2 * 24 * 60 * MINUTE;
    tick(kv, [], later);

    expect(served(kv, [], later).machines).toEqual([
      silent("computer", "2026-11-30T12:00:30.000Z"),
    ]);
  });

  test("is sampled offline, announced once that holds for two samples, and announced back when it reports again", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7", minuteAt(0))], minuteAt(0));
    expect(tick(kv, [], minuteAt(1))).toEqual([]);
    expect(tick(kv, [], minuteAt(2))).toEqual([
      {
        kind: "change",
        machine: "edge-7",
        from: "online",
        to: "offline",
        at: "2026-11-30T12:02:30.000Z",
      },
    ]);
    expect(served(kv, [], minuteAt(2)).history.states).toEqual({
      "edge-7": "100",
    });

    expect(tick(kv, [reported("edge-7", minuteAt(3))], minuteAt(3))).toEqual(
      []
    );

    const back = [reported("edge-7", minuteAt(4))];
    expect(tick(kv, back, minuteAt(4))).toEqual([
      {
        kind: "change",
        machine: "edge-7",
        from: "offline",
        to: "online",
        at: "2026-11-30T12:04:30.000Z",
      },
    ]);
    expect(served(kv, back, minuteAt(4)).machines).toMatchObject([
      { name: "edge-7", state: "online", lastHeard: null },
    ]);
  });

  test("is gone from the page once forgotten, and a later sample does not bring it back", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7"), reported("edge-8")], NOW);
    forget(kv, "EDGE-7");

    const names = (at: number) =>
      served(kv, [], at).machines.map(({ name }) => name);

    expect(names(NOW + MINUTE)).toEqual(["edge-8"]);
    tick(kv, [], NOW + MINUTE);
    expect(names(NOW + 2 * MINUTE)).toEqual(["edge-8"]);
  });

  test("has no say once forgotten, though its socket has yet to close", () => {
    const kv = memoryKv();
    takeCode(kv, enrollAs(kv, "edge-7").code);
    takeCode(kv, enrollAs(kv, "edge-8").code);

    const open = (at: number) =>
      stillJoined(kv, [reported("Edge-7", at), reported("edge-8", at)]);

    tick(kv, open(NOW), NOW);
    forget(kv, "edge-7");
    tick(kv, open(NOW + MINUTE), NOW + MINUTE);

    expect(
      served(kv, open(NOW + MINUTE), NOW + MINUTE).machines.map(
        ({ name }) => name
      )
    ).toEqual(["edge-8"]);
    expect(
      served(kv, [], NOW + 5 * MINUTE).machines.map(({ name }) => name)
    ).toEqual(["edge-8"]);
  });
});

const DAY = 24 * 60 * MINUTE;

const at = (minute: number) => new Date(minuteAt(minute)).toISOString();

const goesDown = (kv: Kv, from: number) => {
  tick(kv, [], minuteAt(from));
  tick(kv, [], minuteAt(from + 1));
};

const comesBack = (kv: Kv, from: number) => {
  tick(kv, [reported("edge-7", minuteAt(from))], minuteAt(from));
  tick(kv, [reported("edge-7", minuteAt(from + 1))], minuteAt(from + 1));
};

describe("a machine's outages", () => {
  test("one is open from the sample that says the machine went offline, and ends when it is said to be back", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7", minuteAt(0))], minuteAt(0));
    goesDown(kv, 1);

    expect(served(kv, [], minuteAt(2)).outages).toEqual([
      { machine: "edge-7", since: "2026-11-30T12:02:30.000Z", until: null },
    ]);

    comesBack(kv, 3);

    expect(served(kv, [], minuteAt(4)).outages).toEqual([
      {
        machine: "edge-7",
        since: "2026-11-30T12:02:30.000Z",
        until: "2026-11-30T12:04:30.000Z",
      },
    ]);
  });

  test("come newest first, the open one before the ended ones", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7", minuteAt(0))], minuteAt(0));
    goesDown(kv, 1);
    comesBack(kv, 3);
    goesDown(kv, 5);

    expect(served(kv, [], minuteAt(6)).outages).toEqual([
      { machine: "edge-7", since: "2026-11-30T12:06:30.000Z", until: null },
      {
        machine: "edge-7",
        since: "2026-11-30T12:02:30.000Z",
        until: "2026-11-30T12:04:30.000Z",
      },
    ]);

    comesBack(kv, 7);

    expect(served(kv, [], minuteAt(8)).outages).toEqual([
      {
        machine: "edge-7",
        since: "2026-11-30T12:06:30.000Z",
        until: "2026-11-30T12:08:30.000Z",
      },
      {
        machine: "edge-7",
        since: "2026-11-30T12:02:30.000Z",
        until: "2026-11-30T12:04:30.000Z",
      },
    ]);
  });

  test("of a forgotten machine are gone, open and ended, whatever the case of its name", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7"), reported("edge-8")], minuteAt(0));
    goesDown(kv, 1);
    comesBack(kv, 3);
    goesDown(kv, 5);
    forget(kv, "EDGE-7");

    expect(served(kv, [], minuteAt(6)).outages).toEqual([
      { machine: "edge-8", since: "2026-11-30T12:02:30.000Z", until: null },
    ]);
  });

  test("of a machine that now reports under another name are not served under the old one", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7", minuteAt(0))], minuteAt(0));
    goesDown(kv, 1);

    const renamed = reported("edge-9", minuteAt(3), {
      ...reportOf("edge-9"),
      tailnet: reportOf("edge-7").tailnet,
    });

    tick(kv, [renamed], minuteAt(3));
    const after = served(kv, [renamed], minuteAt(3));

    expect(after.machines.map(({ name }) => name)).toEqual(["edge-9"]);
    expect(after.outages).toEqual([]);
  });

  test("that have ended are kept to the newest 500", () => {
    const up = { announced: {}, pending: {}, down: {} };

    const downSince = (minute: number) => ({
      ...up,
      down: { "edge-7": { since: at(minute), told: at(minute) } },
    });

    let ended: ReturnType<typeof nextOutages>["kept"] = [];

    for (let round = 0; round < 502; round += 1) {
      ({ kept: ended } = nextOutages(
        ended,
        downSince(round * 2),
        up,
        at(round * 2 + 1)
      ));
    }

    expect(ended).toHaveLength(500);
    expect(ended.at(0)?.since).toBe(at(4));
    expect(ended.at(-1)?.until).toBe(at(1003));
  });

  test("are kept for 30 days after they end", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7", minuteAt(0))], minuteAt(0));
    goesDown(kv, 1);
    comesBack(kv, 3);

    const ended = {
      machine: "edge-7",
      since: "2026-11-30T12:02:30.000Z",
      until: "2026-11-30T12:04:30.000Z",
    };

    const keptUntil = minuteAt(4) + 29 * DAY;
    tick(kv, [reported("edge-7", keptUntil)], keptUntil);
    expect(served(kv, [], keptUntil).outages).toEqual([ended]);

    const past = minuteAt(4) + 30 * DAY + MINUTE;
    tick(kv, [reported("edge-7", past)], past);
    expect(served(kv, [], past).outages).toEqual([]);
  });

  test("end when the machine joins again under its name in another case, with its day and month", () => {
    const kv = memoryKv();

    const said = [
      ...[0, 1, 2].flatMap((minute) =>
        tick(
          kv,
          minute === 0 ? [reported("edge-7", minuteAt(0))] : [],
          minuteAt(minute)
        )
      ),
      ...[3, 4].flatMap((minute) =>
        tick(kv, [reported("Edge-7", minuteAt(minute))], minuteAt(minute))
      ),
    ];

    const shown = served(kv, [], minuteAt(4));

    expect(said.map(sentence)).toEqual([
      "edge-7 went offline",
      "Edge-7 is back online",
    ]);
    expect(shown.outages.map(({ until }) => until)).toEqual([
      new Date(minuteAt(4)).toISOString(),
    ]);
    expect(shown.history.states).toEqual({ "Edge-7": "10011" });
    expect(Object.keys(servedMonth(kv, minuteAt(4)).vitals)).toEqual([
      "Edge-7",
    ]);
  });
});

describe("since when the hub has watched a machine", () => {
  test("is the first sample that lists it, and stays that sample", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7", minuteAt(0))], minuteAt(0));

    const both = [
      reported("edge-7", minuteAt(3)),
      reported("edge-8", minuteAt(3)),
    ];

    tick(kv, both, minuteAt(3));
    tick(kv, both, minuteAt(4));

    expect(served(kv, both, minuteAt(4)).watched).toEqual({
      "edge-7": at(0),
      "edge-8": at(3),
    });
  });

  test("goes on for a machine that stops reporting, and is gone once it is forgotten", () => {
    const kv = memoryKv();
    tick(kv, [reported("edge-7"), reported("edge-8")], minuteAt(0));
    goesDown(kv, 1);

    expect(served(kv, [], minuteAt(2)).watched).toEqual({
      "edge-7": at(0),
      "edge-8": at(0),
    });

    forget(kv, "EDGE-7");

    expect(served(kv, [], minuteAt(2)).watched).toEqual({ "edge-8": at(0) });
  });

  test("moves to the end of an outage the hub let go of to keep the newest 500, and only for that machine", () => {
    const up = { announced: {}, pending: {}, down: {} };

    const full = Array.from({ length: 500 }, (_, round) => ({
      machine: "EDGE-7",
      since: at(round * 2),
      until: at(round * 2 + 1),
    }));

    const { cut, kept } = nextOutages(
      full,
      { ...up, down: { "edge-8": { since: at(1000), told: at(1000) } } },
      up,
      at(1001)
    );

    expect(kept).toHaveLength(500);

    expect(
      nextWatched(
        { "edge-7": at(0), "edge-8": at(0) },
        [{ name: "edge-7" }, { name: "edge-8" }],
        at(1001),
        cut
      )
    ).toEqual({ "edge-7": at(1), "edge-8": at(0) });
  });

  test("is kept when a machine's name changes case", () => {
    const watched = nextWatched(undefined, [{ name: "edge-7" }], at(0), []);

    expect(nextWatched(watched, [{ name: "EDGE-7" }], at(5), [])).toEqual({
      "edge-7": at(0),
    });
  });
});

const unconfigured = (method: string, url: string, body = "") =>
  ({
    ...request(method, url, {}, body),
    caller: NOT_SET_UP,
  }) satisfies HubRequest;

describe("the hub with no GitHub sign-in settings", () => {
  test("still takes a join code and a spoke's socket, and lets no human in", () => {
    const kv = memoryKv();
    const { code } = enroll(kv, "edge-7", NOW);

    const taken = replyOf(
      route(
        unconfigured("POST", "/api/enroll/take", JSON.stringify({ code })),
        hubWith(kv)
      )
    );

    expect(taken.status).toBe(200);

    const { token } = bodyOf(Joined, taken);

    expect(
      route(
        {
          ...unconfigured("GET", "/api/spoke"),
          headers: { upgrade: "websocket", authorization: `Bearer ${token}` },
        },
        hubWith(kv)
      )
    ).toEqual({ accept: "edge-7" });

    const machines = replyOf(
      route(unconfigured("GET", "/api/machines"), hubWith(kv))
    );

    expect(machines.status).toBe(401);
    expect(bodyOf(Schema.Struct({ error: Schema.String }), machines)).toEqual({
      error: "GitHub sign-in is not set up on this hub.",
    });
  });
});

const PEM = dashedHubKey().export({ format: "pem", type: "pkcs8" });

const SIGNER = Option.getOrThrow(signerOf(PEM));

const PEM_BODY = PEM.split("\n")
  .filter((line) => line !== "" && !line.startsWith("-----"))
  .join("");

const trusting = (name: string) =>
  reported(name, NOW, reportOf(name, [], [SIGNER.fingerprint]));

const relayedFrom = (routed: Routed) => {
  if (!("relay" in routed)) {
    throw new Error(`expected a relay, got ${JSON.stringify(routed)}`);
  }

  return routed.relay;
};

const NONCE = "made-up-nonce-0123456789";

const spokeLine = (
  calls: Calls,
  answer: (down: Down) => Up | undefined = (down) =>
    down.ask === "challenge"
      ? { id: down.id, nonce: NONCE }
      : {
          id: down.id,
          status: 202,
          body: JSON.stringify({ asked: true, run: RUN_FOR_ACTIONS }),
        }
) => {
  const down: Down[] = [];

  const line: Line = {
    send: (text) => {
      const frame = Schema.decodeUnknownSync(Down)(text);
      down.push(frame);
      const up = answer(frame);

      if (up !== undefined) {
        queueMicrotask(() => {
          calls.answer(line, up);
        });
      }
    },
  };

  return { line, down };
};

const askUpdate = (
  kv: Kv,
  name: string,
  attachments: readonly Attachment[],
  signer: Signer | null = SIGNER
) =>
  route(
    request("POST", `/api/machines/${name}/update`, { cookie: SESSION }),
    hubWith(kv, attachments, NOW, signer)
  );

const askApply = (
  kv: Kv,
  name: string,
  attachments: readonly Attachment[],
  body: string | null,
  headers?: HubRequest["headers"]
) =>
  route(
    request(
      "POST",
      `/api/machines/${name}/apply`,
      headers ?? { cookie: SESSION },
      body
    ),
    hubWith(kv, attachments, NOW, SIGNER)
  );

const lostAt = async (
  lost: Down["ask"],
  how: "gives up" | "goes away",
  action: SpokeAction
) => {
  const giveUp: (() => void)[] = [];

  const calls = new Calls((run) => {
    giveUp.push(run);

    return constVoid;
  });

  const edge7 = spokeLine(calls, (down) => {
    if (down.ask !== lost) {
      return { id: down.id, nonce: NONCE };
    }

    queueMicrotask(() => {
      if (how === "gives up") {
        giveUp.at(-1)?.();
      } else {
        calls.drop(edge7.line);
      }
    });
  });

  const reply = await relay(
    calls,
    () => [edge7.line],
    { action, name: "edge-7", fields: {}, signer: SIGNER },
    () => NOW
  );

  return {
    status: reply.status,
    error: bodyOf(Schema.Struct({ error: Schema.String }), reply).error,
  };
};

describe("a signed action over a machine's socket", () => {
  test("reaches the socket of the machine it names, and only that one", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const edge7 = spokeLine(calls);
    const edge8 = spokeLine(calls);

    const lines = new Map([
      ["edge-7", [edge7.line]],
      ["edge-8", [edge8.line]],
    ]);

    const asked = relayedFrom(
      askUpdate(kv, "edge-7", [trusting("edge-7"), trusting("edge-8")])
    );

    const r = await relay(
      calls,
      (name) => lines.get(name) ?? [],
      asked,
      () => NOW
    );

    expect(r.status).toBe(202);
    expect(bodyOf(Schema.Unknown, r)).toEqual({
      asked: true,
      run: RUN_FOR_ACTIONS,
    });
    expect(edge7.down.map((d) => d.ask)).toEqual(["challenge", "do"]);
    expect(edge8.down).toEqual([]);
  });

  test("sends a request signed with the spoke's nonce, for that action alone", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const edge7 = spokeLine(calls);

    await relay(
      calls,
      () => [edge7.line],
      relayedFrom(askUpdate(kv, "edge-7", [trusting("edge-7")])),
      () => NOW
    );

    const [, signed] = edge7.down;

    if (signed?.ask !== "do") {
      throw new Error("the hub sent no signed request");
    }

    expect(JSON.parse(signed.body)).toEqual({
      at: new Date(NOW).toISOString(),
      nonce: NONCE,
      do: "update",
    });
    expect(signed.key).toBe(SIGNER.fingerprint);
  });

  test("a pairing link comes back to the page", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const url = "https://t3.example.com/pair#token=made-up";

    const edge7 = spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : { id: down.id, status: 200, body: JSON.stringify({ url }) }
    );

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(
        route(
          request("POST", "/api/machines/edge-7/pair", {
            cookie: SESSION,
          }),
          hubWith(kv, [trusting("edge-7")], NOW, SIGNER)
        )
      ),
      () => NOW
    );

    expect(r.status).toBe(200);
    expect(bodyOf(Schema.Unknown, r)).toEqual({ url });
  });

  test("a spoke that refuses the signed request gives the page 502", async () => {
    const kv = memoryKv();
    const calls = new Calls();

    const edge7 = spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : {
            id: down.id,
            status: 403,
            body: JSON.stringify({ error: "the signature does not match" }),
          }
    );

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(askUpdate(kv, "edge-7", [trusting("edge-7")])),
      () => NOW
    );

    expect(r.status).toBe(502);
  });

  test("a machine that hands out no challenge is sent nothing to do, and the page gets 502", async () => {
    const calls = new Calls();

    const edge7 = spokeLine(calls, (down) => ({
      id: down.id,
      status: 200,
      body: "{}",
    }));

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(askUpdate(memoryKv(), "edge-7", [trusting("edge-7")])),
      () => NOW
    );

    expect(r.status).toBe(502);
    expect(edge7.down.map(({ ask }) => ask)).toEqual(["challenge"]);
  });

  test("a socket that closes before it answers gives the page 502, and one that is gone 409", async () => {
    const kv = memoryKv();
    const calls = new Calls();

    const edge7 = spokeLine(calls, () => {
      queueMicrotask(() => {
        calls.drop(edge7.line);
      });
    });

    const asked = relayedFrom(askUpdate(kv, "edge-7", [trusting("edge-7")]));

    const closed = await relay(
      calls,
      () => [edge7.line],
      asked,
      () => NOW
    );

    expect(closed.status).toBe(502);

    const gone = await relay(
      calls,
      () => [],
      asked,
      () => NOW
    );

    expect(gone.status).toBe(409);
  });

  const MAY_HAVE_RUN =
    "it may have acted on the request. Activity on its page shows whether a run started.";

  test.each([
    ["update", MAY_HAVE_RUN],
    ["apply", MAY_HAVE_RUN],
    ["install", MAY_HAVE_RUN],
    ["leave", "it may have left this hub. Try again to make sure."],
    [
      "restart-unit",
      "it may have restarted the unit. Read its journal before you try again.",
    ],
    ["reboot", "it may be rebooting. It shows as offline until it is back."],
    [
      "updates",
      "it may have started its security updates. The journal of devbox-updates.service on it shows whether it did.",
    ],
  ] as const)(
    "a machine whose answer to %s is lost may have done it, and the page hears so",
    async (action, mayHave) => {
      expect(await lostAt("do", "gives up", action)).toEqual({
        status: 504,
        error: `edge-7 did not answer in time, and ${mayHave}`,
      });
      expect(await lostAt("do", "goes away", action)).toEqual({
        status: 502,
        error: `edge-7 went away before it answered, and ${mayHave}`,
      });
    }
  );

  test("a machine lost before the hub sent it anything signed did nothing, so the page may try again", async () => {
    expect(await lostAt("challenge", "gives up", "reboot")).toEqual({
      status: 504,
      error: "edge-7 did not answer in time. Try again.",
    });
    expect(await lostAt("challenge", "goes away", "reboot")).toEqual({
      status: 502,
      error: "edge-7 went away before it answered. Try again.",
    });
  });

  test("a machine whose answer to a read is lost changed nothing, so the page may try again", async () => {
    expect(await lostAt("do", "gives up", "journal")).toEqual({
      status: 504,
      error: "edge-7 did not answer in time. Try again.",
    });
  });

  test("an answer that comes up another machine's socket is not taken", async () => {
    const calls = new Calls();
    const sent: string[] = [];

    const line: Line = {
      send: (text) => {
        sent.push(text);
      },
    };

    const other: Line = {
      send: (text) => {
        sent.push(text);
      },
    };

    const asked = calls.ask(line, (id) => ({ id, ask: "challenge" }), 50);
    const { id } = Schema.decodeUnknownSync(Down)(sent[0]);
    calls.answer(other, { id, nonce: NONCE });

    expect(await asked).toEqual({ kind: "timeout" });
  });

  test("a machine whose socket is not open, or that does not trust the key, gets 409", () => {
    const kv = memoryKv();

    const peer = reported(
      "edge-7",
      NOW,
      reportOf(
        "edge-7",
        [{ name: "edge-8", online: true }],
        [SIGNER.fingerprint]
      )
    );

    const noSocket = replyOf(askUpdate(kv, "edge-8", [peer]));
    expect(noSocket.status).toBe(409);
    expect(String(noSocket.body)).toContain("edge-8 does not answer this hub");

    const untrusting = replyOf(askUpdate(kv, "edge-7", [reported("edge-7")]));
    expect(untrusting.status).toBe(409);
    expect(String(untrusting.body)).toContain("does not trust this hub's key");

    expect(replyOf(askUpdate(kv, "edge-9", [peer])).status).toBe(404);
  });

  const CHOICE = JSON.stringify({
    agents: ["claude"],
    apps: ["herdr", "rex"],
    tools: [],
  });

  test("an apply goes down signed with the choices as lists of ids, and its 202 comes back", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const edge7 = spokeLine(calls);

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(askApply(kv, "edge-7", [trusting("edge-7")], CHOICE)),
      () => NOW
    );

    expect(r.status).toBe(202);
    expect(bodyOf(Schema.Unknown, r)).toEqual({
      asked: true,
      run: RUN_FOR_ACTIONS,
    });

    const [, signed] = edge7.down;

    if (signed?.ask !== "do") {
      throw new Error("the hub sent no signed request");
    }

    expect(JSON.parse(signed.body)).toEqual({
      at: new Date(NOW).toISOString(),
      nonce: NONCE,
      do: "apply",
      agents: "claude",
      apps: "herdr,rex",
      tools: "none",
    });
  });

  test("an apply that names refs goes down signed with them as one comma list", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const edge7 = spokeLine(calls);

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(
        askApply(
          kv,
          "edge-7",
          [trusting("edge-7")],
          JSON.stringify({
            agents: ["claude"],
            apps: [],
            tools: [],
            skills: ["acme/skills", "emil"],
          })
        )
      ),
      () => NOW
    );

    expect(r.status).toBe(202);

    const [, signed] = edge7.down;

    if (signed?.ask !== "do") {
      throw new Error("the hub sent no signed request");
    }

    expect(JSON.parse(signed.body)).toMatchObject({
      do: "apply",
      skills: "acme/skills,emil",
    });
  });

  test("an apply whose body is not lists of known ids and skills is 400, and too long a body 413", () => {
    const kv = memoryKv();

    for (const body of [
      "",
      JSON.stringify({ agents: ["claude"], apps: ["vim"], tools: [] }),
      JSON.stringify({ agents: ["$(id)"], apps: [], tools: [] }),
      JSON.stringify({ agents: [], apps: [], tools: [], extra: true }),
      JSON.stringify({ agents: [], apps: [], tools: [], skills: ["a/$(id)"] }),
    ]) {
      expect(
        replyOf(askApply(kv, "edge-7", [trusting("edge-7")], body)).status
      ).toBe(400);
    }

    expect(
      replyOf(askApply(kv, "edge-7", [trusting("edge-7")], null)).status
    ).toBe(413);
  });

  test("an apply passes the same admission as an update", () => {
    const kv = memoryKv();
    const trusted = [trusting("edge-7")];
    expect(replyOf(askApply(kv, "edge-7", trusted, CHOICE, {})).status).toBe(
      401
    );
    expect(
      replyOf(
        askApply(kv, "edge-7", trusted, CHOICE, {
          cookie: SESSION,
          origin: "https://example.com",
          host: "hub.example.net",
        })
      ).status
    ).toBe(403);
    expect(replyOf(askApply(kv, "edge-9", trusted, CHOICE)).status).toBe(404);
    expect(
      replyOf(askApply(kv, "edge-7", [reported("edge-7")], CHOICE)).status
    ).toBe(409);
  });

  test("a spoke too old to know apply gives the page 409 saying so", async () => {
    const kv = memoryKv();
    const calls = new Calls();

    const edge7 = spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : {
            id: down.id,
            status: 400,
            body: JSON.stringify({ error: "this spoke does not do that" }),
          }
    );

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(askApply(kv, "edge-7", [trusting("edge-7")], CHOICE)),
      () => NOW
    );

    expect(r.status).toBe(409);
    expect(bodyOf(Schema.Unknown, r)).toEqual({
      error: "edge-7 runs an older devbox. Update it, then try again.",
    });
  });

  test("a spoke already running devbox up gives the page 409 in the hub's words, through the relay", async () => {
    const kv = memoryKv();
    const calls = new Calls();

    const edge7 = spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : {
            id: down.id,
            status: 409,
            body: JSON.stringify({
              error: "devbox up is already running here",
            }),
          }
    );

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(askApply(kv, "edge-7", [trusting("edge-7")], CHOICE)),
      () => NOW
    );

    expect(r.status).toBe(409);
    expect(bodyOf(Schema.Unknown, r)).toEqual({
      error:
        "edge-7 is already running something this hub asked for. Activity on its page shows how that run goes.",
    });
  });

  test("a method the path does not take is told which it does", () => {
    const kv = memoryKv();

    const r = replyOf(
      route(
        request("GET", "/api/machines/edge-7/update", { cookie: SESSION }),
        hubWith(kv, [trusting("edge-7")], NOW, SIGNER)
      )
    );

    expect(r.status).toBe(405);
    expect(r.headers.allow).toBe("POST");
  });
});

describe("the hub's key", () => {
  test("is the public half of HUB_KEY in the snapshot, and tells which machines trust it", () => {
    const kv = memoryKv();

    const snapshot = bodyOf(
      Schema.Struct({
        key: Schema.NullOr(Schema.String),
        machines: Schema.Array(
          Schema.Struct({
            name: Schema.String,
            spoke: Schema.NullOr(Schema.String),
          })
        ),
      }),
      replyOf(
        route(
          request("GET", "/api/machines", { cookie: SESSION }),
          hubWith(kv, [trusting("edge-7"), reported("edge-8")], NOW, SIGNER)
        )
      )
    );

    expect(snapshot.key).toBe(SIGNER.key);
    expect(snapshot.key?.startsWith("-")).toBe(true);
    expect(snapshot.machines).toEqual([
      { name: "edge-7", spoke: "trusted" },
      { name: "edge-8", spoke: "untrusted" },
    ]);
  });

  test("without HUB_KEY, an action answers 503 naming the secret, and the key is null", () => {
    const kv = memoryKv();
    const r = replyOf(askUpdate(kv, "edge-7", [trusting("edge-7")], null));

    expect(r.status).toBe(503);
    expect(String(r.body)).toContain("HUB_KEY");
    expect(served(kv, [trusting("edge-7")], NOW).key).toBeNull();
  });

  test("a HUB_KEY that holds no Ed25519 private key counts as none", () => {
    expect(signerOf(undefined)).toEqual(Option.none());
    expect(signerOf("")).toEqual(Option.none());
    expect(signerOf("made-up-not-a-pem")).toEqual(Option.none());
    expect(signerOf(PEM)).toEqual(Option.some(SIGNER));
  });
});

describe("the hub's private key", () => {
  const spies = (["log", "info", "warn", "error", "debug"] as const).map(
    (level) => spyOn(console, level)
  );

  afterAll(() => {
    for (const spy of spies) {
      spy.mockRestore();
    }
  });

  test("appears in no reply, no frame and no log line", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const edge7 = spokeLine(calls);
    const attachments = [trusting("edge-7")];
    const cookie = SESSION;

    const replies = await Promise.all(
      (
        [
          ["GET", "/api/machines"],
          ["POST", "/api/machines/edge-7/pair"],
          ["POST", "/api/machines/edge-7/tunnel"],
          ["POST", "/api/machines/edge-9/update"],
          ["PUT", "/api/cloudflare"],
          ["POST", "/api/nothing"],
        ] as const
      ).map(async ([method, url]) => {
        const routed = route(
          request(method, url, { cookie }),
          hubWith(kv, attachments, NOW, SIGNER)
        );

        return JSON.stringify(
          "relay" in routed
            ? await relay(
                calls,
                () => [edge7.line],
                routed.relay,
                () => NOW
              )
            : routed
        );
      })
    );

    const everything = [
      ...replies,
      ...edge7.down.map((d) => JSON.stringify(d)),
      ...spies.flatMap((spy) => spy.mock.calls.flat().map(String)),
    ].join("\n");

    expect(replies).toHaveLength(6);
    expect(everything).toContain(SIGNER.key);
    expect(everything).not.toContain(PEM_BODY);
    expect(everything).not.toContain(PEM_BODY.slice(-40));
    expect(everything).not.toContain(
      String(SIGNER.privateKey.export({ format: "jwk" }).d)
    );
  });
});

const askInstall = (kv: Kv, body: string, on = "edge-7") =>
  route(
    request("POST", `/api/machines/${on}/install`, { cookie: SESSION }, body),
    hubWith(kv, [trusting("edge-7")], NOW, SIGNER)
  );

describe("an install from the hub on Cloudflare", () => {
  const RUN = "20261130T120030000Z-a1b2c3";

  const INSTALL = JSON.stringify({
    name: "edge-8",
    user: "pun",
    host: "edge-8.example.com",
    port: 22,
    jump: null,
    agents: ["claude"],
    apps: [],
    tools: ["node"],
  });

  const installing = (calls: Calls) =>
    spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : {
            id: down.id,
            status: 202,
            body: JSON.stringify({ asked: true, run: RUN }),
          }
    );

  test("goes down signed with a one-time code the hub made for the new machine, which the page never sees", async () => {
    const kv = memoryKv();
    const calls = new Calls();
    const edge7 = installing(calls);

    const r = await relay(
      calls,
      () => [edge7.line],
      joining(relayedFrom(askInstall(kv, INSTALL)), kv, NOW),
      () => NOW
    );

    expect(r.status).toBe(202);
    expect(bodyOf(Schema.Unknown, r)).toEqual({ run: RUN });

    const [, signed] = edge7.down;

    if (signed?.ask !== "do") {
      throw new Error("the hub sent no signed request");
    }

    const sent = readJson(
      Schema.Struct({ do: Schema.String, join: Schema.String }),
      signed.body
    );

    expect(JSON.parse(signed.body)).toEqual({
      at: new Date(NOW).toISOString(),
      nonce: NONCE,
      do: "install",
      name: "edge-8",
      user: "pun",
      host: "edge-8.example.com",
      port: "22",
      agents: "claude",
      apps: "none",
      tools: "node",
      join: sent.join,
    });
    expect(String(r.body)).not.toContain(sent.join);

    const taken = replyOf(
      route(
        request(
          "POST",
          "/api/enroll/take",
          {},
          JSON.stringify({ code: sent.join })
        ),
        hubWith(kv, [], NOW + MINUTE)
      )
    );

    expect(bodyOf(Joined, taken).name).toBe("edge-8");
  });

  test("a host or user with a shell word or an ssh option is 400, and no code is made", () => {
    const kv = memoryKv();

    for (const bad of [
      { host: "-oProxyCommand=sh" },
      { host: "edge-8;id" },
      { user: "root;id" },
      { jump: "-oProxyCommand=sh" },
      { port: 0 },
      { extra: true },
    ]) {
      expect(
        replyOf(
          askInstall(kv, JSON.stringify({ ...JSON.parse(INSTALL), ...bad }))
        ).status
      ).toBe(400);
    }

    expect(kv.list("code:")).toEqual([]);
  });

  test("a log read goes down signed with the run and the byte, and its lines come back, as a Board read does with nothing else", async () => {
    const kv = memoryKv();
    const calls = new Calls();

    const chunk = {
      from: 120,
      next: 180,
      lines: ["✔ T3 Code answers on edge-8"],
      live: "downloading bun 40%",
      more: false,
      status: "running",
      endedAt: null,
      code: null,
    };

    const edge7 = spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : { id: down.id, status: 200, body: JSON.stringify(chunk) }
    );

    const asked = route(
      request("GET", `/api/machines/edge-7/log?run=${RUN}&from=120`, {
        cookie: SESSION,
      }),
      hubWith(kv, [trusting("edge-7")], NOW, SIGNER)
    );

    const r = await relay(
      calls,
      () => [edge7.line],
      relayedFrom(asked),
      () => NOW
    );

    expect(r.status).toBe(200);
    expect(bodyOf(Schema.Unknown, r)).toEqual(chunk);

    const [, signed] = edge7.down;
    expect(signed?.ask === "do" ? JSON.parse(signed.body) : null).toMatchObject(
      { do: "log", run: RUN, from: "120" }
    );

    const board = { v: 1, board: "off" };

    const boarded = spokeLine(calls, (down) =>
      down.ask === "challenge"
        ? { id: down.id, nonce: NONCE }
        : { id: down.id, status: 200, body: JSON.stringify(board) }
    );

    const boardReply = await relay(
      calls,
      () => [boarded.line],
      relayedFrom(
        route(
          request("GET", "/api/machines/edge-7/board", {
            cookie: SESSION,
          }),
          hubWith(kv, [trusting("edge-7")], NOW, SIGNER)
        )
      ),
      () => NOW
    );

    expect(boardReply.status).toBe(200);
    expect(bodyOf(Schema.Unknown, boardReply)).toEqual(board);

    const [, boardSigned] = boarded.down;
    expect(
      boardSigned?.ask === "do" ? JSON.parse(boardSigned.body) : null
    ).toMatchObject({ do: "board" });

    for (const query of ["", "?run=../x&from=0", `?run=${RUN}&from=-1`]) {
      expect(
        replyOf(
          route(
            request("GET", `/api/machines/edge-7/log${query}`, {
              cookie: SESSION,
            }),
            hubWith(kv, [trusting("edge-7")], NOW, SIGNER)
          )
        ).status
      ).toBe(400);
    }
  });
});

describe("a search of skills.sh through the hub on Cloudflare", () => {
  const SEARCH = "https://skills.sh/api/search?q=turborepo&limit=20";

  const searchOn = async (headers: HubRequest["headers"]) => {
    const m = makeMachine();
    m.pages.set(
      SEARCH,
      JSON.stringify({
        skills: [
          {
            source: "vercel/turborepo",
            skillId: "turborepo",
            installs: 96_303,
          },
        ],
      })
    );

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

    const answered = await Effect.runPromise(
      answerRequest(
        request("GET", "/api/skills?q=turborepo", headers),
        edge
      ).pipe(Effect.provide(Layer.succeed(Http, m.http)))
    );

    if ("accept" in answered) {
      throw new Error("a search opened a socket");
    }

    return { answered, fetches: m.fetches };
  };

  test("answers what skills.sh found as refs", async () => {
    const { answered, fetches } = await searchOn({ cookie: SESSION });

    const headers: Readonly<Record<string, string>> = answered.headers;

    expect(answered.status).toBe(200);
    expect(headers["content-type"]).toBe("application/json; charset=utf-8");
    expect(JSON.parse(String(answered.body))).toEqual({
      skills: [{ ref: "vercel/turborepo@turborepo", installs: 96_303 }],
    });
    expect(fetches).toEqual([SEARCH]);
  });

  test("needs a login, and asks skills.sh nothing without one", async () => {
    const { answered, fetches } = await searchOn({});

    expect(answered.status).toBe(401);
    expect(fetches).toEqual([]);
  });
});

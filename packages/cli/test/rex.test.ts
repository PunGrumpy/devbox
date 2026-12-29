import { describe, expect, expectTypeOf, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { fleetSnapshot, Report } from "@devbox/machine/fleet.ts";
import { Host } from "@devbox/machine/host.ts";
import { Http } from "@devbox/machine/http.ts";
import { MOST_BLOCKS, rexAt, rexHere } from "@devbox/machine/rex-client.ts";
import type { BlockRead, RexCall } from "@devbox/machine/rex-client.ts";
import { Rex } from "@devbox/machine/vitals.ts";
import { ConfigProvider, DateTime, Effect, Fiber, Layer, Schema } from "effect";
import { TestClock } from "effect/testing";

import { freePort } from "../src/machine/proxy.ts";
import { makeMachine, ok } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { fakeRex, RECONNECT_TOKEN, serveRex } from "./support/rex.ts";
import type { FakeBlock, FakeRex } from "./support/rex.ts";
import { devbox, poll, runWith, start } from "./support/run.ts";

const SECRET = "made-up-secret-token-0123";

const controlAt = (dns: string) => `wss://${dns}/api/control`;

const LOCAL_SOCKET = "ws+unix:///run/user/1000/rex/server.sock:/api/control";

const claude: FakeBlock = {
  id: "block:2",
  foreground: {
    pid: 4200,
    name: "claude",
    path: "/home/agent/.local/bin/claude",
    argv0: `claude --api-key ${SECRET}`,
    script: `/home/agent/${SECRET}/cli.js`,
    cwd: `/home/agent/${SECRET}`,
  },
  records: [
    {
      state: "blocked",
      kind: "permission",
      app: "claude",
      title: SECRET,
      msg: Buffer.from(`run deploy --token ${SECRET}`).toString("base64"),
      updated_at: "2026-11-30T09:00:00Z",
      owner: { pid: 4200, name: "claude" },
    },
  ],
};

const work = () =>
  fakeRex({
    httpsUrl: "https://edge-7-rex.tail1234.ts.net",
    sessions: [
      {
        id: "session:1",
        label: "work",
        blocks: [
          { id: "block:1" },
          claude,
          { id: "block:3", creator: "com.superlogical.tunnel" },
        ],
      },
      { id: "session:2", label: "", blocks: [] },
    ],
  });

const WORK: Rex = {
  version: "0.1.0-preview.25",
  startedAt: "2026-11-30T08:15:00.123Z",
  sessions: [
    {
      id: "session:1",
      label: "work",
      programs: [
        { block: "block:1", name: "zsh", status: null, app: null },
        { block: "block:2", name: "claude", status: "blocked", app: "claude" },
      ],
    },
    { id: "session:2", label: "", programs: [] },
  ],
  address: "https://edge-7-rex.tail1234.ts.net",
  dnsName: "edge-7-rex.tail1234.ts.net",
};

const reading = async (m: FakeMachine, dns: string) => {
  const { value } = await runWith(m, rexAt(dns));

  return value;
};

const withRex = (rex: Record<string, FakeRex>) => {
  const m = makeMachine();
  m.rexServers = new Map(Object.entries(rex));

  return m;
};

const READS = [
  "server.version",
  "server.status",
  "session.list",
  "session.attach_all",
  "session.list_blocks",
  "block.method process",
  "block.method program_status",
];

const METHODS = [
  "server.version",
  "server.status",
  "session.list",
  "session.attach_all",
  "session.list_blocks",
  "block.method",
] as const;

const BLOCK_READS = ["process", "program_status"] as const;

const blocks = (session: number) =>
  Array.from({ length: 12 }, (_, i) => ({ id: `block:${session}-${i}` }));

const said = (state: string) => ({
  state,
  updated_at: "2026-11-30T09:00:00Z",
});

const tailnetOf = (name: string, ip: string) => ({
  ip,
  dns: `${name}.tail1234.ts.net`,
  os: "linux",
  online: true,
  lastSeen: null,
});

const socketsAsked = async (env: Record<string, string>) => {
  const m = makeMachine();
  await runWith(
    m,
    rexHere("/home/agent").pipe(
      Effect.provide(ConfigProvider.layer(ConfigProvider.fromEnv({ env })))
    )
  );

  return m.sockets.map((s) => s.url);
};

const readOver = async (env: Record<string, string>) =>
  await Effect.runPromise(
    rexHere("/home/agent").pipe(
      Effect.provide(
        Layer.mergeAll(
          Http.layer,
          Layer.succeed(Host, makeMachine().host),
          ConfigProvider.layer(ConfigProvider.fromEnv({ env }))
        )
      )
    )
  );

const HTTPS = "https://edge-7-rex.tail1234.ts.net";

const dnsNameFrom = async (rex: FakeRex) => {
  const read = await reading(
    withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: rex }),
    "edge-7-rex.tail1234.ts.net"
  );

  return read?.dnsName;
};

describe("reading a Rex server", () => {
  test("gives its version, start, sessions, what each terminal runs, and where to reach it", async () => {
    const rex = work();

    const m = withRex({
      [controlAt("edge-7-rex.tail1234.ts.net")]: rex,
    });

    expect(await reading(m, "edge-7-rex.tail1234.ts.net")).toEqual(WORK);
    expect(m.sockets.map((s) => s.closed)).toEqual([true]);
  });

  test("names the tailnet name Rex gives, else the host of its HTTPS address, else none", async () => {
    expect(
      await dnsNameFrom(
        fakeRex({ httpsUrl: HTTPS, dnsName: "Edge-7-Rex.tail1234.ts.net." })
      )
    ).toBe("edge-7-rex.tail1234.ts.net");
    expect(await dnsNameFrom(fakeRex({ httpsUrl: HTTPS, dnsName: null }))).toBe(
      "edge-7-rex.tail1234.ts.net"
    );
    expect(await dnsNameFrom(fakeRex({ dnsName: null }))).toBeNull();
  });

  test("skips every message whose type it does not know, before and after the welcome", async () => {
    const rex = work();
    const m = withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: rex });

    expect(await reading(m, "edge-7-rex.tail1234.ts.net")).toEqual(WORK);
    expect(rex.heard.length).toBeGreaterThan(0);
  });

  test("asks only the reads on its list, and the two terminal reads through block.method", async () => {
    const rex = work();
    const m = withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: rex });

    await reading(m, "edge-7-rex.tail1234.ts.net");

    expect(new Set(rex.heard)).toEqual(new Set(READS));
    expect(
      m.sockets[0]?.sent.map(
        (text) => readJson(Schema.Struct({ type: Schema.String }), text).type
      )
    ).toEqual(["hello", ...rex.heard.map(() => "request")]);
  });

  test("the type of a call names only those reads", () => {
    expectTypeOf<RexCall["method"]>().toEqualTypeOf<(typeof METHODS)[number]>();
    expectTypeOf<BlockRead>().toEqualTypeOf<(typeof BLOCK_READS)[number]>();
    expectTypeOf<
      Extract<RexCall, { method: "block.method" }>["payload"]["method"]
    >().toEqualTypeOf<BlockRead>();
    expectTypeOf<
      Extract<RexCall, { method: "session.attach_all" }>["payload"]
    >().toEqualTypeOf<{ readonly event_scope: "session" }>();
  });

  test("keeps only a program's block, file name, status and app, never its arguments, folder or message", async () => {
    const m = withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: work() });
    const rex = await reading(m, "edge-7-rex.tail1234.ts.net");

    expect(rex?.sessions[0]?.programs[1]).toEqual({
      block: "block:2",
      name: "claude",
      status: "blocked",
      app: "claude",
    });
    expect(JSON.stringify(rex)).not.toContain(SECRET);
    expect(JSON.stringify(rex)).not.toContain("someone@example.com");
  });

  test("reads at most 20 terminals however many there are", async () => {
    const rex = fakeRex({
      sessions: [1, 2, 3].map((n) => ({
        id: `session:${n}`,
        label: `s${n}`,
        blocks: blocks(n),
      })),
    });

    const m = withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: rex });
    const read = await reading(m, "edge-7-rex.tail1234.ts.net");

    expect(read?.sessions.map((s) => s.programs.length)).toEqual([12, 8, 0]);
    expect(rex.heard.filter((h) => h === "block.method process")).toHaveLength(
      MOST_BLOCKS
    );
  });

  test("names a failed program failed, and a state it does not know idle", async () => {
    const rex = fakeRex({
      sessions: [
        {
          id: "session:1",
          label: "work",
          blocks: [
            { id: "block:1", records: [said("error")] },
            { id: "block:2", records: [said("dreaming")] },
          ],
        },
      ],
    });

    const m = withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: rex });
    const read = await reading(m, "edge-7-rex.tail1234.ts.net");

    expect(read?.sessions[0]?.programs.map((p) => p.status)).toEqual([
      "failed",
      "idle",
    ]);
  });

  test("keeps a program whose pid it cannot read", async () => {
    const rex = fakeRex({
      sessions: [
        {
          id: "session:1",
          label: "work",
          blocks: [{ id: "block:1", foreground: { pid: "p-1", name: "vim" } }],
        },
      ],
    });

    const read = await reading(
      withRex({ [controlAt("edge-7-rex.tail1234.ts.net")]: rex }),
      "edge-7-rex.tail1234.ts.net"
    );

    expect(read?.sessions[0]?.programs.map(({ name }) => name)).toEqual([
      "vim",
    ]);
  });

  test("a Rex that refuses this machine gives nothing", async () => {
    const m = withRex({
      [controlAt("edge-7-rex.tail1234.ts.net")]: fakeRex({ refuse: 403 }),
    });

    expect(await reading(m, "edge-7-rex.tail1234.ts.net")).toBeNull();
  });

  test("a Rex that never says welcome gives nothing, and is let go", async () => {
    const m = withRex({
      [controlAt("edge-7-rex.tail1234.ts.net")]: fakeRex({ silent: true }),
    });

    const { value } = await runWith(
      m,
      Effect.gen(function* () {
        const read = yield* Effect.forkChild(
          rexAt("edge-7-rex.tail1234.ts.net")
        );

        yield* TestClock.adjust(3000);

        return yield* Fiber.join(read);
      }).pipe(Effect.provide(TestClock.layer()))
    );

    expect(value).toBeNull();
    expect(m.sockets[0]?.closed).toBe(true);
  });

  test("a Rex that does not answer at all gives nothing", async () => {
    expect(
      await reading(makeMachine(), "edge-7-rex.tail1234.ts.net")
    ).toBeNull();
  });
});

const node = (name: string, ip: string) => ({
  HostName: name,
  DNSName: `${name}.tail1234.ts.net.`,
  TailscaleIPs: [ip],
  OS: "linux",
  Online: true,
});

const tailnetWith = (rex: Record<string, FakeRex>, ...peers: string[]) => {
  const m = withRex(rex);
  m.binaries.add("tailscale");
  m.respond = (argv) =>
    argv[0] === "tailscale"
      ? ok(
          JSON.stringify({
            Self: node("edge-7", "100.64.0.21"),
            Peer: Object.fromEntries(
              peers.map((name, i) => [
                `k${i}`,
                node(name, `100.64.0.${30 + i}`),
              ])
            ),
          })
        )
      : undefined;

  return m;
};

const Listed = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({ name: Schema.String, rex: Schema.NullOr(Rex) })
  ),
});

const listed = async (m: FakeMachine) => {
  const r = await devbox({ HOME: m.home }, ["machines", "--json"], {
    machine: m,
  });

  expect(r.code).toBe(0);

  return { ...r, machines: readJson(Listed, r.out).machines };
};

describe("Rex devices on the tailnet", () => {
  test("a Rex device named after a machine is that machine's Rex, not a machine of its own", async () => {
    const m = tailnetWith(
      { [controlAt("edge-7-rex.tail1234.ts.net")]: work() },
      "edge-7-rex",
      "edge-8"
    );

    const { machines } = await listed(m);

    expect(machines).toEqual([
      { name: "edge-7", rex: WORK },
      { name: "edge-8", rex: null },
    ]);
  });

  test("a Rex device named after no machine stays listed, with its Rex", async () => {
    const m = tailnetWith(
      { [controlAt("edge-9-rex.tail1234.ts.net")]: work() },
      "edge-9-rex"
    );

    const { machines } = await listed(m);

    expect(machines.map((x) => [x.name, x.rex?.version ?? null])).toEqual([
      ["edge-7", null],
      ["edge-9-rex", "0.1.0-preview.25"],
    ]);
    expect(machines[1]?.rex?.address).toBe(
      "https://edge-9-rex.tail1234.ts.net"
    );
  });

  test("what a machine's spoke says of its Rex wins over its Rex device", async () => {
    const m = tailnetWith(
      { [controlAt("edge-8-rex.tail1234.ts.net")]: work() },
      "edge-8",
      "edge-8-rex"
    );

    const spoken: Rex = { ...WORK, version: "0.1.0-preview.26", sessions: [] };
    m.pages.set(
      "http://100.64.0.30:3782/api/spoke",
      JSON.stringify({
        kind: "computer",
        vitals: m.vitals,
        trusts: [],
        rex: spoken,
      })
    );

    const { machines } = await listed(m);

    expect(machines.find((x) => x.name === "edge-8")?.rex).toEqual(spoken);
    expect(machines.map((x) => x.name)).toEqual(["edge-7", "edge-8"]);
  });

  test("never prints Rex's reconnect token", async () => {
    const m = tailnetWith(
      { [controlAt("edge-7-rex.tail1234.ts.net")]: work() },
      "edge-7-rex"
    );

    const { out, err } = await listed(m);

    expect(out).not.toContain(RECONNECT_TOKEN);
    expect(err).not.toContain(RECONNECT_TOKEN);
  });

  test("on the Worker, a Rex device in a roster folds into its machine, whose Rex comes from its spoke", () => {
    const report = Schema.decodeUnknownSync(Report)(
      JSON.stringify({
        name: "edge-7",
        kind: "computer",
        vitals: {
          load: 0,
          memory: { used: 1, total: 2 },
          disk: { used: 1, total: 2 },
        },
        trusts: [],
        rex: WORK,
        t3: null,
        platform: "linux",
        links: [],
        tailnet: {
          self: tailnetOf("edge-7", "100.64.0.21"),
          peers: [
            { name: "edge-7-rex", ...tailnetOf("edge-7-rex", "100.64.0.40") },
          ],
        },
      })
    );

    const now = DateTime.makeUnsafe("2026-11-30T12:00:00.000Z");
    const snapshot = fleetSnapshot([{ report, receivedAt: now }], now);

    expect(snapshot.machines.map((x) => [x.name, x.rex])).toEqual([
      ["edge-7", WORK],
    ]);
  });
});

describe("the spoke and this machine's Rex", () => {
  test("the spoke reads its Rex over the local socket and answers with it", async () => {
    const m = withRex({ [LOCAL_SOCKET]: work() });
    const port = await Effect.runPromise(freePort);

    const spoke = start(
      { HOME: m.home, XDG_RUNTIME_DIR: "/run/user/1000" },
      ["spoke", "--port", String(port)],
      { machine: m }
    );

    try {
      await poll(
        () => (spoke.err().includes("spoke:") ? true : undefined),
        100,
        20
      );
      const response = await fetch(`http://127.0.0.1:${port}/api/spoke`);

      const answered = readJson(
        Schema.Struct({ rex: Schema.NullOr(Rex) }),
        await response.text()
      );

      expect(answered.rex).toEqual(WORK);
      expect(spoke.err()).not.toContain(RECONNECT_TOKEN);
    } finally {
      await spoke.stop();
    }
  });

  test("looks where Rex puts its socket: REX_RUNTIME_DIR, else the runtime folder, else the state folder", async () => {
    expect(await socketsAsked({ REX_RUNTIME_DIR: "/srv/rex" })).toEqual([
      "ws+unix:///srv/rex/server.sock:/api/control",
    ]);
    expect(await socketsAsked({ XDG_RUNTIME_DIR: "/run/user/1000" })).toEqual([
      LOCAL_SOCKET,
      "ws+unix:///home/agent/.local/state/rex/run/server.sock:/api/control",
    ]);
    expect(await socketsAsked({ XDG_STATE_HOME: "/var/state" })).toEqual([
      LOCAL_SOCKET,
      "ws+unix:///var/state/rex/run/server.sock:/api/control",
    ]);
  });

  test("over a real unix socket, with the Rex subprotocol", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "devbox-rex-"));
    const rex = work();
    const server = serveRex(path.join(dir, "server.sock"), rex);

    try {
      expect(await readOver({ REX_RUNTIME_DIR: dir })).toEqual({
        rex: WORK,
        blocks: new Map([
          [4100, "block:1"],
          [4200, "block:2"],
        ]),
      });
      expect(new Set(rex.heard)).toEqual(new Set(READS));
    } finally {
      await server.stop(true);
    }

    const other = mkdtempSync(path.join(tmpdir(), "devbox-rex-"));
    const refused = fakeRex({ refuse: 403 });
    const refusing = serveRex(path.join(other, "server.sock"), refused);

    try {
      expect(await readOver({ REX_RUNTIME_DIR: other })).toBeNull();
      expect(refused.heard).toEqual([]);
    } finally {
      await refusing.stop(true);
    }
  });
});

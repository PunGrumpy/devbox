import { describe, expect, test } from "bun:test";
import { createHash, generateKeyPairSync } from "node:crypto";
import type { KeyObject } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import { Report } from "@devbox/machine/fleet.ts";
import {
  fingerprint,
  KEY_HEADER,
  publicKeyOf,
  ROOT_OPS,
  SIGNATURE_HEADER,
  signRequest,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import { HostFrame, Up } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import packageJson from "../../daemon/package.json" with { type: "json" };
import { connectAgent, halfLine, HELLO } from "./support/agent.ts";
import { containing, holding } from "./support/connections.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine, FakeSocket } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { PASSWD, writeProcesses, writeRoot } from "./support/proc.ts";
import { devboxd, poll, startDevboxd } from "./support/run.ts";

const HUB = "https://hub.example.com";
const JOIN_TOKEN = "made-up-join-token-0123456789";
const KEY = publicKeyOf(dashedHubKey());

const SETTINGS = {
  hubUrl: `${HUB}/`,
  trust: [KEY],
  workspace: null,
  ops: [],
};

interface Dirs {
  readonly etc: string;
  readonly state: string;
  readonly runtime: string;
}

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("base64url");

const dirsOf = (m: FakeMachine) =>
  ({
    etc: path.join(m.base, "etc", "devbox"),
    state: path.join(m.base, "var", "lib", "devbox"),
    runtime: path.join(m.base, "run", "devboxd"),
  }) satisfies Dirs;

const argsOf = ({ etc, state, runtime }: Dirs) => [
  "run",
  "--etc",
  etc,
  "--state",
  state,
  "--runtime",
  runtime,
];

const settle = (
  m: FakeMachine,
  settings: string | null,
  token: string | null = JOIN_TOKEN
) => {
  const dirs = dirsOf(m);
  mkdirSync(dirs.etc, { recursive: true });
  mkdirSync(dirs.state, { recursive: true });

  if (settings !== null) {
    writeFileSync(path.join(dirs.etc, "daemon.json"), settings);
  }

  if (token !== null) {
    writeFileSync(path.join(dirs.state, "hub-join"), `${token}\n`, {
      mode: 0o600,
    });
  }

  return dirs;
};

const ROOT_DISK = { total: 100_000_000_000, used: 61_000_000_000 };

const dialedMachine = (overrides: Partial<FakeMachine> = {}) => {
  const m = makeMachine({ systemd: true, ...overrides });
  writeRoot(m, "etc/passwd", PASSWD);
  writeRoot(m, "proc/mounts", "/dev/vda1 / ext4 rw,relatime 0 0\n");
  writeRoot(
    m,
    "proc/meminfo",
    "SwapTotal:       0 kB\nSwapFree:        0 kB\n"
  );
  writeProcesses(m, 1000, [
    {
      pid: 1,
      name: "systemd",
      uid: 0,
      utime: 812,
      stime: 455,
      start: 12,
      rssKib: 15_724,
    },
  ]);
  m.disks.set("/", ROOT_DISK);
  m.onDial = (socket) => {
    socket.open();
  };

  return m;
};

const decoded = <A>(schema: Schema.Codec<A, string>, socket: FakeSocket) =>
  socket.sent.flatMap((frame) =>
    Option.toArray(Schema.decodeUnknownOption(schema)(frame))
  );

const running = async (m: FakeMachine, dirs: Dirs) => {
  const daemon = startDevboxd(m, argsOf(dirs));

  const socket = await poll(
    () => {
      const [first] = m.sockets;

      return first !== undefined && first.sent.length >= 2 ? first : undefined;
    },
    100,
    20
  );

  if (socket === undefined) {
    await daemon.stop();
    throw new Error(`devboxd sent no report and host: ${daemon.err()}`);
  }

  return { daemon, socket };
};

describe("devboxd run", () => {
  test("dials the hub with its join token, and sends a report and then the machine's inventory", async () => {
    const m = dialedMachine();
    const dirs = settle(m, JSON.stringify(SETTINGS));
    const { daemon, socket } = await running(m, dirs);

    try {
      expect(socket.url).toBe("wss://hub.example.com/api/spoke");
      expect(socket.headers).toEqual({ authorization: `Bearer ${JOIN_TOKEN}` });
      expect(decoded(Report, socket)).toEqual([
        {
          name: "box-1.example.internal",
          kind: "computer",
          vitals: m.vitals,
          trusts: [fingerprint(KEY)],
          devbox: { version: packageJson.version, commit: null },
          daemon: { version: packageJson.version },
          hubMs: null,
          t3: null,
          links: [],
          platform: null,
          tailnet: null,
        },
      ]);
      expect(m.vitalsAsked).toEqual(["/"]);
      expect(decoded(HostFrame, socket)).toEqual([
        {
          kind: "host",
          host: {
            projects: [],
            databases: [],
            root: false,
            disks: [
              { mount: "/", device: "/dev/vda1", fs: "ext4", ...ROOT_DISK },
            ],
            swap: null,
            processes: [
              {
                pid: 1,
                user: "root",
                name: "systemd",
                cpu: 0,
                memory: 15_724 * 1024,
              },
            ],
            services: [],
            ports: [],
            updates: null,
            ops: [],
            unread: ["ports"],
          },
        },
      ]);
      expect(
        socket.sent.map((frame) =>
          Option.isSome(Schema.decodeUnknownOption(HostFrame)(frame))
            ? "host"
            : "report"
        )
      ).toEqual(["report", "host"]);
      expect(daemon.err()).toContain(`devboxd: reporting to ${HUB}`);
    } finally {
      await daemon.stop();
    }

    expect(`${daemon.out()}${daemon.err()}`).not.toContain(JOIN_TOKEN);
    expect(`${daemon.out()}${daemon.err()}`).not.toContain(KEY);
  });

  test("reports the name daemon.json gives, and says it runs as root when its uid is 0", async () => {
    const m = dialedMachine({ uid: 0 });
    const dirs = settle(m, JSON.stringify({ ...SETTINGS, name: "edge-7" }));
    const { daemon, socket } = await running(m, dirs);

    try {
      expect(decoded(Report, socket)[0]?.name).toBe("edge-7");
      expect(decoded(HostFrame, socket)[0]?.host.root).toBe(true);
    } finally {
      await daemon.stop();
    }
  });

  test("hands the hub a nonce, and answers a request with no signature 401, running nothing", async () => {
    const m = dialedMachine();
    const dirs = settle(m, JSON.stringify(SETTINGS));
    const { daemon, socket } = await running(m, dirs);

    try {
      socket.frame(JSON.stringify({ id: "c-1", ask: "challenge" }));
      socket.frame(
        JSON.stringify({
          id: "d-1",
          ask: "do",
          body: '{"do":"restart-unit","unit":"nginx.service"}',
          key: fingerprint(KEY),
          signature: "",
        })
      );

      const answers = await poll(
        () => {
          const ups = decoded(Schema.fromJsonString(Up), socket);

          return ups.length === 2 ? ups : undefined;
        },
        100,
        20
      );

      const [challenged, refused] = answers ?? [];

      expect(challenged).toMatchObject({ id: "c-1" });
      expect(challenged !== undefined && "nonce" in challenged).toBe(true);
      expect(refused).toEqual({
        id: "d-1",
        status: 401,
        body: JSON.stringify({ error: "the request is not signed" }),
      });
      expect(m.calls.filter((argv) => argv.includes("restart"))).toEqual([]);
    } finally {
      await daemon.stop();
    }
  });
});

const machineWithDocker = () => {
  const m = dialedMachine();
  holding(m, [{ pid: 1, namespace: "machine" }]);
  containing(m, {});

  return m;
};

describe("devboxd run and this machine's connections", () => {
  const LOOKS = "docker ps --all --quiet --no-trunc --filter name=devbox-";

  const looksOn = (m: FakeMachine) =>
    m.calls.filter((argv) => argv.join(" ") === LOOKS).length;

  test("looks at them where daemon.json allows connections", async () => {
    const m = machineWithDocker();

    const dirs = settle(
      m,
      JSON.stringify({ ...SETTINGS, ops: ["connections"] })
    );

    const { daemon } = await running(m, dirs);

    try {
      expect(await poll(() => looksOn(m) || undefined, 100, 20)).toBe(1);
    } finally {
      await daemon.stop();
    }
  });

  test("never looks where it does not, as in a file written before there were any", async () => {
    const m = machineWithDocker();
    const ops = ROOT_OPS.filter((op) => op !== "connections");
    const dirs = settle(m, JSON.stringify({ ...SETTINGS, ops }));
    const { daemon, socket } = await running(m, dirs);

    try {
      expect(decoded(HostFrame, socket)[0]?.host.ops).toEqual(ops);
      expect(looksOn(m)).toBe(0);
    } finally {
      await daemon.stop();
    }
  });
});

describe("devboxd run with a workspace in daemon.json", () => {
  const ENROLLED_BEFORE_WORKSPACES = `${JSON.stringify(
    {
      hubUrl: HUB,
      trust: [KEY],
      workspace: null,
      ops: ["journal"],
      name: "edge-7",
    },
    null,
    2
  )}\n`;

  const cases = [
    {
      name: "the file an enroll from before workspaces wrote",
      settings: ENROLLED_BEFORE_WORKSPACES,
    },
    ...["dev", "root", "_build-2", `d${"e".repeat(31)}`].map((user) => ({
      name: `a workspace user named ${user}`,
      settings: JSON.stringify({ ...SETTINGS, workspace: { user } }),
    })),
  ];

  for (const c of cases) {
    test(`with ${c.name} runs and reports`, async () => {
      const m = dialedMachine();
      const dirs = settle(m, c.settings);
      const { daemon, socket } = await running(m, dirs);

      try {
        expect(decoded(Report, socket)).toHaveLength(1);
        expect(decoded(HostFrame, socket)).toHaveLength(1);
      } finally {
        await daemon.stop();
      }
    });
  }

  test("with workspace requests allowed in ops runs, and lists them among the ops it reports", async () => {
    const m = dialedMachine({ uid: 0 });

    const dirs = settle(
      m,
      JSON.stringify({
        ...SETTINGS,
        workspace: { user: "dev" },
        ops: ["journal", WORKSPACE_ENTRY],
      })
    );

    const { daemon, socket } = await running(m, dirs);

    try {
      expect(decoded(Report, socket)).toHaveLength(1);
      expect(decoded(HostFrame, socket)[0]?.host.ops).toEqual([
        "journal",
        WORKSPACE_ENTRY,
      ]);
    } finally {
      await daemon.stop();
    }

    expect(`${daemon.out()}${daemon.err()}`).not.toContain("allows none of");
  });
});

const USER = "edge";

const runtimeOf = (m: FakeMachine) => {
  const runtime = path.join(m.base, "run", "devboxd");
  mkdirSync(runtime, { recursive: true });

  return runtime;
};

const signedDown = async (socket: FakeSocket, key: KeyObject, id: string) => {
  const challenge = `c-${id}`;
  socket.frame(JSON.stringify({ id: challenge, ask: "challenge" }));

  const nonce = await poll(
    () =>
      decoded(Schema.fromJsonString(Up), socket).flatMap((up) =>
        up.id === challenge && "nonce" in up ? [up.nonce] : []
      )[0],
    100,
    20
  );

  const signed = signRequest(key, new Date(), nonce ?? "", "leave");

  socket.frame(
    JSON.stringify({
      id,
      ask: "do",
      body: signed.body,
      key: signed.headers[KEY_HEADER],
      signature: signed.headers[SIGNATURE_HEADER],
    })
  );

  return await poll(
    () =>
      decoded(Schema.fromJsonString(Up), socket).flatMap((up) =>
        up.id === id && "status" in up ? [up] : []
      )[0],
    100,
    20
  );
};

describe("devboxd run carrying a workspace", () => {
  test("writes the file devbox up reads, root's and 0644, and reports the workspace before its agent connects", async () => {
    const m = dialedMachine({ uid: 0 });
    const runtime = runtimeOf(m);

    const dirs = settle(
      m,
      JSON.stringify({ ...SETTINGS, workspace: { user: USER } })
    );

    const { daemon, socket } = await running(m, dirs);
    const file = path.join(dirs.etc, "workspace");

    try {
      expect(readFileSync(file, "utf-8")).toBe(`${USER}\n`);
      expect(statSync(file).mode % 0o1000).toBe(0o644);
      expect(decoded(Report, socket)[0]?.workspace).toEqual({
        user: USER,
        heardAt: null,
        missing: "the workspace agent has not connected since devboxd started",
      });
      expect(decoded(HostFrame, socket)[0]?.host.ops).toEqual([]);
      expect(existsSync(path.join(runtime, "workspace.sock"))).toBe(true);
    } finally {
      await daemon.stop();
    }
  });

  test("without a workspace, removes the file an earlier start wrote, reports none, and binds no socket", async () => {
    const m = dialedMachine({ uid: 0 });
    const runtime = runtimeOf(m);
    const dirs = settle(m, JSON.stringify(SETTINGS));
    const file = path.join(dirs.etc, "workspace");
    writeFileSync(file, `${USER}\n`);

    const { daemon, socket } = await running(m, dirs);

    try {
      expect(existsSync(file)).toBe(false);
      expect(decoded(Report, socket)[0]).not.toHaveProperty("workspace");
      expect(readdirSync(runtime)).toEqual([]);
    } finally {
      await daemon.stop();
    }
  });

  test("sends the agent's half to the hub whole, in its own frame after the report, and reports again once the agent is heard", async () => {
    const m = dialedMachine({ uid: 0 });
    const runtime = runtimeOf(m);

    const dirs = settle(
      m,
      JSON.stringify({ ...SETTINGS, workspace: { user: USER } })
    );

    const { daemon, socket } = await running(m, dirs);

    const half = halfLine({
      devbox: { version: "0.2.0", commit: "1a2b3c4" },
      fieldFromTheFuture: [1, "two", null],
    });

    const agent = await connectAgent(path.join(runtime, "workspace.sock"));

    try {
      agent.send(HELLO);
      agent.send(half);

      const reported = await poll(
        () => {
          const reports = decoded(Report, socket);

          return reports.at(-1)?.workspace?.missing === null &&
            socket.sent.includes(half)
            ? reports.at(-1)
            : undefined;
        },
        100,
        20
      );

      const halfAt = socket.sent.indexOf(half);

      const firstReport = socket.sent.findIndex((frame) =>
        Option.isSome(Schema.decodeUnknownOption(Report)(frame))
      );

      expect(halfAt).toBeGreaterThan(firstReport);
      expect(reported?.workspace?.user).toBe(USER);
      expect(reported?.workspace?.heardAt).not.toBeNull();
    } finally {
      agent.close();
      await daemon.stop();
    }
  });

  test("a leave drops the key that signed it from daemon.json, and the last key's leave deletes the join token", async () => {
    const m = dialedMachine({ uid: 0 });
    const mine = generateKeyPairSync("ed25519").privateKey;
    const other = generateKeyPairSync("ed25519").privateKey;

    const dirs = settle(
      m,
      JSON.stringify({
        ...SETTINGS,
        trust: [publicKeyOf(mine), publicKeyOf(other)],
      })
    );

    const { daemon, socket } = await running(m, dirs);
    const config = path.join(dirs.etc, "daemon.json");
    const token = path.join(dirs.state, "hub-join");

    const TrustOf = Schema.Struct({
      trust: Schema.Array(Schema.String),
      hubUrl: Schema.String,
    });

    try {
      const first = await signedDown(socket, mine, "d-1");

      expect(first).toEqual({
        id: "d-1",
        status: 200,
        body: JSON.stringify({ left: true }),
      });
      expect(readJson(TrustOf, readFileSync(config, "utf-8"))).toEqual({
        hubUrl: SETTINGS.hubUrl,
        trust: [publicKeyOf(other)],
      });
      expect(statSync(config).mode % 0o1000).toBe(0o600);
      expect(existsSync(token)).toBe(true);

      const again = await signedDown(socket, mine, "d-2");

      expect(again?.status).toBe(403);

      const last = await signedDown(socket, other, "d-3");

      expect(last?.status).toBe(200);
      expect(readJson(TrustOf, readFileSync(config, "utf-8")).trust).toEqual(
        []
      );
      expect(existsSync(token)).toBe(false);
    } finally {
      await daemon.stop();
    }
  });
});

describe("a leave that lands after enroll rewrote daemon.json and before it restarted devboxd", () => {
  test("drops its key from the keys the file holds, keeping the one enroll added", async () => {
    const m = dialedMachine({ uid: 0 });
    const mine = generateKeyPairSync("ed25519").privateKey;
    const other = publicKeyOf(generateKeyPairSync("ed25519").privateKey);
    const added = publicKeyOf(generateKeyPairSync("ed25519").privateKey);

    const dirs = settle(
      m,
      JSON.stringify({ ...SETTINGS, trust: [publicKeyOf(mine), other] })
    );

    const { daemon, socket } = await running(m, dirs);
    const config = path.join(dirs.etc, "daemon.json");

    writeFileSync(
      config,
      JSON.stringify({
        ...SETTINGS,
        trust: [publicKeyOf(mine), other, added],
        name: "edge-7",
      })
    );

    try {
      const left = await signedDown(socket, mine, "d-1");

      expect(left?.status).toBe(200);
      expect(
        readJson(
          Schema.Struct({
            trust: Schema.Array(Schema.String),
            name: Schema.String,
          }),
          readFileSync(config, "utf-8")
        )
      ).toEqual({ trust: [other, added], name: "edge-7" });
    } finally {
      await daemon.stop();
    }
  });
});

test("devboxd run, carrying a workspace, says in its runtime directory whether the hub holds its socket", async () => {
  const m = dialedMachine({ uid: 0 });
  const file = path.join(runtimeOf(m), "hub-connected");

  const dirs = settle(
    m,
    JSON.stringify({ ...SETTINGS, workspace: { user: USER } })
  );

  const { daemon, socket } = await running(m, dirs);

  try {
    expect(await poll(() => existsSync(file) || undefined, 100, 20)).toBe(true);
    socket.end({ kind: "closed", code: 1006, reason: "" });
    expect(await poll(() => !existsSync(file) || undefined, 100, 20)).toBe(
      true
    );
  } finally {
    await daemon.stop();
  }
});

test.each([
  ["enroll traded at another hub", "https://other.example.com", JOIN_TOKEN],
  ["its record does not belong to", HUB, "made-up-other-token"],
])(
  "devboxd run never sends a token %s to the hub it reports to",
  async (_, hub, token) => {
    const m = dialedMachine({ uid: 0 });
    const dirs = settle(m, JSON.stringify(SETTINGS));

    writeFileSync(
      path.join(dirs.state, "hub-join-traded"),
      JSON.stringify({
        hub,
        codeSha256: sha256("made-up-code"),
        tokenSha256: sha256(token),
      })
    );

    const daemon = startDevboxd(m, argsOf(dirs));

    try {
      const said = await poll(
        () =>
          daemon.err().includes("no join token") ? daemon.err() : undefined,
        100,
        20
      );

      expect(said).toContain(`cannot report to ${HUB}`);
      expect(m.sockets).toEqual([]);
    } finally {
      await daemon.stop();
    }
  }
);

describe("devboxd run with no join token, as the last key's leave leaves it", () => {
  for (const [what, token] of [
    ["no file", null],
    ["an empty file", ""],
  ] as const) {
    test(`and ${what}: runs on, carries the workspace, says once that it dials no hub, and dials none`, async () => {
      const m = dialedMachine({ uid: 0 });
      const runtime = runtimeOf(m);

      const dirs = settle(
        m,
        JSON.stringify({ ...SETTINGS, trust: [], workspace: { user: USER } }),
        token
      );

      const daemon = startDevboxd(m, argsOf(dirs));

      try {
        const said = await poll(
          () =>
            daemon.err().includes("no join token") ? daemon.err() : undefined,
          100,
          20
        );

        expect(said?.split("no join token")).toHaveLength(2);
        expect(said).toContain(
          `devboxd: no join token in ${dirs.state}/hub-join, so this machine cannot report to ${HUB}`
        );
        expect(said).not.toContain("Error");
        expect(daemon.running()).toBe(true);
        expect(m.sockets).toEqual([]);
        expect(readFileSync(path.join(dirs.etc, "workspace"), "utf-8")).toBe(
          `${USER}\n`
        );
        expect(existsSync(path.join(runtime, "workspace.sock"))).toBe(true);
      } finally {
        await daemon.stop();
      }
    });
  }
});

describe("devboxd run whose token the hub refuses", () => {
  test("says to enroll again with a new code, and never says the token", async () => {
    const m = dialedMachine();
    m.onDial = (socket) => {
      socket.end({ kind: "refused", status: 401 });
    };

    const dirs = settle(m, JSON.stringify(SETTINGS));
    const daemon = startDevboxd(m, argsOf(dirs));

    try {
      const said = await poll(
        () => (daemon.err().includes("refused") ? daemon.err() : undefined),
        100,
        20
      );

      expect(said).toContain(
        `devboxd: the hub at ${HUB} refused this machine's join token. To join again, make a new code on the hub's page and run enroll again with this machine's other flags: DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN devboxd enroll --hub ${HUB}`
      );
    } finally {
      await daemon.stop();
    }

    expect(`${daemon.out()}${daemon.err()}`).not.toContain(JOIN_TOKEN);
  });
});

describe("devboxd run with an op in daemon.json it does not do", () => {
  test("runs, allows and reports only the ops it does, and says once which names it ignored", async () => {
    const m = dialedMachine({ uid: 0 });

    const dirs = settle(
      m,
      JSON.stringify({ ...SETTINGS, ops: ["journal", "made-up-op", "reboot"] })
    );

    const { daemon, socket } = await running(m, dirs);

    try {
      expect(decoded(HostFrame, socket)[0]?.host.ops).toEqual([
        "journal",
        "reboot",
      ]);
    } finally {
      await daemon.stop();
    }

    const said = `${daemon.out()}${daemon.err()}`;
    expect(said.split('"made-up-op"')).toHaveLength(2);
    expect(said).toContain(
      `devboxd: allows none of "made-up-op" from ${dirs.etc}/daemon.json's ops, since it does not do them`
    );
  });
});

describe("devboxd run without its settings", () => {
  const cases = [
    {
      name: "no daemon.json",
      settings: null,
      token: JOIN_TOKEN,
      says: (d: Dirs) => `there is no settings file in ${d.etc}/daemon.json`,
    },
    {
      name: "a daemon.json that is not JSON",
      settings: '{"hubUrl": ',
      token: JOIN_TOKEN,
      says: (d: Dirs) => `${d.etc}/daemon.json is not a JSON object`,
    },
    {
      name: "a hub key that is not one",
      settings: JSON.stringify({ ...SETTINGS, trust: [`${KEY}x`] }),
      token: JOIN_TOKEN,
      says: (d: Dirs) => `${d.etc}/daemon.json has no valid "trust"`,
    },
    {
      name: "a hub that is not https",
      settings: JSON.stringify({
        ...SETTINGS,
        hubUrl: "http://hub.example.com",
      }),
      token: JOIN_TOKEN,
      says: (d: Dirs) => `${d.etc}/daemon.json has no valid "hubUrl"`,
    },
    ...[
      { what: "a space", user: "a b" },
      { what: "an upper-case letter", user: "Dev" },
      { what: "a slash", user: "dev/x" },
      { what: "nothing", user: "" },
      { what: "33 characters", user: `d${"e".repeat(32)}` },
    ].map(({ what, user }) => ({
      name: `a workspace user with ${what}`,
      settings: JSON.stringify({ ...SETTINGS, workspace: { user } }),
      token: JOIN_TOKEN,
      says: (d: Dirs) => `${d.etc}/daemon.json has no valid "workspace"`,
    })),
    {
      name: "a workspace that is a bare name",
      settings: JSON.stringify({ ...SETTINGS, workspace: "dev" }),
      token: JOIN_TOKEN,
      says: (d: Dirs) => `${d.etc}/daemon.json has no valid "workspace"`,
    },
  ] as const;

  for (const c of cases) {
    test(`with ${c.name} ends with one line that says so, and dials nothing`, async () => {
      const m = dialedMachine();
      const dirs = settle(m, c.settings, c.token);

      const { code, out, err } = await devboxd(m, argsOf(dirs));

      expect(code).toBe(1);
      expect(out).toBe("");
      expect(err).toBe(`Error: ${c.says(dirs)}\n`);
      expect(err).not.toContain(KEY);
      expect(m.sockets).toEqual([]);
    });
  }
});

import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { Report } from "@devbox/machine/fleet.ts";
import {
  fingerprint,
  publicKeyOf,
  WORKSPACE_ENTRY,
} from "@devbox/machine/signed.ts";
import { HostFrame, Up } from "@devbox/machine/wire.ts";
import { Option, Schema } from "effect";

import packageJson from "../../daemon/package.json" with { type: "json" };
import { makeMachine } from "./support/host.ts";
import type { FakeMachine, FakeSocket } from "./support/host.ts";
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
}

const dirsOf = (m: FakeMachine) =>
  ({
    etc: path.join(m.base, "etc", "devbox"),
    state: path.join(m.base, "var", "lib", "devbox"),
  }) satisfies Dirs;

const argsOf = ({ etc, state }: Dirs) => [
  "run",
  "--etc",
  etc,
  "--state",
  state,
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

  test("with workspace requests allowed in ops runs, and says it does not do them yet", async () => {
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
      expect(decoded(HostFrame, socket)[0]?.host.ops).toEqual(["journal"]);
    } finally {
      await daemon.stop();
    }

    expect(`${daemon.out()}${daemon.err()}`).toContain(
      `devboxd: allows none of "${WORKSPACE_ENTRY}" from ${dirs.etc}/daemon.json's ops, since it does not do them`
    );
  });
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
    {
      name: "no join token",
      settings: JSON.stringify(SETTINGS),
      token: null,
      says: (d: Dirs) => `there is no join token in ${d.state}/hub-join`,
    },
    {
      name: "an empty join token",
      settings: JSON.stringify(SETTINGS),
      token: "",
      says: (d: Dirs) => `${d.state}/hub-join holds no join token`,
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

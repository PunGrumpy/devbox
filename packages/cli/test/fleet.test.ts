import { describe, expect, test } from "bun:test";

import {
  fleetSnapshot,
  nextRoster,
  Report,
  Roster,
} from "@devbox/machine/fleet.ts";
import type { Received } from "@devbox/machine/fleet.ts";
import type { Ran } from "@devbox/machine/host.ts";
import type { MachineState } from "@devbox/machine/snapshot.ts";
import { DateTime, Option, Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox } from "./support/run.ts";

const NOW = DateTime.makeUnsafe("2026-11-30T12:00:00.000Z");
const HUB_KEY = "made-up-hub-key-fingerprint";

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: 23.5,
  network: { received: 48_000, sent: 3200 },
};

const tailnetOf = (name: string, ip: string, online = true) => ({
  ip,
  online,
  dns: `${name.toLowerCase()}.tail1234.ts.net`,
  os: "linux",
  lastSeen: online ? null : "2026-11-30T11:00:00Z",
});

const peer = (name: string, ip: string, online = true) => ({
  name,
  ...tailnetOf(name, ip, online),
});

const t3Of = (environmentId: string, name: string) => ({
  environmentId,
  label: name,
  version: "0.2.0",
  url: `http://${name}.tail1234.ts.net:3773`,
  latencyMs: 12,
});

const t3Link = (
  environmentId: string,
  label: string,
  status = "reachable"
) => ({
  environmentId,
  label,
  status,
  urls: [`http://${label.toLowerCase()}.tail1234.ts.net:3773/`],
  access: "full-access",
  linkedAt: "2026-11-01T00:00:00.000Z",
  expiresAt: "2026-12-01T00:00:00.000Z",
  lastReachedAt: null,
  lastError: null,
});

const fieldsOf = (name: string, ip: string) => ({
  name,
  kind: "computer",
  vitals: VITALS,
  trusts: [HUB_KEY],
  t3: null,
  platform: "linux",
  links: [],
  tailnet: { self: tailnetOf(name, ip), peers: [] },
});

const reportText = (name: string, ip: string, fields: Partial<Report> = {}) =>
  JSON.stringify({ ...fieldsOf(name, ip), ...fields });

const receivedAgo = (seconds: number, text: string) =>
  ({
    report: Schema.decodeUnknownSync(Report)(text),
    receivedAt: DateTime.subtract(NOW, { seconds }),
  }) satisfies Received;

const names = (received: readonly Received[]) =>
  fleetSnapshot(received, NOW, HUB_KEY).machines.map((m) => m.name);

const AN_HOUR_AGO = DateTime.subtract(NOW, { hours: 1 });

const rosterOf = (...texts: readonly string[]) =>
  nextRoster(
    undefined,
    texts.map((text) => receivedAgo(3600, text)),
    AN_HOUR_AGO
  );

describe("the snapshot built from spoke reports", () => {
  test("a fresh report shows its machine with its vitals, T3 and trust", () => {
    const snapshot = fleetSnapshot(
      [
        receivedAgo(
          20,
          reportText("edge-7", "100.64.0.21", { t3: t3Of("env-7", "edge-7") })
        ),
      ],
      NOW,
      HUB_KEY
    );

    expect(snapshot).toEqual({
      generatedAt: "2026-11-30T12:00:00.000Z",
      tailscale: true,
      machines: [
        {
          name: "edge-7",
          here: false,
          kind: "computer",
          state: "t3",
          tailscale: tailnetOf("edge-7", "100.64.0.21"),
          latencyMs: null,
          t3: { ...t3Of("env-7", "edge-7"), link: null },
          vitals: VITALS,
          spoke: "trusted",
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
        },
      ],
    });
  });

  test("a machine's latency is how long the hub took to answer its report before, and none from a spoke too old to say", () => {
    const snapshot = fleetSnapshot(
      [
        receivedAgo(20, reportText("edge-7", "100.64.0.21", { hubMs: 38 })),
        receivedAgo(20, reportText("edge-8", "100.64.0.22", { hubMs: null })),
        receivedAgo(20, reportText("edge-9", "100.64.0.23")),
      ],
      NOW,
      HUB_KEY
    );

    expect(
      snapshot.machines.map(({ name, latencyMs }) => ({ name, latencyMs }))
    ).toEqual([
      { name: "edge-7", latencyMs: 38 },
      { name: "edge-8", latencyMs: null },
      { name: "edge-9", latencyMs: null },
    ]);
  });

  test("a machine says when it booted, and an older spoke that does not say has no boot time", () => {
    const booted = { ...VITALS, bootedAt: "2026-11-28T06:00:00.000Z" };

    const [newer, older] = fleetSnapshot(
      [
        receivedAgo(
          20,
          reportText("edge-7", "100.64.0.21", { vitals: booted })
        ),
        receivedAgo(20, reportText("edge-8", "100.64.0.22")),
      ],
      NOW,
      HUB_KEY
    ).machines;

    expect(newer?.vitals?.bootedAt).toBe("2026-11-28T06:00:00.000Z");
    expect(older?.vitals).not.toHaveProperty("bootedAt");
  });

  test("a machine says how many cores it has and which devbox its spoke runs, and an older spoke that says neither has no core count and no devbox", () => {
    const code = { version: "0.4.0", commit: "1a2b3c4" };

    const [newer, older] = fleetSnapshot(
      [
        receivedAgo(
          20,
          reportText("edge-7", "100.64.0.21", {
            vitals: { ...VITALS, cores: 4 },
            devbox: code,
          })
        ),
        receivedAgo(20, reportText("edge-8", "100.64.0.22")),
      ],
      NOW,
      HUB_KEY
    ).machines;

    expect([newer?.vitals?.cores, newer?.devbox]).toEqual([4, code]);
    expect(older?.vitals).not.toHaveProperty("cores");
    expect(older?.devbox).toBeNull();
  });

  test("a machine off the tailnet that reports is online, with its vitals", () => {
    const [machine] = fleetSnapshot(
      [receivedAgo(20, reportText("box-3", "", { tailnet: null }))],
      NOW,
      HUB_KEY
    ).machines;

    expect(machine).toMatchObject({
      name: "box-3",
      state: "online",
      tailscale: null,
      vitals: VITALS,
    });
  });

  test("a report older than 150 s counts as no report", () => {
    expect(
      names([
        receivedAgo(150, reportText("edge-7", "100.64.0.21")),
        receivedAgo(151, reportText("edge-8", "100.64.0.22")),
      ])
    ).toEqual(["edge-7"]);
  });

  test("with only stale reports there are no machines and no Tailscale", () => {
    const snapshot = fleetSnapshot(
      [receivedAgo(400, reportText("edge-7", "100.64.0.21"))],
      NOW,
      HUB_KEY
    );

    expect(snapshot.machines).toEqual([]);
    expect(snapshot.tailscale).toBe(false);
  });

  test("a machine known only from a peer's roster shows online or offline, with no vitals or T3", () => {
    const snapshot = fleetSnapshot(
      [
        receivedAgo(
          10,
          reportText("edge-7", "100.64.0.21", {
            tailnet: {
              self: tailnetOf("edge-7", "100.64.0.21"),
              peers: [
                peer("edge-8", "100.64.0.22"),
                peer("edge-9", "100.64.0.23", false),
              ],
            },
          })
        ),
        receivedAgo(300, reportText("edge-8", "100.64.0.22")),
      ],
      NOW,
      HUB_KEY
    );

    expect(snapshot.machines.slice(1)).toEqual([
      {
        name: "edge-8",
        here: false,
        kind: "computer",
        state: "online",
        tailscale: tailnetOf("edge-8", "100.64.0.22"),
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
        lastHeard: null,
      },
      {
        name: "edge-9",
        here: false,
        kind: "computer",
        state: "offline",
        tailscale: tailnetOf("edge-9", "100.64.0.23", false),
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
        lastHeard: null,
      },
    ]);
  });

  test("a machine in a peer's roster that reports for itself shows once, from its report", () => {
    const snapshot = fleetSnapshot(
      [
        receivedAgo(
          10,
          reportText("edge-7", "100.64.0.21", {
            tailnet: {
              self: tailnetOf("edge-7", "100.64.0.21"),
              peers: [peer("EDGE-8", "100.64.0.22")],
            },
          })
        ),
        receivedAgo(10, reportText("edge-8", "100.64.0.22")),
      ],
      NOW,
      HUB_KEY
    );

    expect(snapshot.machines.map((m) => [m.name, m.vitals])).toEqual([
      ["edge-7", VITALS],
      ["edge-8", VITALS],
    ]);
  });

  test("a peer on another tailnet that reuses a reporting machine's address still shows", () => {
    const elsewhere = {
      ...peer("build-1", "100.64.0.21"),
      dns: "build-1.tail5678.ts.net",
    };

    const shown = names([
      receivedAgo(
        10,
        reportText("edge-7", "100.64.0.21", {
          tailnet: { self: tailnetOf("edge-7", "100.64.0.21"), peers: [] },
        })
      ),
      receivedAgo(
        10,
        reportText("edge-8", "100.64.0.22", {
          tailnet: {
            self: {
              ...tailnetOf("edge-8", "100.64.0.22"),
              dns: "edge-8.tail5678.ts.net",
            },
            peers: [elsewhere],
          },
        })
      ),
    ]);

    expect(shown).toContain("build-1");
  });

  test("the newest of two reports with one name wins", () => {
    const older = { ...VITALS, load: 0.9 };

    const snapshot = fleetSnapshot(
      [
        receivedAgo(5, reportText("edge-7", "100.64.0.21")),
        receivedAgo(
          40,
          reportText("edge-7", "100.64.0.21", { vitals: older, trusts: [] })
        ),
      ],
      NOW,
      HUB_KEY
    );

    expect(snapshot.machines.map((m) => [m.name, m.vitals, m.spoke])).toEqual([
      ["edge-7", VITALS, "trusted"],
    ]);
  });

  test("a link two machines report shows once, as the newest report has it", () => {
    const snapshot = fleetSnapshot(
      [
        receivedAgo(
          50,
          reportText("edge-7", "100.64.0.21", {
            links: [t3Link("env-x", "laptop-3", "unreachable")],
          })
        ),
        receivedAgo(
          5,
          reportText("edge-8", "100.64.0.22", {
            links: [t3Link("env-x", "laptop-3")],
          })
        ),
      ],
      NOW,
      HUB_KEY
    );

    expect(snapshot.machines.map((m) => `${m.name}:${m.state}`)).toEqual([
      "laptop-3:t3",
      "edge-7:online",
      "edge-8:online",
    ]);
  });

  test("a report that does not fit is refused where it is read", () => {
    const refused = [
      "not json",
      JSON.stringify({ ...fieldsOf("edge-7", "100.64.0.21"), kind: "phone" }),
      reportText("edge-7", "100.64.0.21", { vitals: { ...VITALS, load: -1 } }),
      JSON.stringify({
        ...fieldsOf("edge-7", "100.64.0.21"),
        tailnet: { peers: [] },
      }),
      JSON.stringify({ kind: "computer", vitals: VITALS, trusts: [] }),
    ];

    expect(
      refused.map((text) =>
        Option.isNone(Schema.decodeUnknownOption(Report)(text))
      )
    ).toEqual(refused.map(() => true));
  });
});

const linkedEdge9 = (state: MachineState, status: string) => ({
  state,
  name: "edge-9",
  t3: {
    environmentId: "env-9",
    label: "edge-9",
    version: null,
    url: null,
    latencyMs: null,
    link: {
      status,
      access: "full-access",
      expiresAt: "2026-12-01T00:00:00.000Z",
      urls: ["http://edge-9.tail1234.ts.net:3773/"],
    },
  },
  lastHeard: "2026-11-30T11:30:00.000Z",
});

describe("the machines the hub remembers", () => {
  test("a machine that reports under a new name from the tailnet address of one remembered takes its place", () => {
    const roster = rosterOf(reportText("old-7", "100.64.0.21"));

    const renamed = receivedAgo(
      20,
      reportText("new-7", "100.64.0.21", {
        tailnet: { self: tailnetOf("old-7", "100.64.0.21"), peers: [] },
      })
    );

    expect(names([renamed])).toEqual(["new-7"]);
    expect(
      fleetSnapshot([renamed], NOW, HUB_KEY, roster).machines.map((m) => [
        m.name,
        m.state,
      ])
    ).toEqual([["new-7", "online"]]);
    expect(Object.keys(nextRoster(roster, [renamed], NOW))).toEqual(["new-7"]);
  });

  test("two machines off the tailnet with different names are both remembered", () => {
    const roster = rosterOf(reportText("edge-7", "", { tailnet: null }));
    const other = receivedAgo(20, reportText("edge-8", "", { tailnet: null }));

    expect(Object.keys(nextRoster(roster, [other], NOW)).toSorted()).toEqual([
      "edge-7",
      "edge-8",
    ]);
  });

  test("a remembered machine with no fresh report shows offline, as it last reported its kind and address, and when the hub last heard from it", () => {
    const roster = rosterOf(
      reportText("edge-7", "100.64.0.21", { kind: "vm" })
    );

    expect(fleetSnapshot([], NOW, HUB_KEY, roster).machines).toEqual([
      {
        name: "edge-7",
        here: false,
        kind: "vm",
        state: "offline",
        tailscale: {
          ...tailnetOf("edge-7", "100.64.0.21"),
          online: false,
          lastSeen: null,
        },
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
        lastHeard: "2026-11-30T11:00:00.000Z",
      },
    ]);
  });

  test("a silent machine that a reporting peer lists shows once, with the peer's tailnet facts, its own kind and when the hub last heard from it", () => {
    const roster = rosterOf(
      reportText("edge-8", "100.64.0.22", { kind: "vm" })
    );

    const snapshot = fleetSnapshot(
      [
        receivedAgo(
          10,
          reportText("edge-7", "100.64.0.21", {
            tailnet: {
              self: tailnetOf("edge-7", "100.64.0.21"),
              peers: [peer("EDGE-8", "100.64.0.22", false)],
            },
          })
        ),
      ],
      NOW,
      HUB_KEY,
      roster
    );

    expect(
      snapshot.machines.map(({ name, kind, state, tailscale, lastHeard }) => ({
        name,
        kind,
        state,
        tailscale,
        lastHeard,
      }))
    ).toEqual([
      {
        name: "edge-7",
        kind: "computer",
        state: "online",
        tailscale: tailnetOf("edge-7", "100.64.0.21"),
        lastHeard: null,
      },
      {
        name: "edge-8",
        kind: "vm",
        state: "offline",
        tailscale: tailnetOf("edge-8", "100.64.0.22", false),
        lastHeard: "2026-11-30T11:00:00.000Z",
      },
    ]);
  });

  test("a remembered machine off the tailnet that another machine links to shows once, offline with that link, and as running T3 Code while the link reaches it", () => {
    const whileT3Ran = rosterOf(
      reportText("edge-9", "", { tailnet: null, t3: t3Of("env-9", "edge-9") })
    );

    const roster = nextRoster(
      whileT3Ran,
      [receivedAgo(1800, reportText("edge-9", "", { tailnet: null }))],
      DateTime.subtract(NOW, { minutes: 30 })
    );

    const linking = (status: string) =>
      fleetSnapshot(
        [
          receivedAgo(
            10,
            reportText("edge-7", "100.64.0.21", {
              links: [t3Link("env-9", "edge-9", status)],
            })
          ),
        ],
        NOW,
        HUB_KEY,
        roster
      ).machines.map(({ name, state, t3, lastHeard }) => ({
        name,
        state,
        t3,
        lastHeard,
      }));

    const edge7 = {
      name: "edge-7",
      state: "online",
      t3: null,
      lastHeard: null,
    } as const;

    expect(linking("unreachable")).toEqual([
      edge7,
      linkedEdge9("offline", "unreachable"),
    ]);
    expect(linking("reachable")).toEqual([
      linkedEdge9("t3", "reachable"),
      edge7,
    ]);
  });

  test("a roster saved before the hub kept a machine's T3 Code still loads, and its machine shows offline with none", () => {
    const saved = Schema.decodeUnknownSync(Roster)({
      "edge-9": {
        lastHeard: "2026-11-30T11:00:00.000Z",
        kind: "vm",
        tailnet: null,
      },
    });

    expect(
      fleetSnapshot([], NOW, HUB_KEY, saved).machines.map(
        ({ name, state, t3, lastHeard }) => ({ name, state, t3, lastHeard })
      )
    ).toEqual([
      {
        name: "edge-9",
        state: "offline",
        t3: null,
        lastHeard: "2026-11-30T11:00:00.000Z",
      },
    ]);
  });

  test("a machine that reports under a name differing only in case from one remembered shows once, as it reports now", () => {
    const roster = rosterOf(reportText("edge-7", "100.64.0.21"));

    const snapshot = fleetSnapshot(
      [receivedAgo(10, reportText("Edge-7", "100.64.0.21"))],
      NOW,
      HUB_KEY,
      roster
    );

    expect(
      snapshot.machines.map(({ name, state, lastHeard }) => ({
        name,
        state,
        lastHeard,
      }))
    ).toEqual([{ name: "Edge-7", state: "online", lastHeard: null }]);
  });

  test("a sample writes each machine with a fresh report under its newest spelling, keeps the rest, and changes nothing when taken twice", () => {
    const before = rosterOf(
      reportText("edge-7", "100.64.0.21"),
      reportText("edge-9", "100.64.0.23", { kind: "mac", tailnet: null })
    );

    const received = [
      receivedAgo(5, reportText("Edge-7", "100.64.0.21", { kind: "vm" })),
      receivedAgo(40, reportText("edge-7", "100.64.0.21")),
      receivedAgo(151, reportText("edge-9", "100.64.0.23")),
    ];

    const after = nextRoster(before, received, NOW);

    expect(after).toEqual({
      "Edge-7": {
        lastHeard: "2026-11-30T11:59:55.000Z",
        kind: "vm",
        tailnet: {
          ip: "100.64.0.21",
          dns: "edge-7.tail1234.ts.net",
          os: "linux",
        },
      },
      "edge-9": {
        lastHeard: "2026-11-30T11:00:00.000Z",
        kind: "mac",
        tailnet: null,
      },
    });
    expect(nextRoster(after, received, NOW)).toEqual(after);
  });
});

const ok = (stdout: string) => ({ stdout, code: 0, stderr: "" }) satisfies Ran;

const node = (name: string, ip: string) => ({
  HostName: name,
  DNSName: `${name.toLowerCase()}.tail1234.ts.net.`,
  TailscaleIPs: [ip, "fd7a:115c:a1e0::15"],
  OS: "linux",
  Online: true,
  LastSeen: "0001-01-01T00:00:00Z",
});

const descriptor = (environmentId: string, label: string) =>
  JSON.stringify({
    environmentId,
    label,
    platform: { os: "linux" },
    serverVersion: "0.2.0",
  });

const spokeAnswer = JSON.stringify({
  kind: "computer",
  vitals: VITALS,
  trusts: [HUB_KEY],
});

const Listed = Schema.Struct({
  tailscale: Schema.Boolean,
  machines: Schema.Array(Schema.Record(Schema.String, Schema.Unknown)),
});

describe("against today's snapshot of the tailnet", () => {
  test("reports from edge-7 and edge-8 give what probing them gives, bar here", async () => {
    const links = [
      t3Link("env-8", "edge-8"),
      t3Link("env-9", "edge-9", "unreachable"),
      t3Link("env-x", "laptop-3"),
    ];

    const m = makeMachine();
    m.binaries.add("tailscale");
    m.binaries.add("t3");
    m.pages = new Map([
      [
        "http://100.64.0.21:3773/.well-known/t3/environment",
        descriptor("env-7", "edge-7"),
      ],
      [
        "http://100.64.0.22:3773/.well-known/t3/environment",
        descriptor("env-8", "edge-8"),
      ],
      ["http://100.64.0.21:3782/api/spoke", spokeAnswer],
      ["http://100.64.0.22:3782/api/spoke", spokeAnswer],
    ]);
    m.respond = (argv) => {
      if (argv[0] === "tailscale") {
        return ok(
          JSON.stringify({
            Self: node("edge-7", "100.64.0.21"),
            Peer: {
              a: node("edge-8", "100.64.0.22"),
              b: node("EDGE-9", "100.64.0.23"),
            },
          })
        );
      }

      if (argv[1] === "environment") {
        return ok(JSON.stringify(links));
      }
    };

    const probed = await devbox({ HOME: m.home }, ["machines", "--json"], {
      machine: m,
    });

    expect(probed.code).toBe(0);
    const today = readJson(Listed, probed.out);

    const reported = fleetSnapshot(
      [
        receivedAgo(
          30,
          reportText("edge-7", "100.64.0.21", {
            links,
            hubMs: 12,
            t3: t3Of("env-7", "edge-7"),
            tailnet: {
              self: tailnetOf("edge-7", "100.64.0.21"),
              peers: [
                peer("edge-8", "100.64.0.22"),
                peer("EDGE-9", "100.64.0.23"),
              ],
            },
          })
        ),
        receivedAgo(
          20,
          reportText("edge-8", "100.64.0.22", {
            hubMs: 12,
            t3: t3Of("env-8", "edge-8"),
            tailnet: {
              self: tailnetOf("edge-8", "100.64.0.22"),
              peers: [
                peer("edge-7", "100.64.0.21"),
                peer("EDGE-9", "100.64.0.23"),
              ],
            },
          })
        ),
      ],
      NOW
    );

    expect(reported.tailscale).toBe(today.tailscale);
    expect<readonly unknown[]>(reported.machines).toEqual(
      today.machines.map((machine) => ({ ...machine, here: false }))
    );
  });
});

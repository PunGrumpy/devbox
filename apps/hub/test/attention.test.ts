import { describe, expect, test } from "bun:test";

import { attention, keyOf, saidOf, worstOf } from "@/lib/attention";
import { isSampled, snapshotSchema } from "@/lib/machines";
import type { Host, Machine, Snapshot } from "@/lib/machines";

import { allowing, machine } from "./support/machine";
import { run, t3 } from "./support/reports";
import { storing } from "./support/storage";

const GB = 1024 ** 3;
const NOW = Date.parse("2026-12-02T10:00:00Z");

const snapshot = (
  machines: readonly Machine[],
  latest: string | null = null,
  looping: Snapshot["looping"] = {}
) =>
  ({
    looping,
    cloudflare: null,
    enroll: false,
    generatedAt: "2026-12-02T10:00:00Z",
    history: {
      latency: {},
      vitals: {},
      sampleSeconds: 60,
      startedAt: "2026-12-01T10:00:00Z",
      states: {},
    },
    key: null,
    latest: { t3: latest, t3os: null },
    machines: [...machines],
    tailscale: true,
  }) satisfies Snapshot;

const vitals = (load: number, memory: number, disk: number) => ({
  load,
  cpu: null,
  disk: { total: 200 * GB, used: (disk / 100) * 200 * GB },
  memory: { total: 16 * GB, used: (memory / 100) * 16 * GB },
  network: null,
});

const lacking = {
  chosen: {
    agents: ["claude", "grok"],
    apps: [],
    tools: ["node", "rust"],
    skills: [],
  },
  installed: { agents: ["claude"], tools: ["node"] },
} satisfies Partial<Machine>;

const rex = {
  dnsName: null,
  sessions: [
    {
      id: "s1",
      label: "api refactor",
      programs: [
        { app: "Codex", name: "codex", status: "blocked" },
        { app: "Claude Code", name: "claude", status: "working" },
      ],
    },
    {
      id: "s2",
      label: "migrations",
      programs: [{ app: "Claude Code", name: "claude", status: "failed" }],
    },
  ],
  startedAt: "2026-12-02T08:00:00Z",
  version: "1.4.0",
} satisfies Machine["rex"];

const service = (unit: string, active = "active") => ({
  active,
  unit,
  description: "",
  restarts: 0,
  since: null,
  sub: active === "failed" ? "failed" : "running",
});

const host = (services: Host["services"], rebootRequired = false) =>
  ({
    services,
    disks: [],
    ops: [],
    ports: [],
    processes: [],
    receivedAt: "2026-12-02T09:59:00Z",
    root: true,
    swap: null,
    updates: {
      rebootRequired,
      checkedAt: "2026-12-02T09:00:00Z",
      pending: 3,
      security: 1,
    },
  }) satisfies Host;

const failed = (endedAt: string) =>
  machine("edge-9", {
    ...lacking,
    runs: [run({ endedAt, status: "failed" })],
  });

const failedUpdate = (version: string) =>
  machine("edge-9", {
    runs: [run({ status: "failed", what: "update" })],
    t3: t3(version),
  });

const of = (
  machines: readonly Machine[],
  latest: string | null = null,
  looping: Snapshot["looping"] = {}
) => attention(snapshot(machines, latest, looping), NOW);

const sentences = (
  machines: readonly Machine[],
  latest: string | null = null,
  looping: Snapshot["looping"] = {}
) =>
  of(machines, latest, looping).map((item) => {
    const { action, detail, sentence } = saidOf(item);

    return {
      detail,
      sentence,
      action: action.kind === "link" ? action.label : action.kind,
      machine: item.machine,
      severity: item.severity,
    };
  });

describe("what needs attention", () => {
  test("a fleet with nothing wrong raises nothing", () => {
    expect(
      of([machine("edge-7", { t3: t3("0.9.4"), vitals: vitals(0.2, 40, 40) })])
    ).toEqual([]);
  });

  test("a machine set up without T3 Code raises nothing about T3 Code", () => {
    expect(
      of([
        machine("edge-7", {
          chosen: { agents: [], apps: [], tools: [], skills: [] },
          installed: { agents: [], tools: [] },
          state: "online",
          t3: null,
        }),
      ])
    ).toEqual([]);
  });

  test("a newest run that failed says what it was doing and the last line it printed", () => {
    expect(
      sentences([
        machine("edge-9", {
          runs: [
            run({ id: "20261202T080000000Z-old", status: "ok" }),
            run({
              status: "failed",
              tail: ["installing rust", "error: no space left on device"],
            }),
          ],
        }),
      ])
    ).toEqual([
      {
        action: "View log",
        detail: "error: no space left on device",
        machine: "edge-9",
        sentence: "Could not change its agents, apps, tools and skills.",
        severity: "urgent",
      },
    ]);
  });

  test("a failed run is dated by when it ended, or when it started if it never said", () => {
    const [ended] = of([
      machine("edge-9", { runs: [run({ status: "failed" })] }),
    ]);

    const [silent] = of([
      machine("edge-9", { runs: [run({ endedAt: null, status: "failed" })] }),
    ]);

    expect(ended?.at).toBe("2026-12-02T09:48:00Z");
    expect(silent?.at).toBe("2026-12-02T09:46:00Z");
  });

  test("a failed run is shown for 24 hours after it ended, and then its cause speaks for itself", () => {
    expect(
      of([failed("2026-12-01T10:00:01Z")]).map(({ kind }) => kind)
    ).toEqual(["run", "missing"]);
    expect(
      of([failed("2026-12-01T10:00:00Z")]).map(({ kind }) => kind)
    ).toEqual(["missing"]);
    expect(
      of([failed("2026-11-02T10:00:00Z")]).map(({ kind }) => kind)
    ).toEqual(["missing"]);
  });

  test("a failed run with no end is dated from its start for those 24 hours", () => {
    expect(
      of([
        machine("edge-9", {
          runs: [
            run({
              endedAt: null,
              startedAt: "2026-12-01T09:00:00Z",
              status: "failed",
            }),
          ],
        }),
      ])
    ).toEqual([]);
  });

  test("a failed update goes once no update is out, and stays while that is unknown", () => {
    expect(of([failedUpdate("0.9.4")], "0.9.4")).toEqual([]);
    expect(
      of([failedUpdate("0.9.2")], "0.9.4").map(({ kind }) => kind)
    ).toEqual(["run", "update"]);
    expect(of([failedUpdate("0.9.4")]).map(({ kind }) => kind)).toEqual([
      "run",
    ]);
  });

  test("a failed apply goes once nothing chosen is missing, and stays while that is unknown", () => {
    expect(
      of([
        machine("edge-9", {
          chosen: { agents: ["claude"], apps: [], tools: ["node"], skills: [] },
          installed: { agents: ["claude"], tools: ["node"] },
          runs: [run({ status: "failed" })],
        }),
      ])
    ).toEqual([]);
    expect(
      of([machine("edge-9", { runs: [run({ status: "failed" })] })]).map(
        ({ kind }) => kind
      )
    ).toEqual(["run"]);
  });

  test("an older failed run under a newer one that worked raises nothing", () => {
    expect(
      of([
        machine("edge-9", {
          runs: [
            run({ id: "20261202T080000000Z-old", status: "failed" }),
            run({ id: "20261202T090000000Z-new", status: "ok" }),
          ],
        }),
      ])
    ).toEqual([]);
  });

  test("a run of a kind the page does not know still says it failed", () => {
    expect(
      sentences([
        machine("edge-9", {
          runs: [run({ status: "failed", what: "rebuild" })],
        }),
      ])[0]?.sentence
    ).toBe("A run of devbox up failed.");
  });

  test("an agent in Rex that waits for you or has failed is urgent, and leads to that machine's agents", () => {
    expect(sentences([machine("edge-7", { rex })])).toEqual([
      {
        action: "View factory",
        detail: "In a Rex session.",
        machine: "edge-7",
        sentence: "Codex in api refactor is waiting for you.",
        severity: "urgent",
      },
      {
        action: "View factory",
        detail: "In a Rex session.",
        machine: "edge-7",
        sentence: "Claude Code in migrations failed.",
        severity: "urgent",
      },
    ]);
  });

  test("a disk or memory reading is urgent from 95%, as the table colours it, and a warning below", () => {
    expect(
      [94, 95, 97].map((disk) =>
        of([machine("edge-9", { vitals: vitals(0.1, 10, disk) })]).map(
          ({ severity }) => severity
        )
      )
    ).toEqual([["warning"], ["urgent"], ["urgent"]]);
    expect(
      worstOf(of([machine("edge-9", { vitals: vitals(0.1, 10, 97) })])).get(
        "edge-9"
      )?.severity
    ).toBe("urgent");
  });

  test("load past all of the machine's cores is urgent", () => {
    expect(
      of([machine("edge-9", { vitals: vitals(1.01, 10, 10) })]).map(
        ({ severity }) => severity
      )
    ).toEqual(["urgent"]);
  });

  test("warns about disk and memory from 80%, and says how much is used", () => {
    expect(
      sentences([machine("edge-9", { vitals: vitals(0.1, 95, 80) })])
    ).toEqual([
      {
        action: "View machine",
        detail: "15 of 16 GiB.",
        machine: "edge-9",
        sentence: "Memory is 95% used.",
        severity: "urgent",
      },
      {
        action: "View machine",
        detail: "160 of 200 GiB.",
        machine: "edge-9",
        sentence: "Disk is 80% full.",
        severity: "warning",
      },
    ]);
  });

  test("says nothing about disk or memory below 80%", () => {
    expect(of([machine("edge-9", { vitals: vitals(0.1, 79, 79) })])).toEqual(
      []
    );
  });

  test("says nothing of CPU, however busy, since load says when work outgrows the cores", () => {
    expect(
      of([
        machine("edge-9", {
          vitals: {
            ...vitals(0.1, 10, 10),
            cpu: 99,
            network: { received: 9e8, sent: 9e8 },
          },
        }),
      ])
    ).toEqual([]);
  });

  test("warns about load from 80%, as the table colours it, and needs you only past all of the machine's cores", () => {
    expect(of([machine("edge-9", { vitals: vitals(0.79, 10, 10) })])).toEqual(
      []
    );
    expect(
      sentences([machine("edge-9", { vitals: vitals(0.85, 10, 10) })])
    ).toEqual([
      {
        action: "View machine",
        detail: null,
        machine: "edge-9",
        sentence: "Load is 85%, close to all of its cores.",
        severity: "warning",
      },
    ]);
    expect(
      of([machine("edge-9", { vitals: vitals(1, 10, 10) })]).map(
        ({ severity }) => severity
      )
    ).toEqual(["warning"]);
    expect(
      sentences([machine("edge-9", { vitals: vitals(1.01, 10, 10) })])[0]
        ?.sentence
    ).toBe("Load is 101%, more than its cores keep up with.");
    expect(
      sentences([machine("edge-9", { vitals: vitals(3.6, 10, 10) })])
    ).toEqual([
      {
        action: "View machine",
        detail: null,
        machine: "edge-9",
        sentence: "Load is 360%, more than its cores keep up with.",
        severity: "urgent",
      },
    ]);
  });

  test("says what a machine chose and lacks, with Try again when the Users tab could send it", () => {
    expect(sentences([machine("edge-9", lacking)])).toEqual([
      {
        action: "retry",
        detail: "edge-9 chose Grok Build and Rust but does not have them.",
        machine: "edge-9",
        sentence: "2 things it chose are missing.",
        severity: "warning",
      },
    ]);
  });

  test("leads to the machine's Setup instead when it does not trust this hub", () => {
    const [missing] = sentences([
      machine("edge-9", { ...lacking, spoke: "untrusted" }),
    ]);

    expect(missing?.sentence).toBe("2 things it chose are missing.");
    expect(missing?.action).toBe("View what is missing");
  });

  test("says nothing missing while a machine sets itself up or a run goes", () => {
    expect(
      of([
        machine("edge-9", { ...lacking, settingUp: true }),
        machine("edge-12", {
          ...lacking,
          runs: [run({ endedAt: null, status: "running" })],
        }),
      ])
    ).toEqual([]);
  });

  test("a unit the hub says keeps restarting is a warning that leads to its machine", () => {
    expect(
      sentences([machine("edge-7"), machine("edge-8")], null, {
        "edge-7": ["t3code.service"],
      })
    ).toEqual([
      {
        action: "View machine",
        detail: "systemd restarted it 3 times or more in 15 minutes.",
        machine: "edge-7",
        sentence: "t3code.service keeps restarting.",
        severity: "warning",
      },
    ]);
  });

  test("each unit that keeps restarting is its own item", () => {
    const items = of([machine("edge-7")], null, {
      "edge-7": ["t3code.service", "devbox-spoke.service"],
    });

    expect(items.map(keyOf)).toEqual([
      "edge-7/unit/t3code.service",
      "edge-7/unit/devbox-spoke.service",
    ]);
  });

  test("backups the hub says fail or have stopped are a warning each, with how long since one worked", () => {
    const worked = "2026-11-29T10:00:00Z";

    const fleet = snapshot([
      machine("edge-7", {
        backup: {
          at: "2026-12-02T04:00:00Z",
          last: "failed",
          workedAt: worked,
        },
      }),
      machine("edge-8", { backup: { at: worked, last: "ok" } }),
      machine("edge-9", { backup: { last: "never" } }),
      machine("edge-10", { backup: { at: worked, last: "ok" } }),
    ]);

    const items = attention(
      {
        ...fleet,
        backupTroubles: {
          "edge-7": "failed",
          "edge-8": "stale",
          "edge-9": "stale",
        },
      },
      NOW
    );

    expect(
      items.map((item) => {
        const { detail, sentence } = saidOf(item);

        return [item.machine, item.severity, item.at, sentence, detail];
      })
    ).toEqual([
      [
        "edge-7",
        "warning",
        "2026-12-02T04:00:00Z",
        "Its last backup failed.",
        "The last one that worked was 3d ago. Run devbox backup run on edge-7 to see why.",
      ],
      [
        "edge-8",
        "warning",
        null,
        "No backup has worked for 3d.",
        "Run devbox backup run on edge-8 to see why.",
      ],
      [
        "edge-9",
        "warning",
        null,
        "No backup has worked yet.",
        "Run devbox backup run on edge-9 to see why.",
      ],
    ]);
  });

  test("backups the hub can act on say why the last one failed, and lead to where another is made", () => {
    const setup = {
      off: false,
      place: "r2",
      running: false,
      snapshots: [],
      takes: [],
      timer: "on",
      why: "the bucket has no room left",
    };

    const backup = {
      at: "2026-12-02T04:00:00Z",
      last: "failed",
      workedAt: "2026-11-29T10:00:00Z",
    } as const;

    const fleet = snapshot([
      machine("edge-7", { backup, backupSetup: setup }),
      machine("edge-8", {
        backup: { at: "2026-11-29T10:00:00Z", last: "ok" },
        backupSetup: { ...setup, why: null },
      }),
    ]);

    const items = attention(
      {
        ...fleet,
        backupTroubles: { "edge-7": "failed", "edge-8": "stale" },
      },
      NOW
    );

    expect(
      items.map((item) => {
        const { action, detail } = saidOf(item);

        return [detail, action];
      })
    ).toEqual(
      [
        "The last one that worked was 3d ago. The bucket has no room left.",
        "Make another one now on the Backups page.",
      ].map((detail) => [
        detail,
        { href: "#/backups", kind: "link", label: "View backups" },
      ])
    );
  });

  test("an offline machine raises nothing about its backups, and a hub too old to judge them raises nothing", () => {
    const backup = { last: "never" } as const;
    const fleet = snapshot([machine("edge-7", { backup, state: "offline" })]);

    expect(
      attention({ ...fleet, backupTroubles: { "edge-7": "stale" } }, NOW).map(
        ({ kind }) => kind
      )
    ).toEqual(["offline"]);
    expect(of([machine("edge-7", { backup })])).toEqual([]);
  });

  test("an offline machine raises only that it is offline, and for how long", () => {
    expect(
      sentences(
        [
          machine("edge-15", {
            ...lacking,
            rex,
            runs: [run({ status: "failed" })],
            spoke: "untrusted",
            state: "offline",
            t3: t3("0.9.2"),
            tailscale: {
              dns: "edge-15.tail1234.ts.net",
              ip: "tailscale-ip-21",
              lastSeen: "2026-12-02T08:00:00Z",
              online: false,
              os: "linux",
            },
            vitals: vitals(4, 99, 99),
          }),
        ],
        null,
        { "edge-15": ["t3code.service"] }
      )
    ).toEqual([
      {
        action: "View machine",
        detail: null,
        machine: "edge-15",
        sentence: "Offline for 2h.",
        severity: "warning",
      },
    ]);
  });

  test("an offline machine off the tailnet is offline for as long since the hub last heard from it", () => {
    expect(
      sentences([
        machine("box-3", {
          lastHeard: "2026-12-02T08:00:00.000Z",
          state: "offline",
          tailscale: null,
        }),
      ])
    ).toEqual([
      {
        action: "View machine",
        detail: null,
        machine: "box-3",
        sentence: "Offline for 2h.",
        severity: "warning",
      },
    ]);
  });

  test("an offline machine the tailnet has no date for says only that it is offline", () => {
    const [offline] = sentences([machine("edge-15", { state: "offline" })]);

    expect(offline?.sentence).toBe("Offline.");
    expect(offline?.detail).toBe(
      "The tailnet does not say when it was last seen."
    );
  });

  test("a T3 Code update is news, with Update when the machine trusts this hub", () => {
    expect(
      sentences([machine("edge-9", { t3: t3("0.9.2") })], "0.9.4")
    ).toEqual([
      {
        action: "update",
        detail: "edge-9 runs 0.9.2.",
        machine: "edge-9",
        sentence: "T3 Code 0.9.4 is out.",
        severity: "info",
      },
    ]);
  });

  test("offers no Update while an update runs, and says it is running", () => {
    expect(
      sentences(
        [
          machine("edge-9", {
            runs: [run({ endedAt: null, status: "running", what: "update" })],
            t3: t3("0.9.2"),
          }),
        ],
        "0.9.4"
      )
    ).toEqual([
      {
        action: "View log",
        detail: "edge-9 runs 0.9.2. An update is running.",
        machine: "edge-9",
        sentence: "T3 Code 0.9.4 is out.",
        severity: "info",
      },
    ]);
  });

  test("offers no Update while another run goes or the machine sets itself up", () => {
    const busy = [
      machine("edge-9", {
        runs: [run({ endedAt: null, status: "running", what: "tunnel" })],
        t3: t3("0.9.2"),
      }),
      machine("edge-12", { settingUp: true, t3: t3("0.9.2") }),
    ];

    expect(
      sentences(busy, "0.9.4").map(({ action, detail }) => [action, detail])
    ).toEqual([
      [
        "View machine",
        "edge-9 runs 0.9.2. It can update once it is done setting itself up.",
      ],
      [
        "View machine",
        "edge-12 runs 0.9.2. It can update once it is done setting itself up.",
      ],
    ]);
  });

  test("says no update is out for a machine newer than the latest, or on it spelt with a v", () => {
    expect(of([machine("edge-9", { t3: t3("0.10.0") })], "0.9.4")).toEqual([]);
    expect(of([machine("edge-9", { t3: t3("v0.9.4") })], "0.9.4")).toEqual([]);
  });

  test("a machine that does not trust this hub says so, and its update leads to the machine", () => {
    expect(
      sentences(
        [machine("edge-21", { spoke: "untrusted", t3: t3("0.9.2") })],
        "0.9.4"
      ).map(({ action, sentence }) => [sentence, action])
    ).toEqual([
      ["T3 Code 0.9.4 is out.", "View machine"],
      ["Does not trust this hub, so changes from here are off.", "Show how"],
    ]);
  });

  test("services that failed on a machine are one urgent item, named, that leads to its Services", () => {
    expect(
      sentences([
        machine("node-8", {
          host: host([
            service("ssh.service"),
            service("nginx.service", "failed"),
            service("backup.service", "failed"),
          ]),
        }),
      ])
    ).toEqual([
      {
        action: "View services",
        detail: "backup.service, nginx.service",
        machine: "node-8",
        sentence: "2 services failed.",
        severity: "urgent",
      },
    ]);
  });

  test("a machine whose updates wait for a reboot is a warning that leads to its Updates", () => {
    expect(
      sentences([
        machine("node-8", { host: host([service("ssh.service")], true) }),
      ])
    ).toEqual([
      {
        action: "View updates",
        detail: null,
        machine: "node-8",
        sentence: "Waits for a reboot to finish its updates.",
        severity: "warning",
      },
    ]);
  });

  test("a host with nothing failed and no reboot waiting raises nothing", () => {
    expect(
      of([machine("node-8", { host: host([service("ssh.service")]) })])
    ).toEqual([]);
  });

  test("an offline machine raises nothing from the host its devboxd last sent", () => {
    expect(
      of([
        machine("lab-3", {
          host: host([service("nginx.service", "failed")], true),
          state: "offline",
        }),
      ]).map(({ kind }) => kind)
    ).toEqual(["offline"]);
  });

  test("a spoke too old to say anything raises nothing", () => {
    expect(
      of(
        [
          machine("edge-3", {
            chosen: null,
            installed: null,
            rex: null,
            runs: null,
            spoke: null,
            state: "online",
            t3: null,
            vitals: null,
          }),
        ],
        "0.9.4"
      )
    ).toEqual([]);
  });
});

describe("the order of what needs attention", () => {
  const fleet = [
    machine("edge-21", { spoke: "untrusted" }),
    machine("edge-7", {
      runs: [run({ endedAt: "2026-12-02T09:50:00Z", status: "failed" })],
      vitals: vitals(0.1, 10, 90),
    }),
    machine("edge-9", {
      ...lacking,
      runs: [run({ endedAt: "2026-12-02T09:55:00Z", status: "failed" })],
    }),
  ];

  test("puts the urgent first, newest first, then warnings, then news", () => {
    expect(
      of(fleet).map(({ kind, machine: name }) => `${name} ${kind}`)
    ).toEqual([
      "edge-9 run",
      "edge-7 run",
      "edge-7 usage",
      "edge-9 missing",
      "edge-21 untrusted",
    ]);
  });

  test("puts a machine's failed services above its news, and its reboot among the warnings", () => {
    expect(
      of([
        machine("core-4", {
          host: host([service("nginx.service", "failed")], true),
          spoke: "untrusted",
          vitals: vitals(0.1, 10, 90),
        }),
      ]).map(({ kind, severity }) => `${severity} ${kind}`)
    ).toEqual([
      "urgent failed",
      "warning reboot",
      "warning usage",
      "info untrusted",
    ]);
  });

  test("knows the most urgent item of each machine", () => {
    expect(
      [...worstOf(of(fleet))].map(([name, { kind, severity }]) => [
        name,
        severity,
        kind,
      ])
    ).toEqual([
      ["edge-9", "urgent", "run"],
      ["edge-7", "urgent", "run"],
      ["edge-21", "info", "untrusted"],
    ]);
  });
});

const hrefs = (
  machines: readonly Machine[],
  looping: Readonly<Record<string, string[]>> = {}
) =>
  of(machines, null, looping).flatMap((item) => {
    const { action } = saidOf(item);

    return action.kind === "link" ? [[action.label, action.href]] : [];
  });

const serving = (services: Host["services"], ops = ["journal"]) => [
  machine("edge-7", { host: { ...host(services), ops } }),
];

describe("where an item leads", () => {
  test("a failed run opens the machine's Activity", () => {
    expect(
      hrefs([machine("edge-9", { runs: [run({ status: "failed" })] })])
    ).toEqual([["View log", "#/machines/edge-9/activity"]]);
  });

  test("a machine that does not trust this hub opens its Setup, where the command is", () => {
    expect(
      hrefs([machine("edge-21", { ...lacking, spoke: "untrusted" })])
    ).toEqual([
      ["View what is missing", "#/machines/edge-21/users"],
      ["Show how", "#/machines/edge-21/users"],
    ]);
  });

  test("an agent opens the Factory page, showing that machine's agents", () => {
    expect(hrefs([machine("edge 7", { rex })])).toEqual([
      ["View factory", "#/agents?machine=edge+7"],
      ["View factory", "#/agents?machine=edge+7"],
    ]);
  });

  test("a unit that failed or keeps restarting opens its journal, where the hub can read it", () => {
    const nginx = service("nginx.service", "failed");
    const t3code = service("t3code.service");
    const restarting = { "edge-7": ["t3code.service"] };
    const services = ["View services", "#/machines/edge-7/services"];
    const overview = ["View machine", "#/machines/edge-7"];

    expect(hrefs(serving([nginx]))).toEqual([
      ["View log", "#/machines/edge-7/logs?unit=nginx.service"],
    ]);
    expect(hrefs(serving([t3code]), restarting)).toEqual([
      ["View log", "#/machines/edge-7/logs?unit=t3code.service"],
    ]);
    expect(
      hrefs(serving([nginx, service("backup.service", "failed")]))
    ).toEqual([services]);
    expect(hrefs(serving([nginx], []))).toEqual([services]);
    expect(hrefs(serving([t3code], []), restarting)).toEqual([overview]);
    expect(hrefs(serving([]), restarting)).toEqual([overview]);
    expect(hrefs([machine("edge-7")], restarting)).toEqual([overview]);
  });

  test("the rest open the machine's Overview", () => {
    expect(hrefs([machine("edge-7", { vitals: vitals(0.2, 40, 96) })])).toEqual(
      [["View machine", "#/machines/edge-7"]]
    );
  });
});

const DAY_SAMPLES = 1440;

const ramp = (from: number, to: number, length = DAY_SAMPLES) =>
  Array.from({ length }, (_, index) =>
    Math.round(from + ((to - from) * index) / (length - 1))
  );

const filling = (disk: readonly (number | null)[], now = 50) => {
  const edge = machine("edge-7", { vitals: vitals(0.2, 40, now) });
  const shot = snapshot([edge]);

  return attention(
    {
      ...shot,
      history: {
        ...shot.history,
        vitals: {
          "edge-7": {
            cpu: [],
            disk: [...disk],
            load: disk.map(() => 20),
            memory: disk.map(() => 40),
            network: [],
          },
        },
      },
    },
    NOW
  ).map((item) => {
    const { detail, sentence } = saidOf(item);

    return { detail, sentence, severity: item.severity };
  });
};

describe("a disk that fills", () => {
  test("is worked out once for a snapshot, however often the clock asks, and again for the next", () => {
    const shot = snapshot([machine("edge-7", { vitals: vitals(0.2, 40, 50) })]);
    let reads = 0;

    const taken = () => ({
      ...shot,
      history: {
        ...shot.history,
        vitals: {
          "edge-7": {
            cpu: [],
            get disk() {
              reads += 1;

              return ramp(76, 80);
            },
            load: [],
            memory: [],
            network: [],
          },
        },
      },
    });

    const first = taken();

    const kinds = [NOW, NOW + 1000, NOW + 2000].map((now) =>
      attention(first, now).map(({ kind }) => kind)
    );

    expect(kinds).toEqual([["filling"], ["filling"], ["filling"]]);
    expect(reads).toBe(1);

    attention(taken(), NOW);

    expect(reads).toBe(2);
  });

  test("says when it will be full, as a warning, once a line through the day reaches 100% within two weeks", () => {
    expect(filling(ramp(76, 80))).toEqual([
      {
        detail: "Now 80%, rising about 4 points a day.",
        sentence: "Disk will be full in about 5 days.",
        severity: "warning",
      },
    ]);
  });

  test("takes the place of the disk's own warning, which it says more than", () => {
    expect(filling(ramp(76, 80), 80).map(({ sentence }) => sentence)).toEqual([
      "Disk will be full in about 5 days.",
    ]);
    expect(filling(ramp(80, 80), 80).map(({ sentence }) => sentence)).toEqual([
      "Disk is 80% full.",
    ]);
  });

  test("needs the person now when it will be full in three days or fewer", () => {
    expect(filling(ramp(88, 92))).toEqual([
      {
        detail: "Now 92%, rising about 4 points a day.",
        sentence: "Disk will be full in about 2 days.",
        severity: "urgent",
      },
    ]);
  });

  test("reads through samples with no reading", () => {
    const gapped = ramp(76, 80).map((value, index) =>
      index > 600 && index < 700 ? null : value
    );

    expect(filling(gapped).map(({ sentence }) => sentence)).toEqual([
      "Disk will be full in about 5 days.",
    ]);
  });

  test("says nothing with under 12 hours of samples", () => {
    const short = [
      ...Array.from({ length: 800 }, () => null),
      ...ramp(80, 90, 640),
    ];

    expect(filling(short)).toEqual([]);
  });

  test("says nothing for a rise under 2 points, however close to full", () => {
    expect(filling(ramp(97, 98))).toEqual([]);
  });

  test("says nothing when the line reaches 100% only after two weeks", () => {
    expect(filling(ramp(40, 43))).toEqual([]);
  });

  test("says nothing for a disk that only wobbles", () => {
    const wobbly = Array.from({ length: DAY_SAMPLES }, (_, index) =>
      index % 2 === 0 ? 70 : 72
    );

    expect(filling(wobbly)).toEqual([]);
  });

  test("says nothing for one jump, such as an install, on a disk that is otherwise flat", () => {
    expect(filling([...ramp(50, 50, 720), ...ramp(60, 60, 720)])).toEqual([]);
    expect(filling([...ramp(10, 30, 120), ...ramp(30, 30, 1320)])).toEqual([]);
  });

  test("says nothing once space was freed", () => {
    expect(filling([...ramp(60, 90, 1380), ...ramp(45, 45, 60)])).toEqual([]);
  });

  test("says nothing when the newest reading is over half an hour old", () => {
    const stale = [
      ...ramp(70, 80, 900),
      ...Array.from({ length: 540 }, () => null),
    ];

    expect(filling(stale)).toEqual([]);
  });

  test("leaves a disk that is nearly full now to its own urgent line", () => {
    expect(filling(ramp(76, 80), 96).map(({ sentence }) => sentence)).toEqual([
      "Disk is 96% full.",
    ]);
  });

  test("says nothing for a disk that shrinks", () => {
    expect(filling(ramp(90, 80))).toEqual([]);
  });

  test("names the fullest disk of a machine that has more than one", () => {
    const edge = machine("edge-7", {
      vitals: vitals(0.2, 40, 18),
      host: {
        ...host([]),
        updates: null,
        disks: [
          {
            mount: "/",
            device: "/dev/sda1",
            fs: "ext4",
            total: 200 * GB,
            used: 0.18 * 200 * GB,
          },
          {
            mount: "/home/example",
            device: "/dev/sdb1",
            fs: "ext4",
            total: 200 * GB,
            used: 0.8 * 200 * GB,
          },
        ],
      },
    });

    const shot = snapshot([edge]);

    const items = attention(
      {
        ...shot,
        history: {
          ...shot.history,
          vitals: {
            "edge-7": {
              cpu: [],
              disk: ramp(76, 80),
              load: [],
              memory: [],
              network: [],
            },
          },
        },
      },
      NOW
    );

    expect(items.map((item) => [keyOf(item), saidOf(item).sentence])).toEqual([
      [
        "edge-7/filling//home/example",
        "The disk at /home/example will be full in about 5 days.",
      ],
    ]);
  });

  test("says nothing the day the series starts following another disk", () => {
    expect(filling([...ramp(18, 18, 720), ...ramp(90, 94, 720)])).toEqual([]);
  });
});

interface Mounted {
  readonly mount: string;
  readonly percent: number;
  readonly fs?: string;
}

const withDisks = (disks: readonly Mounted[], rootPercent = 18) =>
  machine("edge-7", {
    vitals: vitals(0.2, 40, rootPercent),
    host: {
      ...host([]),
      updates: null,
      disks: disks.map(({ fs, mount, percent }) => ({
        mount,
        device: `/dev/${mount}`,
        fs: fs ?? "ext4",
        total: 200 * GB,
        used: (percent / 100) * 200 * GB,
      })),
    },
  });

describe("a machine with more than one disk", () => {
  test("warns about the disk that is nearly full and names it, whatever the root reads", () => {
    expect(
      sentences([
        withDisks([
          { mount: "/", percent: 18 },
          { mount: "/home/example", percent: 95 },
        ]),
      ])
    ).toEqual([
      {
        action: "View machine",
        detail: "190 of 200 GiB.",
        machine: "edge-7",
        sentence: "The disk at /home/example is 95% full.",
        severity: "urgent",
      },
    ]);
  });

  test("raises one item per disk, each with a key of its own", () => {
    const items = of([
      withDisks([
        { mount: "/", percent: 82 },
        { mount: "/data", percent: 96 },
      ]),
    ]);

    expect(items.map((item) => [keyOf(item), saidOf(item).sentence])).toEqual([
      ["edge-7/usage/disk//data", "The disk at /data is 96% full."],
      ["edge-7/usage/disk", "The disk at / is 82% full."],
    ]);
  });

  test("says nothing of a read only filesystem, which is full from the moment it is mounted", () => {
    expect(
      of([
        withDisks([
          { mount: "/", percent: 18 },
          { mount: "/media/image", fs: "iso9660", percent: 100 },
        ]),
      ]).map((item) => saidOf(item).sentence)
    ).toEqual([]);
  });

  test("reads word for word as today where devboxd reports one disk", () => {
    expect(
      sentences([withDisks([{ mount: "/", percent: 95 }])]).map(
        ({ sentence }) => sentence
      )
    ).toEqual(["Disk is 95% full."]);
    expect(
      of([withDisks([{ mount: "/", percent: 95 }])]).map((item) => keyOf(item))
    ).toEqual(["edge-7/usage/disk"]);
  });
});

test.each(["constructor", "toString", "__proto__"])(
  "a machine named %s does not break the page before its first sample",
  (name) => {
    const parsed = snapshotSchema.parse({
      ...snapshot([machine(name)]),
      backupTroubles: {},
      watched: {},
    });

    expect(attention(parsed, NOW)).toEqual([]);
    expect(isSampled(parsed.history.states[name] ?? "")).toBe(false);
  }
);

const roomy = (
  used: number,
  held: Partial<NonNullable<Machine["storage"]>> = {},
  over: Partial<Machine> = {}
) => {
  const size = 100e9;

  return storing(
    "edge-7",
    { at: new Date(NOW).toISOString(), ...held },
    {
      vitals: {
        cpu: null,
        disk: { total: size, used: used * size },
        load: 0,
        memory: { total: size, used: 0 },
        network: null,
      },
      ...over,
    }
  );
};

const saidOn = (each: Machine) =>
  of([each]).map((item) => {
    const { action, detail } = saidOf(item);

    return [action.kind, detail];
  });

describe("a full disk on a machine that can clear space", () => {
  test("says how much of what can come back, and has the act", () => {
    expect(saidOn(roomy(0.91))).toEqual([
      [
        "clear",
        "10 GB can come back: 3 finished worktrees and package caches.",
      ],
    ]);
  });

  test("keeps its link where what comes back is little and does not end the warning", () => {
    const little = {
      back: 0.9e9,
      goes: [{ back: 0.9e9, count: 1, kind: "npm" }],
    };

    expect(saidOn(roomy(0.91, little))).toEqual([["link", "85 of 93 GiB."]]);
    expect(saidOn(roomy(0.805, little))).toEqual([
      ["clear", "0.9 GB can come back: package caches."],
    ]);
  });

  test("keeps the act while it clears and right after, with nothing to offer", () => {
    const at = new Date(NOW - 60_000).toISOString();

    const last = {
      at,
      back: 1e9,
      run: "run-1",
      stayed: [],
      stayedCount: 0,
      went: [{ back: 1e9, count: 1, kind: "npm" }],
    };

    expect(saidOn(roomy(0.91, { state: "clearing" }))).toEqual([
      ["clear", "85 of 93 GiB."],
    ]);
    expect(saidOn(roomy(0.91, { last }))).toEqual([["clear", "85 of 93 GiB."]]);
  });

  test("keeps its link where the hub may not act for the user", () => {
    const kept = { host: allowing("edge-7", "journal").host };

    expect(saidOn(roomy(0.91, {}, kept)).at(-1)).toEqual([
      "link",
      "85 of 93 GiB.",
    ]);
  });
});

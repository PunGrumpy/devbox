import { describe, expect, test } from "bun:test";

import {
  BAR_COUNT,
  bars,
  countStates,
  daySentences,
  fleetOnline,
  fleetUptime,
  formatRate,
  groupByOs,
  linkSentence,
  networkOf,
  snapshotSchema,
  STATE_LABEL,
  span,
  lastSeen,
  latencyOf,
  t3Sentence,
  upFor,
  uptime,
  vitalsMeters,
  waiting,
} from "@/lib/machines";
import type { Machine, Run, Snapshot, Vitals } from "@/lib/machines";
import { refsOf } from "@/lib/skills";

const base: Machine = {
  apps: [],
  devbox: null,
  here: false,
  rex: null,
  kind: "computer",
  name: "edge-7",
  spoke: null,
  state: "online",
  t3: null,
  tailscale: {
    dns: "edge-7.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "linux",
  },
  chosen: null,
  installed: null,
  runs: null,
  tunnel: null,
  units: null,
  vitals: null,
};

const machine = (over: Partial<Machine>) => ({ ...base, ...over });

describe("span", () => {
  test("uses one short unit", () => {
    expect(span(42_000)).toBe("42s");
    expect(span(5 * 60_000)).toBe("5m");
    expect(span(3 * 3_600_000)).toBe("3h");
    expect(span(12 * 86_400_000)).toBe("12d");
  });

  test("a time in the future reads as now", () => {
    expect(span(-5000)).toBe("0s");
  });
});

describe("bars", () => {
  test("the newest sample lands in the last bar", () => {
    const result = bars("1", 60);
    expect(result).toHaveLength(BAR_COUNT);
    expect(result.at(-1)).toBe("online");
    expect(result.slice(0, -1).every((bar) => bar === "unknown")).toBe(true);
  });

  test("a bar shows the worst state in its half hour", () => {
    const result = bars(`${"1".repeat(29)}0${"1".repeat(30)}`, 60);
    expect(result.slice(-2)).toEqual(["offline", "online"]);
  });

  test("samples a machine was not known in are left out", () => {
    const result = bars(`${" ".repeat(30)}${"1".repeat(30)}`, 60);
    expect(result.slice(-2)).toEqual(["unknown", "online"]);
  });

  test("a day in 24 bars gives each bar an hour", () => {
    const result = bars(`${"1".repeat(59)}0${"1".repeat(60)}`, 60, 24);
    expect(result).toHaveLength(24);
    expect(result.slice(-3)).toEqual(["unknown", "offline", "online"]);
  });
});

const fleetOf = (states: Record<string, string>) =>
  ({
    history: {
      latency: {},
      vitals: {},
      sampleSeconds: 60,
      startedAt: "2026-01-01T00:00:00Z",
      states,
    },
    machines: Object.keys(states).map((name) => machine({ name })),
  }) satisfies Pick<Snapshot, "history" | "machines">;

describe("fleetOnline", () => {
  test("counts the machines online in every sample of each half hour", () => {
    const counts = fleetOnline(
      fleetOf({
        a: "1".repeat(60),
        b: `${"1".repeat(30)}0${"1".repeat(29)}`,
        c: `${" ".repeat(30)}${"0".repeat(30)}`,
      })
    );

    expect(counts).toHaveLength(BAR_COUNT);
    expect(counts.slice(-2)).toEqual([2, 1]);
  });

  test("agrees with each machine's own strip when one drops out for a minute", () => {
    const fleet = fleetOf({
      blip: `${"1".repeat(40)}0${"1".repeat(19)}`,
      ready: "1".repeat(60),
    });

    const strips = Object.values(fleet.history.states).map((states) =>
      bars(states, fleet.history.sampleSeconds)
    );

    expect(strips[0]?.slice(-2)).toEqual(["online", "offline"]);
    expect(fleetOnline(fleet)).toEqual(
      Array.from({ length: BAR_COUNT }, (_, bar) => {
        const shown = strips.map((strip) => strip[bar]);

        return shown.every((state) => state === "unknown")
          ? null
          : shown.filter((state) => state === "online").length;
      })
    );
    expect(fleetOnline(fleet).slice(-2)).toEqual([2, 1]);
  });

  test("the last half hour does not count a machine that dropped out in it, though it is online now", () => {
    const fleet = fleetOf({
      blip: `${"1".repeat(40)}00${"1".repeat(18)}`,
      ready: "1".repeat(60),
    });

    const machines = [
      machine({ name: "blip", state: "online" }),
      machine({ name: "ready", state: "online" }),
    ];

    expect(countStates(machines).online).toBe(2);
    expect(fleetOnline({ ...fleet, machines }).at(-1)).toBe(1);
  });

  test("a half hour no machine was known in has no count", () => {
    const counts = fleetOnline(fleetOf({ a: "1".repeat(30) }));
    expect(counts.slice(-2)).toEqual([null, 1]);
  });

  test("leaves out history the hub keeps for a machine it no longer lists", () => {
    const fleet = fleetOf({ a: "1".repeat(30) });

    const counts = fleetOnline({
      ...fleet,
      history: {
        ...fleet.history,
        states: { a: "1".repeat(30), gone: "1".repeat(30) },
      },
    });

    expect(counts.at(-1)).toBe(1);
  });
});

describe("fleetUptime", () => {
  test("is the share of every known sample across machines that was up, to a tenth of a percent", () => {
    expect(
      fleetUptime(
        fleetOf({
          a: "1".repeat(500),
          b: `${"1".repeat(487)}${"0".repeat(13)}`,
        })
      )
    ).toBeCloseTo(98.7);
  });

  test("says nothing until thirty samples are known", () => {
    expect(fleetUptime(fleetOf({ a: "1".repeat(29) }))).toBeNull();
  });
});

describe("what the page says about a machine", () => {
  const now = Date.parse("2026-11-27T12:00:00Z");

  test("a machine that answered says its version and how long it took", () => {
    const answered = machine({
      state: "online",
      t3: {
        environmentId: "id",
        label: "edge-7",
        latencyMs: 41.7,
        link: null,
        url: "https://edge-7.example.com",
        version: "0.1.13",
      },
    });

    expect(t3Sentence(answered, now)).toBe("T3 Code 0.1.13 answered in 42 ms");
    expect(linkSentence(null, now)).toBe("Not linked for agents.");
  });

  test("a link says its access and the time it has left", () => {
    const link = {
      access: "full-access",
      expiresAt: "2026-12-06T12:00:00Z",
      status: "reachable",
      urls: [],
    };

    expect(linkSentence(link, now)).toBe(
      "Linked for agents with full-access, 9d left."
    );
    expect(linkSentence({ ...link, status: "unreachable" }, now)).toBe(
      "Linked for agents but unreachable, 9d left."
    );
  });

  test("a machine with T3 Code linked but unreachable says T3 Code is not ready, not that it has none", () => {
    const linked = machine({
      state: "online",
      t3: {
        environmentId: "id",
        label: "edge-7",
        latencyMs: null,
        link: {
          access: "full-access",
          expiresAt: "2026-12-06T12:00:00Z",
          status: "unreachable",
          urls: [],
        },
        url: null,
        version: null,
      },
    });

    expect(STATE_LABEL[linked.state]).toBe("Online");
    expect(t3Sentence(linked, now)).toBe("T3 Code is not answering");
    expect(t3Sentence({ ...linked, t3: null }, now)).toBe(
      "On the tailnet, with no T3 Code found"
    );
  });

  test("a machine reads as online whether it runs T3 Code or not, and says how it was set up", () => {
    const without = machine({
      chosen: { agents: ["claude"], apps: ["herdr"], tools: [], skills: [] },
    });

    expect(STATE_LABEL[without.state]).toBe("Online");
    expect(t3Sentence(without, now)).toBe("Set up without T3 Code");

    const chose = machine({
      chosen: {
        agents: ["claude"],
        apps: ["t3", "herdr"],
        tools: [],
        skills: [],
      },
    });

    expect(STATE_LABEL[chose.state]).toBe("Online");
    expect(t3Sentence(chose, now)).toBe(
      "On the tailnet, with no T3 Code found"
    );
  });

  test("an offline machine says when it was last seen", () => {
    const offline = machine({
      state: "offline",
      tailscale: {
        dns: "edge-8.tail1234.ts.net",
        ip: "tailscale-ip-22",
        lastSeen: "2026-11-27T02:00:00Z",
        online: false,
        os: "linux",
      },
    });

    expect(t3Sentence(offline, now)).toBe("Last seen 10h ago");
    expect(lastSeen(offline, now)).toBe("10h ago");
    expect(lastSeen({ ...offline, state: "online" }, now)).toBeNull();
    expect(lastSeen({ ...offline, tailscale: null }, now)).toBeNull();
  });

  test("an offline machine says when the hub last heard from it, on the tailnet or off it, as a tailnet machine says when it was last seen", () => {
    const tailnet = {
      dns: "edge-8.tail1234.ts.net",
      ip: "tailscale-ip-22",
      lastSeen: "2026-11-27T09:00:00Z",
      online: false,
      os: "linux",
    };

    const seen = machine({ state: "offline", tailscale: tailnet });

    const heard = machine({
      lastHeard: "2026-11-27T09:00:00.000Z",
      state: "offline",
      tailscale: null,
    });

    expect(lastSeen(heard, now)).toBe("3h ago");
    expect(lastSeen(heard, now)).toBe(lastSeen(seen, now));
    expect(t3Sentence(heard, now)).toBe(t3Sentence(seen, now));
    expect(
      lastSeen(
        machine({
          lastHeard: "2026-11-27T11:00:00.000Z",
          state: "offline",
          tailscale: tailnet,
        }),
        now
      )
    ).toBe("1h ago");
  });

  test("an offline machine the tailnet saw after the hub last heard from it says the later of the two", () => {
    const seenLater = machine({
      lastHeard: "2026-11-27T07:00:00.000Z",
      state: "offline",
      tailscale: {
        dns: "edge-8.tail1234.ts.net",
        ip: "tailscale-ip-22",
        lastSeen: "2026-11-27T11:00:00Z",
        online: false,
        os: "linux",
      },
    });

    expect(lastSeen(seenLater, now)).toBe("1h ago");
  });
});

describe("waiting", () => {
  test("before the first answer it says what it is waiting for", () => {
    expect(waiting(false)).toBe("Asking the hub for its machines.");
    expect(waiting(true)).toBe("The hub is not answering.");
  });
});

describe("groupByOs", () => {
  test("lists macOS, Windows and Linux in that order, then machines off the tailnet", () => {
    const on = (name: string, os: string) =>
      machine({
        name,
        tailscale: {
          dns: `${name}.tail1234.ts.net`,
          ip: "ip",
          lastSeen: null,
          online: true,
          os,
        },
      });

    const groups = groupByOs([
      on("box", "linux"),
      machine({ name: "cloud", tailscale: null }),
      on("pc", "windows"),
      on("laptop", "macOS"),
      on("nas", "linux"),
    ]);

    expect(
      groups.map(({ label, machines }) => [label, machines.map((m) => m.name)])
    ).toEqual([
      ["macOS", ["laptop"]],
      ["Windows", ["pc"]],
      ["Linux", ["box", "nas"]],
      ["Elsewhere", ["cloud"]],
    ]);
  });
});

describe("countStates", () => {
  test("counts each machine once, under its own state", () => {
    expect(
      countStates([
        machine({ name: "a", state: "online" }),
        machine({ name: "b", state: "online" }),
        machine({ name: "c", state: "online" }),
        machine({ name: "d", state: "offline" }),
      ])
    ).toEqual({ offline: 1, online: 3 });
  });
});

describe("uptime", () => {
  test("says nothing until thirty samples are known", () => {
    expect(uptime("1".repeat(29))).toBeNull();
    expect(uptime(`${" ".repeat(100)}${"1".repeat(29)}`)).toBeNull();
  });

  test("counts online and T3 Code samples as up, and skips unknown ones", () => {
    expect(uptime("1".repeat(40))).toBe(100);
    expect(uptime(`${"1".repeat(20)}${" ".repeat(50)}${"0".repeat(20)}`)).toBe(
      50
    );
    expect(uptime(`${"0".repeat(10)}${"1".repeat(20)}`)).toBe(67);
  });

  test("a machine that dropped for one minute in a day is not called 100% up", () => {
    const day = `${"1".repeat(1439)}0`;

    expect(uptime(day)).toBe(99);
    expect(fleetUptime(fleetOf({ a: day }))).toBeCloseTo(99.9);
  });
});

const running = (version: string | null) =>
  machine({
    state: "online",
    t3: {
      environmentId: "id",
      label: "edge-7",
      latencyMs: 12,
      link: null,
      url: "https://edge-7.example.com",
      version,
    },
  });

describe("daySentences", () => {
  test("names a newer T3 Code only when both versions are known and differ", () => {
    expect(daySentences(running("0.1.13"), "", "0.1.14")).toBe(
      "T3 Code 0.1.14 is out."
    );
    expect(daySentences(running("0.1.14"), "", "0.1.14")).toBe("");
    expect(daySentences(running(null), "", "0.1.14")).toBe("");
    expect(daySentences(running("0.1.13"), "", null)).toBe("");
  });

  test("names no T3 Code that is older than the machine's or the same one spelt with a v", () => {
    expect(daySentences(running("0.10.0"), "", "0.9.4")).toBe("");
    expect(daySentences(running("v0.9.4"), "", "0.9.4")).toBe("");
  });

  test("puts the day before the update", () => {
    expect(daySentences(running("0.1.13"), "1".repeat(60), "0.1.14")).toBe(
      "Online 100% of the last 24 hours. T3 Code 0.1.14 is out."
    );
  });
});

const GB = 1024 ** 3;

const withApps = (fields: {
  apps?: readonly unknown[];
  chosen?: unknown;
  daemon?: unknown;
  devbox?: unknown;
  half?: unknown;
  installed?: unknown;
  lastHeard?: unknown;
  latencyMs?: unknown;
  rex?: unknown;
  runs?: unknown;
  settingUp?: unknown;
  units?: unknown;
  vitals?: unknown;
  workspace?: unknown;
}) =>
  snapshotSchema.parse({
    generatedAt: "2026-12-02T02:49:48Z",
    history: {
      sampleSeconds: 60,
      startedAt: "2026-12-01T02:50:00Z",
      states: {},
    },
    latest: { t3: null },
    machines: [
      {
        here: false,
        kind: "computer",
        name: "edge-7",
        state: "online",
        t3: null,
        tailscale: null,
        ...fields,
      },
    ],
    tailscale: true,
  }).machines[0];

const T3_ANSWERED = {
  environmentId: "env-7",
  label: "edge-7",
  latencyMs: 40,
  link: null,
  url: null,
  version: "0.9.4",
};

const READINGS = {
  cpu: null,
  disk: { total: 2, used: 1 },
  load: 0.1,
  memory: { total: 2, used: 1 },
  network: null,
};

const booted = (bootedAt: string | null) => ({ ...READINGS, bootedAt });

describe("how long a machine has been up", () => {
  const now = Date.parse("2026-12-06T12:00:00Z");

  test("is the time since it booted, in the page's short units, whether T3 Code answers or not", () => {
    expect(
      upFor(machine({ vitals: booted("2026-11-24T12:00:00Z") }), now)
    ).toBe("Up 12d");
    expect(
      upFor(
        machine({ state: "online", vitals: booted("2026-12-06T09:00:00Z") }),
        now
      )
    ).toBe("Up 3h");
  });

  test("is none for an offline machine, or one whose spoke does not say when it booted", () => {
    expect(
      upFor(
        machine({ state: "offline", vitals: booted("2026-11-24T12:00:00Z") }),
        now
      )
    ).toBeNull();
    expect(upFor(machine({ vitals: booted(null) }), now)).toBeNull();
    expect(upFor(machine({ vitals: READINGS }), now)).toBeNull();
    expect(upFor(machine({ vitals: null }), now)).toBeNull();
  });
});

describe("a machine's latency", () => {
  test("is its own while it is online, whether T3 Code answers or not", () => {
    expect(latencyOf(machine({ latencyMs: 12.4, state: "online" }))).toBe(12);
    expect(
      latencyOf(machine({ latencyMs: 9, state: "online", t3: T3_ANSWERED }))
    ).toBe(9);
  });

  test("is T3 Code's answer time from a hub too old to time the machine", () => {
    expect(latencyOf(machine({ state: "online", t3: T3_ANSWERED }))).toBe(40);
  });

  test("is none while its hub has not timed it, however fast T3 Code answered", () => {
    expect(
      latencyOf(machine({ latencyMs: null, state: "online", t3: T3_ANSWERED }))
    ).toBeNull();
  });

  test("is none for a machine that is offline, or that nothing timed", () => {
    expect(latencyOf(machine({ latencyMs: 12, state: "offline" }))).toBeNull();
    expect(latencyOf(machine({ state: "online" }))).toBeNull();
  });

  test("reads from a newer hub, and is absent from an older one or one that sends something else", () => {
    expect(withApps({ latencyMs: 31 })?.latencyMs).toBe(31);
    expect(withApps({ latencyMs: null })?.latencyMs).toBeNull();
    expect(withApps({})?.latencyMs).toBeUndefined();
    expect(withApps({ latencyMs: "fast" })?.latencyMs).toBeUndefined();
  });
});

describe("snapshotSchema", () => {
  test("reads when the hub last heard from a machine, and none from a hub too old to say", () => {
    expect(withApps({ lastHeard: "2026-12-02T01:00:00.000Z" })?.lastHeard).toBe(
      "2026-12-02T01:00:00.000Z"
    );
    expect(withApps({})?.lastHeard ?? null).toBeNull();
    expect(withApps({ lastHeard: 5 })?.lastHeard ?? null).toBeNull();
  });

  test("reads the units devbox keeps running, the daemon's version and the machine's cores", () => {
    const parsed = withApps({
      devbox: { commit: "ac202d2", version: "0.1.0" },
      units: [
        { active: "failed", restarts: 3, unit: "rex.service" },
        { active: "active", unit: "t3code.service" },
        "garbled",
      ],
      vitals: { ...READINGS, cores: 8 },
    });

    expect(parsed?.devbox).toEqual({ commit: "ac202d2", version: "0.1.0" });
    expect(parsed?.units).toEqual([
      { active: "failed", restarts: 3, unit: "rex.service" },
      { active: "active", restarts: 0, unit: "t3code.service" },
    ]);
    expect(parsed?.vitals?.cores).toBe(8);
  });

  test("reads units, the daemon's version and cores as unsaid from a hub or daemon too old to send them", () => {
    const parsed = withApps({ vitals: READINGS });

    expect(parsed?.units).toBeNull();
    expect(parsed?.devbox).toBeNull();
    expect(parsed?.vitals?.cores).toBeUndefined();
    expect(withApps({ devbox: { version: 1 } })?.devbox).toBeNull();
    expect(withApps({ units: "many" })?.units).toBeNull();
    expect(withApps({ units: [] })?.units).toEqual([]);
    expect(
      withApps({ vitals: { ...READINGS, cores: 0 } })?.vitals?.cores
    ).toBeUndefined();
  });

  test("reads a machine where T3 Code answers as online, in its state and its samples", () => {
    const parsed = snapshotSchema.parse({
      generatedAt: "2026-11-27T02:49:48Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-26T02:50:00Z",
        states: { "edge-7": "0212 " },
      },
      latest: { t3: "0.1.14" },
      machines: [
        {
          here: false,
          kind: "computer",
          name: "edge-7",
          state: "t3",
          t3: {
            environmentId: "env-1",
            label: "edge-7",
            latencyMs: 12,
            link: null,
            url: null,
            version: "0.1.14",
          },
          tailscale: null,
        },
      ],
      tailscale: true,
    });

    const [edge] = parsed.machines;

    expect(edge?.state).toBe("online");
    expect(edge === undefined ? null : STATE_LABEL[edge.state]).toBe("Online");
    expect(parsed.history.states["edge-7"]).toBe("0111 ");
  });

  test("parses a snapshot from an older hub without vitals, spoke, key, tunnel or cloudflare", () => {
    const parsed = snapshotSchema.parse({
      generatedAt: "2026-11-27T02:49:48Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-26T02:50:00Z",
        states: { "edge-7": "1" },
      },
      latest: { t3: "0.1.14" },
      machines: [
        {
          here: false,
          kind: "computer",
          name: "edge-7",
          state: "online",
          t3: null,
          tailscale: null,
        },
      ],
      tailscale: true,
    });

    expect(parsed.key).toBeNull();
    expect(parsed.cloudflare).toBeNull();
    expect(parsed.enroll).toBe(false);
    expect(parsed.looping).toEqual({});
    expect(parsed.machines[0]?.vitals).toBeNull();
    expect(parsed.machines[0]?.spoke).toBeNull();
    expect(parsed.machines[0]?.tunnel).toBeNull();
    expect(parsed.machines[0]?.rex).toBeNull();
    expect(parsed.machines[0]?.apps).toEqual([]);
    expect(parsed.machines[0]?.chosen).toBeNull();
  });

  test("keeps vitals, spoke, key, tunnel, cloudflare and looping units when present", () => {
    const parsed = snapshotSchema.parse({
      cloudflare: { kind: "oauth", zone: "example.com" },
      generatedAt: "2026-11-27T02:49:48Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-26T02:50:00Z",
        states: { "edge-7": "1" },
      },
      key: "hub-public-key-sample",
      latest: { t3: "0.1.14" },
      looping: { "edge-7": ["t3code.service"] },
      machines: [
        {
          here: false,
          kind: "vm",
          name: "edge-7",
          spoke: "trusted",
          state: "online",
          t3: null,
          tailscale: null,
          tunnel: { url: "https://t3-edge-7.example.com" },
          vitals: {
            cpu: null,
            disk: { total: 100 * GB, used: 61 * GB },
            load: 0.12,
            memory: { total: 16 * GB, used: Math.round(5.1 * GB) },
            network: null,
          },
        },
      ],
      tailscale: true,
    });

    expect(parsed.key).toBe("hub-public-key-sample");
    expect(parsed.looping).toEqual({ "edge-7": ["t3code.service"] });
    expect(parsed.cloudflare).toEqual({ kind: "oauth", zone: "example.com" });
    expect(parsed.machines[0]?.spoke).toBe("trusted");
    expect(parsed.machines[0]?.tunnel).toEqual({
      url: "https://t3-edge-7.example.com",
    });
    expect(parsed.machines[0]?.vitals?.load).toBeCloseTo(0.12, 5);
  });

  test("reads an older hub's vitals and history as reporting no CPU or network", () => {
    const parsed = snapshotSchema.parse({
      generatedAt: "2026-11-27T02:49:48Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-26T02:50:00Z",
        states: { "edge-7": "22" },
        vitals: {
          "edge-7": { disk: [61, 61], load: [12, 14], memory: [30, 31] },
        },
      },
      machines: [
        {
          here: false,
          kind: "vm",
          name: "edge-7",
          state: "online",
          t3: null,
          tailscale: null,
          vitals: {
            disk: { total: 100 * GB, used: 61 * GB },
            load: 0.12,
            memory: { total: 16 * GB, used: 5 * GB },
          },
        },
      ],
      tailscale: true,
    });

    expect(parsed.machines[0]?.vitals?.cpu).toBeNull();
    expect(parsed.machines[0]?.vitals?.network).toBeNull();
    expect(parsed.history.vitals["edge-7"]?.cpu).toEqual([]);
    expect(parsed.history.vitals["edge-7"]?.network).toEqual([]);
  });

  test("keeps CPU and network, and their day, when the hub sends them", () => {
    const parsed = snapshotSchema.parse({
      generatedAt: "2026-11-27T02:49:48Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-11-26T02:50:00Z",
        states: { "edge-7": "22" },
        vitals: {
          "edge-7": {
            cpu: [40, null],
            disk: [61, 61],
            load: [12, 14],
            memory: [30, 31],
            network: [1200, 3],
          },
        },
      },
      machines: [
        {
          here: false,
          kind: "vm",
          name: "edge-7",
          state: "online",
          t3: null,
          tailscale: null,
          vitals: {
            cpu: 42.5,
            disk: { total: 100 * GB, used: 61 * GB },
            load: 0.12,
            memory: { total: 16 * GB, used: 5 * GB },
            network: { received: 1_200_000, sent: 57_000 },
          },
        },
      ],
      tailscale: true,
    });

    expect(parsed.machines[0]?.vitals?.cpu).toBe(42.5);
    expect(parsed.machines[0]?.vitals?.network).toEqual({
      received: 1_200_000,
      sent: 57_000,
    });
    expect(parsed.history.vitals["edge-7"]?.cpu).toEqual([40, null]);
    expect(parsed.history.vitals["edge-7"]?.network).toEqual([1200, 3]);
  });

  test("keeps a machine's Rex server and apps", () => {
    const parsed = withApps({
      apps: [
        { id: "rex", running: true, version: "0.9.2" },
        { id: "orca", running: false, version: null },
      ],
      rex: {
        address: "https://edge-7-rex.tail1234.ts.net",
        dnsName: "edge-7-rex.tail1234.ts.net",
        sessions: [
          {
            id: "s1",
            label: "api",
            programs: [
              { app: "claude", block: "b1", name: "claude", status: "blocked" },
            ],
          },
        ],
        startedAt: "2026-12-02T01:00:00Z",
        version: "0.9.2",
      },
    });

    expect(parsed?.apps).toEqual([
      { id: "rex", running: true, version: "0.9.2" },
      { id: "orca", running: false, version: null },
    ]);
    expect(parsed?.rex?.sessions[0]?.programs[0]).toEqual({
      app: "claude",
      block: "b1",
      name: "claude",
      status: "blocked",
    });
    expect(parsed?.rex?.dnsName).toBe("edge-7-rex.tail1234.ts.net");
  });

  test("keeps what a machine chose, without an id this page does not know, and its skills as the refs it reports", () => {
    expect(
      withApps({
        chosen: {
          agents: ["claude", "vim"],
          apps: ["herdr"],
          tools: ["go", 7],
          skills: ["tstack"],
          skillRefs: [
            "vercel/turborepo@turborepo",
            "acme/skills",
            "acme/skills@grill-me",
            "Vercel/Turborepo@turborepo",
          ],
        },
      })?.chosen
    ).toEqual({
      agents: ["claude"],
      apps: ["herdr"],
      tools: ["go"],
      skills: refsOf(["vercel/turborepo@turborepo", "acme/skills"]),
    });
  });

  test("drops a skill that is no ref, and keeps the rest", () => {
    expect(
      withApps({
        chosen: {
          agents: [],
          apps: [],
          tools: [],
          skillRefs: ["tstack", "acme/$(id)", 7, "acme/skills@grill-me"],
        },
      })?.chosen?.skills
    ).toEqual(refsOf(["acme/skills@grill-me"]));
  });

  test("reads a spoke from before refs with its other choices kept and its skills unknown, not none, whatever old ids it names", () => {
    const chose = {
      agents: ["claude" as const],
      apps: ["t3" as const, "herdr" as const],
      tools: ["go" as const],
    };

    expect(withApps({ chosen: chose })?.chosen).toEqual({
      ...chose,
      skills: null,
    });
    expect(
      withApps({ chosen: { ...chose, skills: ["tstack"] } })?.chosen
    ).toEqual({ ...chose, skills: null });
    expect(withApps({ chosen: { ...chose, skills: [] } })?.chosen).toEqual({
      ...chose,
      skills: null,
    });
    expect(
      withApps({ chosen: { ...chose, skills: null, skillRefs: [] } })?.chosen
    ).toEqual({ ...chose, skills: [] });
  });

  test("keeps what a machine has installed, without an id this page does not know, and reads none or garbage as unknown", () => {
    expect(
      withApps({
        installed: { agents: ["claude", "kiro"], tools: ["cobol", "go"] },
      })?.installed
    ).toEqual({ agents: ["claude"], tools: ["go"] });
    expect(withApps({})?.installed).toBeNull();
    expect(withApps({ installed: "claude" })?.installed).toBeNull();
  });

  test("keeps tools a machine does not judge as null, not as none installed", () => {
    expect(
      withApps({ installed: { agents: ["claude"], tools: null } })?.installed
    ).toEqual({ agents: ["claude"], tools: null });
  });

  test("reads an app as judged unless its spoke says it could not tell, or says nonsense", () => {
    const apps = withApps({
      apps: [
        { id: "orca", judged: false, running: false, version: null },
        { id: "board", running: true, version: "0.57.0" },
        { id: "herdr", judged: "maybe", running: false, version: "0.4.1" },
      ],
    })?.apps;

    expect(apps?.map(({ id, judged }) => [id, judged !== false])).toEqual([
      ["orca", false],
      ["board", true],
      ["herdr", true],
    ]);
  });

  test("reads a machine as setting itself up only when its hub says so", () => {
    expect(withApps({ settingUp: true })?.settingUp).toBe(true);
    expect(withApps({ settingUp: false })?.settingUp).toBe(false);
    expect(withApps({})?.settingUp).toBeUndefined();
    expect(withApps({ settingUp: "yes" })?.settingUp).toBeUndefined();
  });

  test("reads an install's record from before installs named skills as one that named none", () => {
    const record = {
      agents: ["claude"],
      apps: [],
      host: "edge-8.example.com",
      jump: null,
      name: "edge-8",
      port: 22,
      tools: ["node"],
      user: "pun",
    };

    const runs = withApps({
      runs: [
        {
          endedAt: null,
          id: "20261202T100000000Z-a1b2c3",
          install: record,
          startedAt: "2026-12-02T10:00:00.000Z",
          status: "running",
          tail: [],
          what: "install",
        },
      ],
    })?.runs;

    expect(runs?.[0]?.install).toEqual({ ...record, skills: [] });
  });

  test("reads a choice it cannot parse as unknown, not as nothing chosen", () => {
    expect(withApps({ chosen: "claude" })?.chosen).toBeNull();
    expect(withApps({ chosen: null })?.chosen).toBeNull();
  });

  test("keeps a machine's runs, a status it does not know among them, drops one it cannot read, and reads none from an older hub as null", () => {
    const failed = {
      endedAt: null,
      id: "20261202T100000000Z-a1b2c3",
      startedAt: "2026-12-02T10:00:00.000Z",
      status: "failed",
      tail: ["herdr: install failed"],
      what: "apply",
    } satisfies Run;

    const paused = { ...failed, status: "paused" };

    expect(
      withApps({ runs: [failed, paused, { ...failed, status: 3 }, 7] })?.runs
    ).toEqual([failed, paused]);
    expect(withApps({ runs: [] })?.runs).toEqual([]);
    expect(withApps({})?.runs).toBeNull();
    expect(withApps({ runs: "lots" })?.runs).toBeNull();
  });

  test("a Rex from a spoke without dnsName or labels still parses", () => {
    const parsed = withApps({
      rex: {
        address: null,
        sessions: [{ id: "s1", programs: [{ name: "/usr/bin/vim" }] }],
        startedAt: "2026-12-02T01:00:00Z",
        version: "0.9.2",
      },
    });

    expect(parsed?.rex).toEqual({
      dnsName: null,
      sessions: [
        {
          id: "s1",
          label: null,
          programs: [{ app: null, name: "/usr/bin/vim", status: null }],
        },
      ],
      startedAt: "2026-12-02T01:00:00Z",
      version: "0.9.2",
    });
  });

  test("keeps an app id this page does not know, and drops a Rex or an app it cannot read, not the machine", () => {
    const parsed = withApps({
      apps: [
        { id: "rex", running: true, version: "0.9.2" },
        { id: "zed", running: true, version: "1" },
        { id: 7, running: "yes" },
      ],
      rex: { version: 3 },
    });

    expect(parsed?.name).toBe("edge-7");
    expect(parsed?.rex).toBeNull();
    expect(parsed?.apps).toEqual([
      { id: "rex", running: true, version: "0.9.2" },
      { id: "zed", running: true, version: "1" },
    ]);
  });
});

const usageLevels = (memory: number, disk: number) =>
  vitalsMeters({
    cpu: null,
    disk: { total: 100 * GB, used: disk * GB },
    load: 0,
    memory: { total: 100 * GB, used: memory * GB },
    network: null,
  })
    .slice(1)
    .map(({ level }) => level);

const loadLevel = (load: number) =>
  vitalsMeters({
    load,
    cpu: null,
    disk: { total: 100 * GB, used: 0 },
    memory: { total: 8 * GB, used: 0 },
    network: null,
  })[0]?.level;

describe("vitalsMeters", () => {
  test("prints load as a percent and memory and disk as used of total", () => {
    expect(
      vitalsMeters({
        cpu: null,
        disk: { total: 500 * GB, used: 210 * GB },
        load: 0.61,
        memory: { total: 32 * GB, used: 11 * GB },
        network: null,
      })
    ).toEqual([
      {
        fill: 61,
        key: "load",
        label: "Load",
        level: "ok",
        percent: "61%",
        value: "61%",
      },
      {
        fill: 34,
        key: "memory",
        label: "Memory",
        level: "ok",
        percent: "34%",
        value: "11 of 32 GiB",
      },
      {
        fill: 42,
        key: "disk",
        label: "Disk",
        level: "ok",
        percent: "42%",
        value: "210 of 500 GiB",
      },
    ]);
  });

  test("warns from 80% and calls 95% and above high, by the percent it prints", () => {
    expect(usageLevels(79.4, 79.5)).toEqual(["ok", "warning"]);
    expect(usageLevels(80, 94.4)).toEqual(["warning", "warning"]);
    expect(usageLevels(94.5, 95)).toEqual(["high", "high"]);
  });

  test("calls load high only past all of the machine's cores, and warns from 80%", () => {
    expect([0.79, 0.8, 0.995, 1, 1.01].map(loadLevel)).toEqual([
      "ok",
      "warning",
      "warning",
      "warning",
      "high",
    ]);
  });

  test("fills the track for load above 100% and still prints the real number", () => {
    const [load] = vitalsMeters({
      cpu: null,
      disk: { total: 100 * GB, used: 0 },
      load: 1.25,
      memory: { total: 8 * GB, used: Math.round(0.8 * GB) },
      network: null,
    });

    expect(load).toEqual({
      fill: 100,
      key: "load",
      label: "Load",
      level: "high",
      percent: "125%",
      value: "125%",
    });
  });

  test("keeps one decimal below 10 GiB and whole gigabytes above", () => {
    const [, memory, disk] = vitalsMeters({
      cpu: null,
      disk: { total: 100 * GB, used: 0 },
      load: 0,
      memory: { total: 8 * GB, used: Math.round(0.8 * GB) },
      network: null,
    });

    expect(memory?.value).toBe("0.8 of 8.0 GiB");
    expect(disk).toEqual({
      fill: 0,
      key: "disk",
      label: "Disk",
      level: "ok",
      percent: "0%",
      value: "0.0 of 100 GiB",
    });
  });
});

const reporting = (cpu: number | null, network: Vitals["network"] = null) =>
  ({
    cpu,
    network,
    disk: { total: 100 * GB, used: 0 },
    load: 0.2,
    memory: { total: 100 * GB, used: 0 },
  }) satisfies Vitals;

describe("CPU and network", () => {
  test("CPU is a meter after load, with memory's levels: a warning from 80% and high from 95%", () => {
    const cpuOf = (percent: number) =>
      vitalsMeters(reporting(percent)).find(({ key }) => key === "cpu");

    expect(vitalsMeters(reporting(42.5)).map(({ key }) => key)).toEqual([
      "load",
      "cpu",
      "memory",
      "disk",
    ]);
    expect(cpuOf(42.5)).toEqual({
      fill: 43,
      key: "cpu",
      label: "CPU",
      level: "ok",
      percent: "43%",
      value: "43%",
    });
    expect([79.4, 80, 94.4, 95, 100].map((n) => cpuOf(n)?.level)).toEqual([
      "ok",
      "warning",
      "warning",
      "high",
      "high",
    ]);
  });

  test("a machine that does not report CPU has no CPU meter", () => {
    expect(vitalsMeters(reporting(null)).map(({ key }) => key)).toEqual([
      "load",
      "memory",
      "disk",
    ]);
  });

  test("says a rate in the largest unit that keeps it at 1 or more, by thousands", () => {
    expect(
      [0, 999, 1000, 9949, 57_000, 999_600, 1_234_000, 12_500_000, 3e9].map(
        formatRate
      )
    ).toEqual([
      "0 B/s",
      "999 B/s",
      "1.0 kB/s",
      "9.9 kB/s",
      "57 kB/s",
      "1.0 MB/s",
      "1.2 MB/s",
      "13 MB/s",
      "3.0 GB/s",
    ]);
  });

  test("network is one rate, received and sent together, with each way apart", () => {
    expect(
      networkOf(reporting(10, { received: 1_200_000, sent: 57_000 }))
    ).toEqual({
      label: "Network",
      received: "1.2 MB/s",
      sent: "57 kB/s",
      total: 1_257_000,
      value: "1.3 MB/s",
    });
    expect(networkOf(reporting(10))).toBeNull();
  });
});

describe("what devboxd says of a machine, as a snapshot holds it", () => {
  const DAEMON = { version: "0.2.0" };

  const WORKSPACE = {
    heardAt: "2026-12-02T02:49:00Z",
    missing: null,
    user: "dev",
  };

  test("is read as the hub sends it, beside the rest of the machine", () => {
    const read = withApps({
      daemon: DAEMON,
      devbox: { commit: null, version: "0.2.0" },
      workspace: WORKSPACE,
    });

    expect(read?.daemon).toEqual(DAEMON);
    expect(read?.workspace).toEqual(WORKSPACE);
    expect(read?.devbox).toEqual({ commit: null, version: "0.2.0" });
  });

  test("is absent from a machine a spoke reports, which reads as it did before", () => {
    const devbox = { commit: "a1b2c3d", version: "0.1.0" };
    const read = withApps({ devbox });

    expect(read?.daemon).toBeUndefined();
    expect(read?.workspace).toBeUndefined();
    expect(read).toMatchObject({ devbox, name: "edge-7", state: "online" });
  });

  test("drops only the field whose shape this page does not know", () => {
    const badDaemon = withApps({
      daemon: { version: 7 },
      workspace: WORKSPACE,
    });

    const badWorkspace = withApps({
      daemon: DAEMON,
      workspace: { user: "dev" },
    });

    expect([badDaemon?.daemon, badDaemon?.workspace]).toEqual([
      undefined,
      WORKSPACE,
    ]);
    expect([badWorkspace?.daemon, badWorkspace?.workspace]).toEqual([
      DAEMON,
      undefined,
    ]);
    expect([badDaemon?.name, badWorkspace?.name]).toEqual(["edge-7", "edge-7"]);
  });
});

describe("what the hub says of a workspace's half, as a snapshot holds it", () => {
  const HALF = {
    passedOver: null,
    receivedAt: "2026-12-02T02:49:30Z",
  };

  test("is read as the hub sends it, and a half passed over says why", () => {
    const passedOver = {
      passedOver:
        "the hub passed over the latest half from the workspace, which it cannot read",
      receivedAt: null,
    };

    expect(withApps({ half: HALF })?.half).toEqual(HALF);
    expect(withApps({ half: passedOver })?.half).toEqual(passedOver);
  });

  test("is absent from a machine a spoke reports", () => {
    expect(withApps({})?.half).toBeUndefined();
  });

  test("is dropped alone when its shape is one this page does not know", () => {
    const read = withApps({
      daemon: { version: "0.2.0" },
      half: { receivedAt: 7 },
    });

    expect([read?.half, read?.daemon, read?.name]).toEqual([
      undefined,
      { version: "0.2.0" },
      "edge-7",
    ]);
  });
});

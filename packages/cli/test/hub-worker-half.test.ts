import { describe, expect, test } from "bun:test";

import type { Report } from "@devbox/machine/fleet.ts";
import {
  MAX_HOST_FRAME_BYTES,
  MAX_WORKSPACE_FRAME_BYTES,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import type { WorkspaceHalf } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

import { HALF_TOO_LONG, HALF_UNREADABLE, heard } from "../src/hub/api.ts";
import { enroll, take } from "../src/hub/enroll.ts";
import type { Kv } from "../src/hub/enroll.ts";
import {
  forget,
  keepHalf,
  passOverHalf,
  served,
  tick,
} from "../src/hub/sample.ts";
import type { Attachment } from "../src/hub/sample.ts";
import { memoryKv } from "./support/kv.ts";

const NOW = Date.parse("2026-12-10T12:00:30.000Z");
const MINUTE = 60_000;

const HUB_FINGERPRINT = "hub-fingerprint";

const VITALS = {
  load: 0.12,
  memory: { used: 5_100_000_000, total: 16_000_000_000 },
  disk: { used: 61, total: 100 },
  cpu: null,
  network: null,
};

const SPOKE_SAYS = {
  name: "edge-7",
  trusts: [HUB_FINGERPRINT],
  kind: "computer",
  vitals: VITALS,
  t3: null,
  platform: "linux",
  links: [],
  tailnet: null,
} as const;

const DEVBOXD_SAYS = {
  ...SPOKE_SAYS,
  platform: null,
  devbox: { version: "0.2.0", commit: null },
  daemon: { version: "0.2.0" },
  workspace: {
    user: "dev",
    heardAt: "2026-12-10T12:00:20.000Z",
    missing: null,
  },
} as const;

const reportedBy = (report: Report, receivedAt = NOW) =>
  ({ name: "edge-7", latest: { receivedAt, report } }) satisfies Attachment;

const FROM_DEVBOXD = reportedBy(DEVBOXD_SAYS);
const FROM_SPOKE = reportedBy(SPOKE_SAYS);

const RUN = {
  id: "20261210T120000000Z-a1b2c3",
  what: "apply",
  startedAt: "2026-12-10T12:00:00.000Z",
  endedAt: null,
  status: "running",
  tail: ["installing claude"],
};

const HALF = {
  devbox: { version: "0.3.0", commit: "a1b2c3d" },
  t3: {
    environmentId: "env-7",
    label: "edge-7",
    version: "0.9.4",
    url: null,
    latencyMs: 12,
  },
  platform: "linux",
  links: [],
  rex: null,
  apps: [{ id: "t3", version: "0.9.4", running: true }],
  chosen: {
    agents: ["claude"],
    apps: ["t3"],
    tools: [],
    skills: null,
    skillRefs: [],
  },
  installed: { agents: ["claude"], tools: null },
  runs: [RUN],
  settingUp: false,
  units: [{ unit: "t3code.service", active: "active", restarts: 0 }],
  t3Work: {
    threads: [
      {
        id: "thread-1",
        title: "Move the invoices",
        project: "billing",
        status: "running",
        account: "claude_work",
        model: null,
        updatedAt: "2026-12-10T12:00:00.000Z",
        pullRequest: null,
        parent: null,
      },
    ],
    counts: { waiting: 0, running: 1, failed: 0, idle: 0 },
  },
  otherAgents: {
    agents: [
      {
        id: "0123456789ab",
        agent: "claude",
        app: "herdr",
        place: "Billing",
        title: "Round the totals",
        project: "billing",
        status: "waiting",
        account: null,
        updatedAt: "2026-12-10T12:00:00.000Z",
      },
    ],
    counts: { waiting: 1 },
  },
  accounts: [
    {
      id: "claude_work",
      driver: "claudeAgent",
      name: "Work",
      plan: null,
      signedIn: false,
      limits: [],
      checkedAt: null,
    },
  ],
  backup: {
    last: "failed",
    at: "2026-12-10T03:40:00.000Z",
    workedAt: "2026-12-09T03:41:00.000Z",
  },
  os: { id: "ubuntu", name: "Ubuntu", version: "26.04", t3os: "0.0.5" },
  doctor: {
    checkedAt: "2026-12-10T11:40:00.000Z",
    failed: [{ check: "limits.swap", status: "WARN", detail: "no swap" }],
  },
  users: {
    own: {
      name: "dev",
      admin: true,
      lastLogin: "2026-12-10T09:00:00.000Z",
      keys: {
        listed: [
          {
            type: "ssh-ed25519",
            fingerprint: "SHA256:hoCFY4dnmRPLVz0gqQ42XVKdo1YjNLp8POWegBTiwN0",
            comment: "laptop",
          },
        ],
        more: 0,
      },
    },
    others: [{ name: "mint", admin: false }],
    more: 2,
  },
} satisfies WorkspaceHalf;

const frameOf = (half: WorkspaceHalf) =>
  Schema.encodeSync(WorkspaceFrame)({ kind: "workspace", workspace: half });

const saying = (line: string) =>
  frameOf({ ...HALF, runs: [{ ...RUN, tail: [line] }] });

const frameLong = (bytes: number) =>
  saying("x".repeat(bytes - Buffer.byteLength(saying(""))));

const joinedAs = (kv: Kv, name: string) => {
  take(kv, enroll(kv, name, NOW).code, NOW);
};

const sends = (kv: Kv, frame: string, at = NOW) => {
  const meant = heard({ name: "edge-7", latest: null }, frame, at);

  if (meant.kind === "half") {
    keepHalf(kv, "edge-7", meant.half, meant.receivedAt);
  } else if (meant.kind === "half-passed-over") {
    passOverHalf(kv, "edge-7", meant.why);
  }

  return meant;
};

const machineOf = (kv: Kv, attachment: Attachment, at = NOW) =>
  served(kv, [attachment], at, {
    key: "hub-key",
    fingerprint: HUB_FINGERPRINT,
  }).machines.find(({ name }) => name === "edge-7");

const joinedWithHalf = () => {
  const kv = memoryKv();
  joinedAs(kv, "edge-7");
  sends(kv, frameOf(HALF));

  return kv;
};

describe("a workspace's half", () => {
  test("fills a devboxd report's machine, under the report's own name, trusts, vitals, daemon and workspace", () => {
    const machine = machineOf(joinedWithHalf(), FROM_DEVBOXD);

    expect(machine).toMatchObject({
      name: "edge-7",
      kind: "computer",
      spoke: "trusted",
      state: "t3",
      vitals: VITALS,
      daemon: DEVBOXD_SAYS.daemon,
      workspace: DEVBOXD_SAYS.workspace,
      devbox: HALF.devbox,
      chosen: HALF.chosen,
      installed: HALF.installed,
      runs: HALF.runs,
      units: HALF.units,
      t3Work: HALF.t3Work,
      otherAgents: HALF.otherAgents,
      accounts: HALF.accounts,
      os: HALF.os,
      doctor: HALF.doctor,
      users: HALF.users,
      half: { receivedAt: "2026-12-10T12:00:30.000Z", passedOver: null },
    });
  });

  test("sets none of the report's own fields, whatever it says of them", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    const claiming = JSON.stringify({
      kind: "workspace",
      workspace: {
        ...HALF,
        name: "edge-8",
        kind: "vm",
        trusts: [HUB_FINGERPRINT],
        vitals: { ...VITALS, load: 99 },
        tailnet: { self: null, peers: [] },
        hubMs: 1,
        daemon: { version: "9.9.9" },
        workspace: { user: "root", heardAt: null, missing: "made up" },
        host: { root: true },
      },
    });

    expect(sends(kv, claiming)).toMatchObject({ kind: "half" });

    const machine = machineOf(kv, reportedBy({ ...DEVBOXD_SAYS, trusts: [] }));

    expect(machine).toMatchObject({
      name: "edge-7",
      kind: "computer",
      spoke: "untrusted",
      vitals: VITALS,
      latencyMs: null,
      tailscale: null,
      daemon: DEVBOXD_SAYS.daemon,
      workspace: DEVBOXD_SAYS.workspace,
    });
    expect(machine).not.toHaveProperty("host");
  });

  test("is not merged into a spoke's report under the same name, which is served exactly as before", () => {
    const without = memoryKv();
    joinedAs(without, "edge-7");

    const machine = machineOf(joinedWithHalf(), FROM_SPOKE);

    expect(JSON.stringify(machine)).toBe(
      JSON.stringify(machineOf(without, FROM_SPOKE))
    );
    expect(machine).not.toHaveProperty("half");
    expect(machine?.devbox).toBeNull();
  });

  test("is replaced by the next one, and one that lacks a field leaves devboxd's in its place", () => {
    const kv = joinedWithHalf();
    const { t3, devbox, ...rest } = HALF;
    sends(kv, frameOf(rest), NOW + MINUTE);

    const machine = machineOf(
      kv,
      reportedBy(DEVBOXD_SAYS, NOW + MINUTE),
      NOW + MINUTE
    );

    expect(machine).toMatchObject({
      state: "online",
      devbox: DEVBOXD_SAYS.devbox,
      chosen: HALF.chosen,
      half: { receivedAt: "2026-12-10T12:01:30.000Z", passedOver: null },
    });
  });

  test("feeds the minute's sample, so a workspace's T3 counts as a spoke's did", () => {
    const kv = joinedWithHalf();
    tick(kv, [FROM_DEVBOXD], NOW);

    const withoutHalf = memoryKv();
    joinedAs(withoutHalf, "edge-7");
    tick(withoutHalf, [FROM_DEVBOXD], NOW);

    expect([
      served(kv, [FROM_DEVBOXD], NOW).history.states,
      served(withoutHalf, [FROM_DEVBOXD], NOW).history.states,
    ]).toEqual([{ "edge-7": "2" }, { "edge-7": "1" }]);
  });

  test("longer than the hub reads is passed over, keeps the socket open and the half before, and says why", () => {
    const kv = joinedWithHalf();

    const long = frameOf({
      ...HALF,
      runs: [{ ...RUN, tail: ["x".repeat(MAX_WORKSPACE_FRAME_BYTES)] }],
    });

    expect(sends(kv, long, NOW + MINUTE)).toEqual({
      kind: "half-passed-over",
      why: HALF_TOO_LONG,
    });
    expect(machineOf(kv, FROM_DEVBOXD)).toMatchObject({
      runs: HALF.runs,
      half: {
        receivedAt: "2026-12-10T12:00:30.000Z",
        passedOver: HALF_TOO_LONG,
      },
    });
  });

  test("is told by its bytes: one at the most is kept, and one a byte over is passed over", () => {
    const kv = joinedWithHalf();

    expect(sends(kv, frameLong(MAX_WORKSPACE_FRAME_BYTES)).kind).toBe("half");
    expect(machineOf(kv, FROM_DEVBOXD)?.half?.passedOver).toBeNull();
    expect(sends(kv, frameLong(MAX_WORKSPACE_FRAME_BYTES + 1)).kind).toBe(
      "half-passed-over"
    );
    expect(machineOf(kv, FROM_DEVBOXD)?.half?.passedOver).toBe(HALF_TOO_LONG);
  });

  test("longer than even a host frame is passed over, not refused", () => {
    const kv = joinedWithHalf();

    const huge = JSON.stringify({
      kind: "workspace",
      workspace: { pad: "x".repeat(MAX_HOST_FRAME_BYTES) },
    });

    expect(sends(kv, huge)).toEqual({
      kind: "half-passed-over",
      why: HALF_TOO_LONG,
    });
  });

  test("the hub cannot read is passed over and says so, and the next it reads clears it", () => {
    const kv = joinedWithHalf();

    const odd = JSON.stringify({
      kind: "workspace",
      workspace: { ...HALF, settingUp: "maybe" },
    });

    expect(sends(kv, odd, NOW + MINUTE)).toEqual({
      kind: "half-passed-over",
      why: HALF_UNREADABLE,
    });
    expect(machineOf(kv, FROM_DEVBOXD)?.half?.passedOver).toBe(HALF_UNREADABLE);

    sends(kv, frameOf(HALF), NOW + 2 * MINUTE);

    expect(machineOf(kv, FROM_DEVBOXD)?.half).toEqual({
      receivedAt: "2026-12-10T12:02:30.000Z",
      passedOver: null,
    });
  });

  test("passed over before any was read says so, and fills nothing", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    sends(kv, JSON.stringify({ kind: "workspace", workspace: [] }));

    expect(machineOf(kv, FROM_DEVBOXD)).toMatchObject({
      devbox: DEVBOXD_SAYS.devbox,
      chosen: null,
      half: { receivedAt: null, passedOver: HALF_UNREADABLE },
    });
  });

  test("with a field this hub does not know is read, and the field passed over", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    const newer = JSON.stringify({
      kind: "workspace",
      workspace: { ...HALF, sessions: [{ id: "s-1" }] },
    });

    expect(sends(kv, newer)).toMatchObject({ kind: "half" });
    expect(machineOf(kv, FROM_DEVBOXD)?.chosen).toEqual(HALF.chosen);
  });

  test("is kept for no machine that holds no join token, and goes when its machine is forgotten", () => {
    const stranger = memoryKv();
    sends(stranger, frameOf(HALF));
    joinedAs(stranger, "edge-7");

    const kv = joinedWithHalf();
    forget(kv, "edge-7");
    joinedAs(kv, "edge-7");

    for (const k of [stranger, kv]) {
      const machine = machineOf(k, FROM_DEVBOXD);

      expect(machine?.half).toEqual({ receivedAt: null, passedOver: null });
      expect(machine?.chosen).toBeNull();
    }
  });

  test("longer than any other frame may be, and under its own cap, is kept", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    const long = frameOf({
      ...HALF,
      runs: [{ ...RUN, tail: ["x".repeat(20 * 1024)] }],
    });

    expect(sends(kv, long)).toMatchObject({ kind: "half" });
    expect(machineOf(kv, FROM_DEVBOXD)?.runs?.[0]?.tail[0]).toHaveLength(
      20 * 1024
    );
  });

  test("says nothing of T3 or of any agent once devboxd says the half is missing, and the rest of it is still served", () => {
    const kv = joinedWithHalf();

    const stale = reportedBy({
      ...DEVBOXD_SAYS,
      workspace: {
        ...DEVBOXD_SAYS.workspace,
        missing: "the workspace agent disconnected at 12:00",
      },
    });

    tick(kv, [stale], NOW);

    expect(machineOf(kv, stale)?.t3Work).toBeUndefined();
    expect(machineOf(kv, stale)?.otherAgents).toBeUndefined();
    expect(machineOf(kv, stale)).toMatchObject({
      state: "online",
      t3: null,
      accounts: HALF.accounts,
      chosen: HALF.chosen,
      half: { receivedAt: "2026-12-10T12:00:30.000Z", passedOver: null },
    });
    expect(served(kv, [stale], NOW).history.states).toEqual({ "edge-7": "1" });
  });

  test("writes one row a minute with threads in it, as without them", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");
    const puts: string[] = [];

    const counted = {
      ...kv,
      put: (key: string, value: string) => {
        puts.push(key);
        kv.put(key, value);
      },
    } satisfies Kv;

    for (const minute of [0, 1, 2]) {
      sends(counted, frameOf(HALF), NOW + minute * MINUTE);
    }

    expect(puts).toEqual(["half:edge-7", "half:edge-7", "half:edge-7"]);
  });

  test("passed over again for the same reason writes nothing more", () => {
    const kv = memoryKv();
    joinedAs(kv, "edge-7");

    const puts: string[] = [];

    const counted = {
      ...kv,
      put: (key: string, value: string) => {
        puts.push(key);
        kv.put(key, value);
      },
    } satisfies Kv;

    const unreadable = '{"kind":"workspace","workspace":7}';
    sends(counted, unreadable);
    sends(counted, unreadable, NOW + MINUTE);

    expect(puts).toHaveLength(1);
    expect(machineOf(kv, FROM_DEVBOXD)?.half?.passedOver).toBe(HALF_UNREADABLE);
  });
});

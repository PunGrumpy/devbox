import { describe, expect, test } from "bun:test";
import path from "node:path";

import { reportHere } from "@devbox/daemon/report.ts";
import type { ReportOptions } from "@devbox/daemon/report.ts";
import { fleetSnapshot, Report } from "@devbox/machine/fleet.ts";
import {
  keepable,
  MAX_WORKSPACE_FRAME_BYTES,
  WorkspaceFrame,
} from "@devbox/machine/wire.ts";
import { agentLine, bytesOf } from "@devbox/machine/workspace.ts";
import { DateTime, Option, Schema } from "effect";

import {
  machineRunning,
  running,
  SESSION_AT,
  writeSession,
} from "./support/agents.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";
import { answerOf } from "./support/spoke.ts";
import { halfLineOf, optionsFor, writeT3 } from "./support/t3.ts";

const THAI = "แก้ยอดรวมใบแจ้งหนี้ที่ปัดเศษผิด ".repeat(50);

const crowded = (agents: number, threads: number) => {
  const m = makeMachine();

  running(
    m,
    ...Array.from({ length: agents }, (_, i) => ({
      folder: `/srv/work/${THAI.slice(0, 80)}`,
      name: "claude",
      pid: 1000 + i,
    }))
  );

  for (let i = 0; i < agents; i += 1) {
    writeSession(
      m,
      1000 + i,
      {
        cwd: `/srv/work/${THAI.slice(0, 80)}`,
        name: `${i} ${THAI}`,
        status: i % 20 === 7 ? "waiting" : "busy",
        statusUpdatedAt: SESSION_AT + i,
      },
      ".claude-work"
    );
  }

  writeT3(path.join(m.home, ".t3"), {
    threads: Array.from({ length: threads }, (_, i) => ({
      id: `thread-${i}`,
      runs: [{ status: "running" }],
      title: `${i} ${THAI}`,
    })),
  });

  return m;
};

const halfOf = async (m: FakeMachine) => {
  const line = await halfLineOf(m);
  expect(bytesOf(line)).toBeLessThanOrEqual(MAX_WORKSPACE_FRAME_BYTES);

  return Schema.decodeUnknownSync(WorkspaceFrame)(line).workspace;
};

const frameOf = async (
  m: FakeMachine,
  doctor: ReportOptions["doctor"] = Option.none
) => {
  const { value } = await runWith(
    m,
    reportHere({ ...optionsFor(m), doctor, kind: "vm", trusts: () => [] }, null)
  );

  return value;
};

const statusesOf = (
  others:
    | { readonly agents: readonly { readonly status: string }[] }
    | undefined
) => others?.agents.map(({ status }) => status) ?? [];

describe("agents and threads that do not all fit", () => {
  test("leave a half under its cap, those that wait first and all of them counted", async () => {
    const { otherAgents, t3Work } = await halfOf(crowded(200, 60));

    expect(otherAgents?.counts).toEqual({ waiting: 10, running: 190 });
    expect(statusesOf(otherAgents).length).toBeGreaterThanOrEqual(10);
    expect(statusesOf(otherAgents).length).toBeLessThan(200);

    expect(new Set(statusesOf(otherAgents).slice(0, 10))).toEqual(
      new Set(["waiting"])
    );

    expect(t3Work?.threads.length).toBeGreaterThanOrEqual(20);
  });

  test("leave a report any hub keeps", async () => {
    const frame = await frameOf(crowded(200, 60));
    expect(keepable(frame)).toBe(true);

    const { otherAgents, t3Work } = Schema.decodeUnknownSync(Report)(frame);

    expect(otherAgents?.counts).toEqual({ waiting: 10, running: 190 });
    expect(statusesOf(otherAgents)).toContain("waiting");
    expect(statusesOf(otherAgents)).not.toContain("running");
    expect(t3Work?.threads.length).toBeGreaterThanOrEqual(2);
  });

  test("never leave a report over its limit, however much else it holds", async () => {
    const m = crowded(6, 3);

    const frames = await Promise.all(
      Array.from({ length: 30 }, async (_, i) => {
        const doctor = {
          checkedAt: "2026-12-04T10:00:00.000Z",
          failed: [
            {
              check: "part.1",
              detail: "x".repeat(9600 + i * 60),
              status: "FAIL",
            },
          ],
        };

        return await frameOf(m, () => Option.some(doctor));
      })
    );

    expect(frames.filter((frame) => !keepable(frame))).toEqual([]);
  });

  test("take the room that the threads leave", async () => {
    const { otherAgents } = await halfOf(crowded(40, 0));

    expect(otherAgents?.agents.length).toBeGreaterThan(20);
  });
});

const ONE = { pid: 700, name: "claude", folder: "/srv/work/billing" };

const withOne = () => {
  const m = machineRunning(ONE);
  writeSession(m, 700, { status: "waiting" });

  return m;
};

describe("a machine and a hub of different ages", () => {
  test("agree on an agent when both are new", async () => {
    const m = withOne();
    const spoken = await answerOf(m);
    const half = await halfOf(m);

    expect(half.otherAgents?.counts).toEqual({ waiting: 1 });
    expect(spoken).toMatchObject({ otherAgents: half.otherAgents });
  });

  test("carry it past a devboxd that never heard of it", async () => {
    const line = agentLine(await halfLineOf(withOne()));

    expect(line.kind).toBe("half");
    expect(JSON.stringify(line)).toContain("otherAgents");
  });

  test("leave it out on a machine that shows no processes, as an old devbox does", async () => {
    const half = await halfOf(makeMachine());

    expect(half).not.toHaveProperty("otherAgents");
  });

  test("keep the rest of a half when a later devbox adds words the hub does not know", () => {
    const { workspace } = Schema.decodeUnknownSync(WorkspaceFrame)(
      JSON.stringify({
        kind: "workspace",
        workspace: {
          settingUp: false,
          otherAgents: {
            agents: [
              {
                account: null,
                agent: "a later agent",
                app: "a later app",
                id: "0123456789ab",
                later: { a: 1 },
                place: null,
                project: null,
                status: "a later status",
                title: null,
                updatedAt: null,
              },
            ],
            counts: { "a later status": 1 },
            later: true,
          },
        },
      })
    );

    expect(workspace.settingUp).toBe(false);
    expect(workspace.otherAgents?.agents[0]?.status).toBe("a later status");
  });

  test("give the hub's snapshot the agents a report holds, and none from one without them", async () => {
    const report = Schema.decodeUnknownSync(Report)(await frameOf(withOne()));
    const { otherAgents, ...older } = report;

    const now = DateTime.makeUnsafe(SESSION_AT);

    const machineFrom = (each: Report) =>
      fleetSnapshot([{ receivedAt: now, report: each }], now).machines[0];

    expect(otherAgents?.agents).toHaveLength(1);
    expect(machineFrom(report)?.otherAgents).toEqual(otherAgents);
    expect(machineFrom(older)?.otherAgents).toBeUndefined();
  });
});

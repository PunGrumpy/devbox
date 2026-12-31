import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { machineAgents } from "@/lib/agents";
import { snapshotSchema } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { titleOf } from "@/lib/work";
import { whereOf } from "@/lib/work-found";

const SLOW_MACHINE_MS = 60_000;

let parsed: Machine | undefined;

beforeAll(async () => {
  const ran = Bun.spawn([
    process.execPath,
    path.join(import.meta.dir, "hub-side", "t3-work.ts"),
  ]);

  const snapshot = snapshotSchema.parse(await new Response(ran.stdout).json());
  parsed = snapshot.machines.find(({ name }) => name === "edge-7");
}, SLOW_MACHINE_MS);

describe("T3 Code's database, its settings and the other agents, read on a machine and relayed by devboxd and the hub", () => {
  test("give the page the threads that need a person first, a count by status, and how many it left out", () => {
    const work = parsed?.t3Work;

    expect(work?.counts).toEqual({
      failed: 1,
      idle: 58,
      running: 1,
      waiting: 1,
    });
    expect(work?.threads).toHaveLength(50);
    expect(work?.more).toBe(11);
    expect(work?.unread).toBeNull();
    expect(work?.threads.slice(0, 3)).toEqual([
      {
        account: "claude_work",
        id: "thread:asks/1",
        model: "claude-opus-5-6",
        parent: null,
        project: "billing",
        pullRequest: { number: 214, state: "open" },
        status: "waiting",
        title: "Choose how invites expire",
        updatedAt: "2026-12-28T09:00:00.000Z",
      },
      {
        account: "codex",
        id: "works",
        model: "gpt-5.5",
        parent: "thread:asks/1",
        project: "billing",
        pullRequest: null,
        status: "running",
        title: "Review the page",
        updatedAt: "2026-12-28T09:00:00.000Z",
      },
      {
        account: "claudeAgent",
        id: "broke",
        model: null,
        parent: null,
        project: "billing",
        pullRequest: null,
        status: "failed",
        title: "Move the site",
        updatedAt: "2026-12-28T09:00:00.000Z",
      },
    ]);
  });

  test("give the page each account, with its limits and whether it is signed in", () => {
    expect(
      parsed?.accounts?.map(({ id, limits, name, signedIn }) => [
        id,
        name,
        signedIn,
        limits.map(({ label, usedPercent }) => `${label} ${usedPercent}`),
      ])
    ).toEqual([
      ["claude_work", "Work", true, ["Session 12", "Weekly 96"]],
      ["claude_home", "Home", false, []],
      ["codex", "Codex", true, ["Session 12", "Weekly 96"]],
    ]);
  });

  test("give the page's list an agent for each thread, with a link that opens it in T3 Code", () => {
    const agents = (parsed === undefined ? [] : machineAgents(parsed)).filter(
      ({ host }) => host === "t3"
    );

    expect(agents).toHaveLength(50);
    expect(
      agents
        .slice(0, 3)
        .map(({ app, link, name, session, status, thread }) => [
          app,
          name,
          session.label,
          status,
          thread?.account?.name,
          link,
        ])
    ).toEqual([
      [
        "claude",
        "Claude Code",
        "Choose how invites expire",
        "blocked",
        "Work",
        "https://app.t3.codes/threads/env-7/thread%3Aasks%2F1",
      ],
      [
        "codex",
        "Codex",
        "Review the page",
        "working",
        "Codex",
        "https://app.t3.codes/threads/env-7/works",
      ],
      [
        "claude",
        "Claude Code",
        "Move the site",
        "failed",
        undefined,
        "https://app.t3.codes/threads/env-7/broke",
      ],
    ]);
  });

  test("give the page the agents T3 Code does not run, each with its app and where it is", () => {
    const agents = (parsed === undefined ? [] : machineAgents(parsed)).filter(
      ({ host }) => host !== "t3"
    );

    expect(
      agents.map((agent) => [titleOf(agent), whereOf(agent), agent.status])
    ).toEqual([
      ["Fix the invoice totals", "shop in herdr on edge-7", "blocked"],
      ["Codex", "infra in a terminal on edge-7", "unknown"],
    ]);
  });
});

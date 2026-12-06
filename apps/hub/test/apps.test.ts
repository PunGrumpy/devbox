import { describe, expect, test } from "bun:test";

import { appsOf, attentionShown } from "@/lib/apps";
import type { Machine, Rex } from "@/lib/machines";

const base: Machine = {
  apps: [],
  devbox: null,
  here: false,
  kind: "computer",
  name: "edge-7",
  rex: null,
  spoke: "trusted",
  state: "online",
  t3: null,
  tailscale: null,
  chosen: null,
  installed: null,
  runs: null,
  tunnel: null,
  units: null,
  vitals: null,
};

const rex = (over: Partial<Rex> = {}) => {
  const value: Rex = {
    dnsName: "edge-7-rex.tail1234.ts.net",
    sessions: [],
    startedAt: "2026-12-02T01:00:00Z",
    version: "0.9.2",
    ...over,
  };

  return value;
};

describe("appsOf", () => {
  test("a machine with no apps shows none", () => {
    expect(appsOf(base)).toEqual([]);
  });

  test("leaves T3 Code out, where the hub finds it and where the machine chose it", () => {
    const chose = {
      ...base,
      chosen: { agents: [], apps: ["t3"], tools: [] },
      t3: {
        environmentId: "env-1",
        label: "T3 Code",
        latencyMs: 40,
        link: null,
        url: null,
        version: "0.9.4",
      },
    } satisfies Machine;

    expect(appsOf(chose)).toEqual([]);
  });

  test("lists Rex, herdr and Orca in that order, then an app this page does not know, by its id", () => {
    const apps = appsOf({
      ...base,
      apps: [
        { id: "zed", running: true, version: "1.2" },
        { id: "orca", running: false, version: null },
        { id: "herdr", running: false, version: "0.4.1" },
        { id: "rex", running: true, version: "0.9.2" },
      ],
    });

    expect(
      apps.map(({ id, name, state, version }) => [id, name, state, version])
    ).toEqual([
      ["rex", "Rex", "running", "0.9.2"],
      ["herdr", "herdr", "installed", "0.4.1"],
      ["orca", "Orca", "stopped", null],
      ["zed", "zed", "running", "1.2"],
    ]);
  });

  test("agent-browser keeps no server, so it shows as installed, with its version", () => {
    const [app] = appsOf({
      ...base,
      apps: [{ id: "agent-browser", running: false, version: "0.45.0" }],
    });

    expect(app).toMatchObject({
      id: "agent-browser",
      name: "agent-browser",
      state: "installed",
      version: "0.45.0",
    });
  });

  test("Rex says its sessions and its version", () => {
    const [app] = appsOf({
      ...base,
      rex: rex({
        sessions: [
          { id: "s1", label: "api", programs: [] },
          { id: "s2", label: null, programs: [] },
        ],
      }),
    });

    expect(app).toMatchObject({
      detail: "2 sessions",
      id: "rex",
      state: "running",
      version: "0.9.2",
    });
  });

  test("names each program that waits for you or failed, by its agent's name or its file name", () => {
    const [app] = appsOf({
      ...base,
      rex: rex({
        sessions: [
          {
            id: "s1",
            label: "api",
            programs: [
              { app: "claude", name: "claude", status: "blocked" },
              { app: null, name: "/usr/local/bin/deploy", status: "failed" },
              { app: "codex", name: "codex", status: "working" },
            ],
          },
          {
            id: "s2",
            label: null,
            programs: [{ app: "codex", name: "codex", status: "blocked" }],
          },
        ],
      }),
    });

    expect(app?.attention.map(({ sentence }) => sentence)).toEqual([
      "Claude Code in api is waiting for you",
      "deploy in api failed",
      "Codex is waiting for you",
    ]);
  });
});

const blocked = (count: number) =>
  Array.from({ length: count }, () => ({
    app: "claude",
    name: "claude",
    status: "blocked" as const,
  }));

describe("Rex programs that need you", () => {
  test("the same program waiting in one session is one line with a count", () => {
    const [app] = appsOf({
      ...base,
      rex: rex({
        sessions: [
          {
            id: "s1",
            label: "api",
            programs: [
              ...blocked(12),
              { app: null, name: "/usr/bin/deploy", status: "failed" },
            ],
          },
        ],
      }),
    });

    expect(app?.attention.map(({ sentence }) => sentence)).toEqual([
      "Claude Code in api is waiting for you, 12 times",
      "deploy in api failed",
    ]);
  });

  test("shows five and counts the rest", () => {
    const [app] = appsOf({
      ...base,
      rex: rex({
        sessions: Array.from({ length: 8 }, (_, index) => ({
          id: `s${index}`,
          label: `tab-${index}`,
          programs: blocked(1),
        })),
      }),
    });

    const { more, shown } = attentionShown(app?.attention ?? []);

    expect(shown).toHaveLength(5);
    expect(shown[0]?.sentence).toBe("Claude Code in tab-0 is waiting for you");
    expect(more).toBe(3);
  });
});

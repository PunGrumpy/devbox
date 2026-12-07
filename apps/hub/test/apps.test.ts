import { describe, expect, test } from "bun:test";

import { appsOf, attentionShown, circlesOf } from "@/lib/apps";
import type { AppView } from "@/lib/apps";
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
      chosen: { agents: [], apps: ["t3"], tools: [], skills: [] },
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

const app = (id: string, over: Partial<AppView> = {}) =>
  ({
    attention: [],
    detail: null,
    id,
    name: id,
    state: "running",
    version: null,
    ...over,
  }) satisfies AppView;

const waiting = [
  {
    key: "s1/blocked/claude",
    sentence: "Claude Code is waiting for you",
    status: "blocked",
  },
] as const;

describe("circlesOf", () => {
  test("draws one circle per app, in order, when every app has its own mark", () => {
    const { circles, more } = circlesOf([app("t3"), app("rex"), app("capy")]);

    expect(circles.map(({ id }) => id)).toEqual(["t3", "rex", "capy"]);
    expect(more).toBe(0);
  });

  test("apps that share a mark share one circle", () => {
    const { circles } = circlesOf([
      app("t3"),
      app("agent-browser"),
      app("board"),
    ]);

    expect(circles.map(({ apps }) => apps.map(({ id }) => id))).toEqual([
      ["t3"],
      ["agent-browser", "board"],
    ]);
  });

  test("apps the page has no mark for each keep their own circle", () => {
    const { circles } = circlesOf([app("zed"), app("zig-ls")]);

    expect(circles).toHaveLength(2);
  });

  test("a shared circle is stopped only when every app in it is stopped", () => {
    const some = circlesOf([
      app("agent-browser", { state: "installed" }),
      app("board", { state: "stopped" }),
    ]);

    const every = circlesOf([
      app("agent-browser", { state: "stopped" }),
      app("board", { state: "stopped" }),
    ]);

    expect(some.circles[0]?.stopped).toBe(false);
    expect(every.circles[0]?.stopped).toBe(true);
  });

  test("a circle needs you when any app in it does", () => {
    const { circles } = circlesOf([
      app("t3"),
      app("agent-browser"),
      app("board", { attention: waiting }),
    ]);

    expect(circles.map(({ attention }) => attention)).toEqual([false, true]);
  });

  test("draws three circles at most and counts the apps past them, not the circles", () => {
    const { circles, more } = circlesOf([
      app("t3"),
      app("rex"),
      app("herdr"),
      app("orca"),
      app("agent-browser"),
      app("board"),
    ]);

    expect(circles.map(({ id }) => id)).toEqual(["t3", "rex", "herdr"]);
    expect(more).toBe(3);
  });
});

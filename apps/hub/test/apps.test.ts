import { describe, expect, test } from "bun:test";

import { appsOf } from "@/lib/apps";
import type { Machine, Rex } from "@/lib/machines";

const base: Machine = {
  apps: [],
  here: false,
  kind: "computer",
  name: "edge-7",
  rex: null,
  spoke: "trusted",
  state: "t3",
  t3: null,
  tailscale: null,
  tunnel: null,
  vitals: null,
};

const rex = (over: Partial<Rex> = {}) => {
  const value: Rex = {
    address: "https://edge-7-rex.tail1234.ts.net",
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

  test("Rex says its sessions and links to its address", () => {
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
      url: "https://edge-7-rex.tail1234.ts.net",
      version: "0.9.2",
    });
  });

  test("only an https address becomes a link", () => {
    expect(
      appsOf({
        ...base,
        rex: rex({ address: "http://edge-7-rex.example.com" }),
      })[0]?.url
    ).toBeNull();
    expect(appsOf({ ...base, rex: rex({ address: null }) })[0]?.url).toBeNull();
  });

  test("names each program that waits for you or failed, by its app or its file name", () => {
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
      "claude in api is waiting for you",
      "deploy in api failed",
      "codex is waiting for you",
    ]);
  });
});

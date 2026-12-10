import { describe, expect, test } from "bun:test";

import { Report } from "@devbox/machine/fleet.ts";
import { publicKeyOf, WORKSPACE_OPS } from "@devbox/machine/signed.ts";
import {
  agentLine,
  FromAgent,
  MAX_AGENT_LINE_BYTES,
  ToAgent,
} from "@devbox/machine/workspace.ts";
import type { WorkspaceHalf } from "@devbox/machine/workspace.ts";
import { Option, Schema } from "effect";

import { dashedHubKey } from "./support/keys.ts";

const KEY = publicKeyOf(dashedHubKey());
const HUB = "https://hub.example.com";

const halfWith = (tail: string) =>
  ({
    devbox: { version: "0.2.0", commit: "a1b2c3d" },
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
    runs: [
      {
        id: "20261210T100000000Z-a1b2c3",
        what: "apply",
        startedAt: "2026-12-10T10:00:00.000Z",
        endedAt: null,
        status: "running",
        tail: [tail],
      },
    ],
    settingUp: false,
    units: [{ unit: "t3code.service", active: "active", restarts: 0 }],
  }) satisfies WorkspaceHalf;

const HALF = halfWith("installing claude");

const lineOf = (half: WorkspaceHalf) =>
  Schema.encodeSync(FromAgent)({ kind: "workspace", workspace: half });

const forwardedWith = (
  changed: Partial<Record<"do" | "key" | "hubUrl", string>>
) =>
  JSON.stringify({
    id: "fwd-1",
    do: "apply",
    fields: {},
    key: KEY,
    hubUrl: HUB,
    ...changed,
  });

const readBack = <T>(schema: Schema.Codec<T, string>, value: T) =>
  Schema.decodeUnknownSync(schema)(Schema.encodeSync(schema)(value));

describe("what the workspace agent sends devboxd", () => {
  test("its half reads back as it was written", () => {
    const frame = { kind: "workspace", workspace: HALF } as const;

    expect(readBack(FromAgent, frame)).toEqual(frame);
  });

  test("its answer to a forwarded request reads back as it was written", () => {
    const answer = { id: "fwd-1", status: 202, body: '{"run":"r-1"}' };

    expect(readBack(FromAgent, answer)).toEqual(answer);
  });

  test("its half, under devboxd's own fields, is a report the hub reads", () => {
    const report = {
      ...HALF,
      name: "edge-7",
      kind: "vm",
      trusts: [],
      vitals: {
        load: 0.1,
        memory: { used: 1, total: 2 },
        disk: { used: 1, total: 2 },
        cpu: null,
        network: null,
      },
      tailnet: null,
      hubMs: null,
      daemon: { version: "0.2.0" },
      workspace: { user: "dev", heardAt: null, missing: null },
    } as const;

    expect(readBack(Report, report)).toEqual(report);
  });

  test("a line over 64 KiB is refused before it is parsed, and one at 64 KiB is read", () => {
    const pad = MAX_AGENT_LINE_BYTES - lineOf(halfWith("")).length;
    const longest = lineOf(halfWith("x".repeat(pad)));
    const over = lineOf(halfWith("x".repeat(pad + 1)));

    expect(longest).toHaveLength(MAX_AGENT_LINE_BYTES);
    expect(agentLine(longest)).toMatchObject({ kind: "frame" });
    expect(agentLine(over)).toEqual({ kind: "too-long" });
    expect(agentLine("{".repeat(MAX_AGENT_LINE_BYTES + 1))).toEqual({
      kind: "too-long",
    });
    expect(agentLine("{".repeat(MAX_AGENT_LINE_BYTES))).toEqual({
      kind: "unreadable",
    });
  });

  test("a line counts its bytes, not its characters", () => {
    const wide = "✔".repeat(Math.ceil(MAX_AGENT_LINE_BYTES / 3) + 1);

    expect(wide.length).toBeLessThan(MAX_AGENT_LINE_BYTES);
    expect(agentLine(lineOf(halfWith(wide)))).toEqual({ kind: "too-long" });
  });

  test("a line that is neither a half nor an answer is unreadable", () => {
    expect(
      [
        "",
        "not json",
        JSON.stringify({ kind: "workspace", workspace: { devbox: null } }),
        JSON.stringify({ kind: "host" }),
      ].map((line) => agentLine(line).kind)
    ).toEqual(["unreadable", "unreadable", "unreadable", "unreadable"]);
  });
});

describe("what devboxd forwards to the workspace agent", () => {
  test("each workspace op reads back as it was written, with its fields, key and hub", () => {
    for (const op of WORKSPACE_OPS) {
      const forwarded = {
        id: `fwd-${op}`,
        do: op,
        fields: { url: "https://edge-7.example.com", run: "r-1" },
        key: KEY,
        hubUrl: HUB,
      };

      expect(readBack(ToAgent, forwarded)).toEqual(forwarded);
    }
  });

  test("is never leave, a root op or something made up, and names a hub key", () => {
    expect(
      [
        forwardedWith({ do: "leave" }),
        forwardedWith({ do: "reboot" }),
        forwardedWith({ do: "restart-unit" }),
        forwardedWith({ do: "made-up-op" }),
        forwardedWith({ key: "made-up-key" }),
        forwardedWith({ hubUrl: "http://hub.example.com" }),
      ].map((line) => Option.isNone(Schema.decodeUnknownOption(ToAgent)(line)))
    ).toEqual([true, true, true, true, true, true]);
    expect(
      Option.isSome(Schema.decodeUnknownOption(ToAgent)(forwardedWith({})))
    ).toBe(true);
  });
});

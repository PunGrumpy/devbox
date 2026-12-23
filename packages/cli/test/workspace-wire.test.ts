import { describe, expect, test } from "bun:test";
import { sign } from "node:crypto";

import {
  fingerprint,
  handOut,
  newChallenges,
  publicKeyOf,
  verifyRequest,
} from "@devbox/machine/signed.ts";
import { WorkspaceFrame } from "@devbox/machine/wire.ts";
import type { WorkspaceHalf } from "@devbox/machine/wire.ts";
import {
  AGENT_PROTOCOL,
  agentLine,
  FromAgent,
  MAX_AGENT_LINE_BYTES,
  ToAgent,
} from "@devbox/machine/workspace.ts";
import { Option, Schema } from "effect";

import { dashedHubKey } from "./support/keys.ts";

const PRIVATE_KEY = dashedHubKey();
const KEY = publicKeyOf(PRIVATE_KEY);
const HUB = "https://hub.example.com";
const NOW = Date.parse("2026-12-10T10:00:00.000Z");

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
    backup: {
      last: "failed",
      at: "2026-12-10T03:40:00.000Z",
      workedAt: "2026-12-09T03:41:00.000Z",
    },
  }) satisfies WorkspaceHalf;

const HALF = halfWith("installing claude");

const lineOf = (workspace: WorkspaceHalf) =>
  JSON.stringify({ kind: "workspace", workspace });

const frameOf = (line: string) => {
  const read = agentLine(line);

  if (read.kind !== "half") {
    throw new Error(`the half made no frame: ${read.kind}`);
  }

  return read.frame;
};

const readBack = <T>(schema: Schema.Codec<T, string>, value: T) =>
  Schema.decodeUnknownSync(schema)(Schema.encodeSync(schema)(value));

describe("what the workspace agent sends devboxd", () => {
  test("its hello, its half and its answer each read back as they were written", () => {
    const lines = [
      { kind: "hello", protocol: AGENT_PROTOCOL },
      { kind: "workspace", workspace: HALF },
      { id: "fwd-1", status: 202, body: '{"run":"r-1"}' },
    ] as const;

    for (const line of lines) {
      expect(readBack(FromAgent, line)).toEqual(line);
    }
  });

  test("its hello says the protocol it speaks, and its answer is the answer", () => {
    expect(agentLine(JSON.stringify({ kind: "hello", protocol: 7 }))).toEqual({
      kind: "hello",
      protocol: 7,
    });
    expect(
      agentLine(JSON.stringify({ id: "fwd-1", status: 409, body: "{}" }))
    ).toEqual({
      kind: "answer",
      answer: { id: "fwd-1", status: 409, body: "{}" },
    });
  });

  test("its half becomes a frame the hub reads whole", () => {
    expect(
      Schema.decodeUnknownSync(WorkspaceFrame)(frameOf(lineOf(HALF)))
    ).toEqual({ kind: "workspace", workspace: HALF });
  });

  test("a half with a field this build does not know reaches the hub's frame with it, and so does an empty one", () => {
    const newer = { ...HALF, sessions: [{ id: "s-1", agent: "claude" }] };

    expect(JSON.parse(frameOf(lineOf(newer)))).toEqual({
      kind: "workspace",
      workspace: newer,
    });
    expect(JSON.parse(frameOf(lineOf({})))).toEqual({
      kind: "workspace",
      workspace: {},
    });
  });

  test("a half whose field has a shape this build does not know still reaches the hub's frame", () => {
    const odd = { ...HALF, settingUp: "maybe" };

    expect(
      JSON.parse(frameOf(JSON.stringify({ kind: "workspace", workspace: odd })))
    ).toEqual({
      kind: "workspace",
      workspace: odd,
    });
  });

  test("a line over the cap is refused before it is parsed, and one at the cap is read", () => {
    const pad = MAX_AGENT_LINE_BYTES - lineOf(halfWith("")).length;
    const longest = lineOf(halfWith("x".repeat(pad)));
    const over = lineOf(halfWith("x".repeat(pad + 1)));

    expect(longest).toHaveLength(MAX_AGENT_LINE_BYTES);
    expect(agentLine(longest)).toMatchObject({ kind: "half" });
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

  test("a half at the cap whose frame comes out longer is not sent", () => {
    const head = '{"kind":"workspace","workspace":{"count":1e9,"pad":"';
    const tail = '"}}';
    const pad = "x".repeat(MAX_AGENT_LINE_BYTES - head.length - tail.length);
    const line = `${head}${pad}${tail}`;

    expect(line).toHaveLength(MAX_AGENT_LINE_BYTES);
    expect(agentLine(line)).toEqual({ kind: "half-too-long" });
  });

  test("a line that is no hello, half or answer is unreadable", () => {
    expect(
      [
        "",
        "not json",
        "[]",
        JSON.stringify({ kind: "workspace", workspace: "dev" }),
        JSON.stringify({ kind: "workspace" }),
        JSON.stringify({ kind: "hello", protocol: "1" }),
        JSON.stringify({ kind: "hello", protocol: 1.5 }),
        JSON.stringify({ kind: "host" }),
        JSON.stringify({ id: "fwd-1", nonce: "n" }),
        JSON.stringify({ id: "fwd-1", status: 200 }),
      ].map((line) => agentLine(line).kind)
    ).toEqual(Array.from({ length: 10 }, () => "unreadable"));
  });
});

describe("the half, as the hub reads it", () => {
  test("takes a half that lacks any of its fields", () => {
    const { runs, units, ...older } = HALF;

    expect(
      Schema.decodeUnknownSync(WorkspaceFrame)(lineOf(older)).workspace
    ).toEqual(older);
  });

  test("holds none of devboxd's own fields, whatever the half says of them", () => {
    const claiming = {
      ...HALF,
      name: "edge-8",
      kind: "vm",
      trusts: ["made-up-fingerprint"],
      vitals: null,
      tailnet: null,
      daemon: { version: "9.9.9" },
      workspace: { user: "root", heardAt: null, missing: null },
      host: { root: true },
    };

    expect(
      Schema.decodeUnknownSync(WorkspaceFrame)(lineOf(claiming)).workspace
    ).toEqual(HALF);
  });
});

const signedAndVerified = (fields: Readonly<Record<string, string>>) => {
  const challenges = newChallenges();
  const nonce = handOut(challenges, NOW);

  const body = JSON.stringify({
    ...fields,
    at: new Date(NOW).toISOString(),
    nonce,
  });

  const verdict = verifyRequest(
    {
      body,
      key: fingerprint(KEY),
      signature: sign(null, Buffer.from(body), PRIVATE_KEY).toString(
        "base64url"
      ),
    },
    [KEY],
    { wall: NOW, steady: NOW },
    challenges
  );

  if (!verdict.ok) {
    throw new Error(`the request was refused: ${verdict.why}`);
  }

  return { body, verdict };
};

const forwardedLine = (changed: Partial<Record<"key" | "hubUrl", string>>) =>
  JSON.stringify({
    id: "fwd-1",
    body: "{}",
    key: KEY,
    hubUrl: HUB,
    ...changed,
  });

const Newer = Schema.fromJsonString(Schema.Struct({ newer: Schema.String }));

describe("what devboxd forwards to the workspace agent", () => {
  test("is the signed body byte for byte, with a field this build does not know", () => {
    const { body, verdict } = signedAndVerified({
      apps: "t3",
      newer: "an option from a newer hub",
      do: "apply",
    });

    const forwarded = readBack(ToAgent, {
      id: "fwd-1",
      key: verdict.key,
      hubUrl: HUB,
      body,
    });

    expect(forwarded).toEqual({ id: "fwd-1", key: KEY, hubUrl: HUB, body });
    expect(Schema.decodeUnknownSync(Newer)(forwarded.body).newer).toBe(
      "an option from a newer hub"
    );
  });

  test("carries an op devboxd has never heard of as it was signed", () => {
    const { body, verdict } = signedAndVerified({ do: "sessions" });

    expect(verdict.do).toBe("sessions");
    expect(
      readBack(ToAgent, { id: "fwd-2", key: verdict.key, hubUrl: HUB, body })
        .body
    ).toBe(body);
  });

  test("names a hub key and a hub that devboxd reports to", () => {
    expect(
      [
        forwardedLine({}),
        forwardedLine({ key: "made-up-key" }),
        forwardedLine({ hubUrl: "http://hub.example.com" }),
      ].map((l) => Option.isSome(Schema.decodeUnknownOption(ToAgent)(l)))
    ).toEqual([true, false, false]);
  });
});

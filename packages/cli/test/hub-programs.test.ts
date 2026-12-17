import { describe, expect, test } from "bun:test";

import type { Rex, Snapshot } from "@devbox/machine/snapshot.ts";
import { SpokeAnswer } from "@devbox/machine/vitals.ts";
import type { ProgramState } from "@devbox/machine/vitals.ts";
import { Schema } from "effect";

import { nextPrograms } from "../src/hub/programs.ts";
import type { Programs } from "../src/hub/programs.ts";
import { sentence } from "../src/hub/watch.ts";

const T0 = Date.parse("2026-11-30T12:00:00.000Z");
const MINUTE = 60_000;

type Program = readonly [
  block: string | undefined,
  name: string,
  app: string | null,
  status: ProgramState | null,
];

type Poll = Readonly<Record<string, readonly Program[] | null>>;

const rexOf = (programs: readonly Program[]) =>
  ({
    version: "0.1.0-preview.25",
    startedAt: "2026-11-30T08:00:00.000Z",
    sessions: [
      {
        id: "session:1",
        label: null,
        programs: programs.map(([block, name, app, status]) => ({
          block,
          name,
          app,
          status,
        })),
      },
    ],
    address: null,
    dnsName: null,
  }) satisfies Rex;

const snapshotOf = (minute: number, poll: Poll) =>
  ({
    generatedAt: new Date(T0 + minute * MINUTE).toISOString(),
    tailscale: true,
    machines: Object.entries(poll).map(([name, programs]) => ({
      name,
      here: false,
      kind: "computer",
      state: "online",
      tailscale: null,
      latencyMs: null,
      t3: null,
      vitals: null,
      spoke: null,
      rex: programs === null ? null : rexOf(programs),
      apps: [],
      chosen: null,
      installed: null,
      settingUp: false,
      backup: null,
      units: null,
      devbox: null,
      runs: null,
      lastHeard: null,
    })),
  }) satisfies Snapshot;

const said = (polls: readonly Poll[]) => {
  let programs: Programs | undefined;
  const out: (readonly [number, string])[] = [];

  for (const [minute, poll] of polls.entries()) {
    const next = nextPrograms(programs, snapshotOf(minute, poll));
    ({ programs } = next);
    out.push(...next.notices.map((n) => [minute, sentence(n)] as const));
  }

  return out;
};

const claude = (status: ProgramState | null) =>
  ["block:2", "claude", "claude", status] satisfies Program;

const deploy = (status: ProgramState | null) =>
  ["block:3", "deploy", null, status] satisfies Program;

const on7 = (...programs: Program[]) => ({ "edge-7": programs }) satisfies Poll;

const CASES: [string, Poll[], (readonly [number, string])[]][] = [
  [
    "working to blocked is said",
    [on7(claude("working")), on7(claude("blocked"))],
    [[1, "claude on edge-7 is waiting for you"]],
  ],
  [
    "a program that stays blocked is said once",
    [
      on7(claude("working")),
      on7(claude("blocked")),
      on7(claude("blocked")),
      on7(claude("blocked")),
    ],
    [[1, "claude on edge-7 is waiting for you"]],
  ],
  [
    "blocked, working, then blocked again is said twice",
    [
      on7(claude("working")),
      on7(claude("blocked")),
      on7(claude("working")),
      on7(claude("blocked")),
    ],
    [
      [1, "claude on edge-7 is waiting for you"],
      [3, "claude on edge-7 is waiting for you"],
    ],
  ],
  [
    "a program that fails is said once, by its name when it has no app",
    [on7(deploy("working")), on7(deploy("failed")), on7(deploy("failed"))],
    [[1, "deploy on edge-7 failed"]],
  ],
  [
    "a program that is gone clears, so blocking again is said",
    [on7(claude("blocked")), on7(), on7(claude("blocked"))],
    [[2, "claude on edge-7 is waiting for you"]],
  ],
  [
    "the first poll says nothing",
    [on7(claude("blocked"), deploy("failed"))],
    [],
  ],
  [
    "a program with no status says nothing",
    [on7(claude("working")), on7(claude(null))],
    [],
  ],
  [
    "a change on one machine says nothing about another",
    [
      { "edge-3": [claude("working")], "edge-7": [claude("blocked")] },
      { "edge-3": [claude("blocked")], "edge-7": [claude("blocked")] },
    ],
    [[1, "claude on edge-3 is waiting for you"]],
  ],
  [
    "a Rex that does not answer neither says nor clears",
    [
      on7(claude("working")),
      on7(claude("blocked")),
      { "edge-7": null },
      on7(claude("blocked")),
    ],
    [[1, "claude on edge-7 is waiting for you"]],
  ],
  [
    "a machine missing from a poll neither says nor clears",
    [
      on7(claude("working")),
      on7(claude("blocked")),
      {},
      on7(claude("blocked")),
    ],
    [[1, "claude on edge-7 is waiting for you"]],
  ],
  [
    "a machine whose Rex answers for the first time says nothing",
    [{ "edge-7": null }, on7(claude("blocked"))],
    [],
  ],
  [
    "two programs on one machine are each said",
    [
      on7(claude("working"), deploy("working")),
      on7(claude("blocked"), deploy("failed")),
    ],
    [
      [1, "claude on edge-7 is waiting for you"],
      [1, "deploy on edge-7 failed"],
    ],
  ],
  [
    "a program from a spoke too old to name its block says nothing",
    [
      on7([undefined, "claude", "claude", "working"]),
      on7([undefined, "claude", "claude", "blocked"]),
    ],
    [],
  ],
];

describe("what is said about the programs in Rex terminals", () => {
  test.each(CASES)("%s", (_, polls, expected) => {
    expect(said(polls)).toEqual(expected);
  });

  test("a spoke too old to name its blocks still gives its vitals", () => {
    const answer = Schema.decodeUnknownSync(SpokeAnswer)(
      JSON.stringify({
        kind: "computer",
        vitals: {
          load: 0.1,
          memory: { used: 1, total: 2 },
          disk: { used: 1, total: 2 },
        },
        trusts: [],
        rex: {
          ...rexOf([]),
          sessions: [
            {
              id: "session:1",
              label: null,
              programs: [{ name: "claude", status: "blocked", app: "claude" }],
            },
          ],
        },
      })
    );

    expect(answer.vitals.load).toBeCloseTo(0.1);
  });
});

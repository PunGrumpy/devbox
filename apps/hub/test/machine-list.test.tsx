import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineCard } from "@/components/machine-card";
import { MachineTable } from "@/components/table";
import type { Machine, Run } from "@/lib/machines";
import { DEFAULT_SORT, tableRows } from "@/lib/table";

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: { agents: ["claude"], apps: ["herdr"], tools: ["node"] },
    here: false,
    installed: { agents: ["claude"], tools: ["node"] },
    kind: "computer",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const HISTORY = {
  latency: {},
  sampleSeconds: 60,
  startedAt: "2026-12-02T00:00:00Z",
  states: {},
};

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join("");

const table = (machines: readonly Machine[]) =>
  textOf(
    renderToStaticMarkup(
      <MachineTable
        now={Date.parse("2026-12-02T10:00:00Z")}
        onSort={() => {
          throw new Error("nothing sorts in this test");
        }}
        range={null}
        rows={tableRows(machines, HISTORY)}
        sort={DEFAULT_SORT}
      />
    )
  );

const card = (m: Machine) =>
  textOf(
    renderToStaticMarkup(
      <MachineCard
        bars={[]}
        day=""
        latency={{
          buckets: [],
          generatedAt: "2026-12-02T10:00:00Z",
          percentiles: null,
        }}
        machine={m}
        now={Date.parse("2026-12-02T10:00:00Z")}
      />
    )
  );

const running = {
  endedAt: null,
  id: "20261202T102000000Z-new000",
  startedAt: "2026-12-02T10:20:00.000Z",
  status: "running",
  tail: [],
  what: "apply",
} satisfies Run;

describe("the machine list", () => {
  test("marks a machine that lacks what it chose, by name, and says how many in its accessible name", () => {
    const text = table([
      machine("edge-7", { installed: { agents: [], tools: [] } }),
      machine("edge-8", {
        apps: [{ id: "herdr", running: false, version: null }],
      }),
    ]);

    expect(text).toContain(
      "edge-73 missing, which is missing 3 things it chose"
    );
    expect(text).not.toContain("edge-8 missing");
    expect(text.match(/missing \d things it chose/gu)).toHaveLength(1);
  });

  test("the card says the same beside the machine's name", () => {
    expect(
      card(machine("edge-7", { installed: { agents: [], tools: [] } }))
    ).toContain("3 missing, which is missing 3 things it chose");
  });

  test("shows nothing for what is left over, for an older spoke, while a run goes, or while the machine still sets itself up", () => {
    const text = table([
      machine("edge-7", {
        apps: [{ id: "herdr", running: false, version: null }],
        installed: { agents: ["claude", "codex"], tools: ["node", "go"] },
      }),
      machine("edge-8", { installed: null }),
      machine("edge-9", {
        installed: { agents: [], tools: [] },
        runs: [running],
      }),
      machine("edge-10", {
        installed: { agents: [], tools: [] },
        runs: [{ ...running, endedAt: "2026-12-02T10:21:00Z", status: "ok" }],
        settingUp: true,
      }),
    ]);

    expect(text).not.toContain("missing");
  });
});

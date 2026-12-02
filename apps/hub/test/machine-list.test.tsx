import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineCard } from "@/components/machine-card";
import { MachineTable } from "@/components/table";
import type { Severity } from "@/lib/attention";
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

const table = (
  machines: readonly Machine[],
  marks: ReadonlyMap<string, Severity> = new Map()
) =>
  textOf(
    renderToStaticMarkup(
      <MachineTable
        marks={marks}
        now={Date.parse("2026-12-02T10:00:00Z")}
        onSort={() => {
          throw new Error("nothing sorts in this test");
        }}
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

  test("the mark opens the machine's Setup, outside the Tab order of the table's rows", () => {
    const lacking = machine("edge-7", { installed: { agents: [], tools: [] } });

    const html = renderToStaticMarkup(
      <MachineTable
        marks={new Map()}
        now={Date.parse("2026-12-02T10:00:00Z")}
        onSort={() => {
          throw new Error("nothing sorts in this test");
        }}
        rows={tableRows([lacking], HISTORY)}
        sort={DEFAULT_SORT}
      />
    );

    expect(html).toMatch(
      /<a [^>]*href="#\/machines\/edge-7\/setup"[^>]*tabindex="-1"[^>]*><span aria-hidden="true">3 missing/u
    );
    expect(
      renderToStaticMarkup(
        <MachineCard
          bars={[]}
          day=""
          latency={{
            buckets: [],
            generatedAt: "2026-12-02T10:00:00Z",
            percentiles: null,
          }}
          machine={lacking}
          now={Date.parse("2026-12-02T10:00:00Z")}
        />
      )
    ).toContain('href="#/machines/edge-7/setup"');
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

describe("the machine table", () => {
  test("says a machine is setting itself up while it is, or while a run goes", () => {
    const text = table([
      machine("edge-9", { runs: [running] }),
      machine("edge-10", { settingUp: true, state: "t3" }),
      machine("edge-11", { chosen: null }),
      machine("edge-12", { runs: [running], state: "offline" }),
    ]);

    expect(text.match(/Setting up…/gu)).toHaveLength(2);
    expect(text).toContain("edge-11Online");
    expect(text).toContain("edge-12Offline");
  });

  test("names how much a machine needs you beside its name", () => {
    const text = table(
      [machine("edge-9"), machine("edge-21"), machine("edge-7")],
      new Map<string, Severity>([
        ["edge-9", "urgent"],
        ["edge-21", "info"],
      ])
    );

    expect(text).toContain("edge-9, needs you now");
    expect(text).toContain("edge-21, for your information");
    expect(text).not.toContain("edge-7,");
  });

  test("has no Latency column, which stays on the machine's page", () => {
    expect(table([machine("edge-9")])).not.toContain("Latency");
  });
});

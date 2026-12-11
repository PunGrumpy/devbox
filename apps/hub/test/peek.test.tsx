import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineCard } from "@/components/machine-card";
import { MachineView } from "@/components/machine-view";
import { MachineTable } from "@/components/table";
import {
  latencyBands,
  latencyBuckets,
  latencyPercentiles,
} from "@/lib/latency";
import { bars, latencyNote } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { latencyReadouts, readoutText, stateReadouts } from "@/lib/readout";
import type { Readout } from "@/lib/readout";
import { hrefOf } from "@/lib/route";
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import { dayReadouts, uptimeOf } from "@/lib/uptime";
import { machineUsage } from "@/lib/usage";

const GB = 1024 ** 3;
const NOW = Date.parse("2026-12-02T10:00:00Z");
const DAY = 1440;

const VITALS = {
  cpu: null,
  disk: { total: 200 * GB, used: 194 * GB },
  load: 0.3,
  memory: { total: 32 * GB, used: 26.4 * GB },
  network: null,
} satisfies Machine["vitals"];

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: VITALS,
    ...over,
  }) satisfies Machine;

const FLEET = [machine("edge-7"), machine("edge-9")];

const WATCHED = {
  "edge-7": "2026-10-01T10:00:00Z",
  "edge-9": "2026-10-01T10:00:00Z",
};

const MONTH = uptimeOf("edge-7", [], WATCHED, NOW);

const LATENCY: Snapshot["history"]["latency"] = {
  "edge-7": Array.from({ length: DAY }, () => 40),
  "edge-9": Array.from({ length: DAY }, () => 60),
};

const STATES: Snapshot["history"]["states"] = {
  "edge-7": "1".repeat(DAY),
  "edge-9": "1".repeat(DAY),
};

const flat = (value: number) => Array.from({ length: DAY }, () => value);

const history = {
  latency: LATENCY,
  sampleSeconds: 60,
  startedAt: "2026-12-01T10:00:00Z",
  states: STATES,
  vitals: {
    "edge-7": {
      cpu: [],
      disk: flat(97),
      load: flat(30),
      memory: flat(83),
      network: [],
    },
  },
} satisfies Snapshot["history"];

const snapshot = {
  generatedAt: "2026-12-02T10:00:00Z",
  machines: FLEET,
  history,
} satisfies Pick<Snapshot, "generatedAt" | "history" | "machines">;

const newest = (readouts: readonly Readout[]) =>
  readoutText(readouts.at(-1) ?? { head: "", lines: [] });

const elementsOf = (html: string, selector: string) => {
  const found: { attributes: Map<string, string>; text: string }[] = [];

  new HTMLRewriter()
    .on(selector, {
      element: (element) => {
        found.push({ attributes: new Map(element.attributes), text: "" });
      },
      text: ({ text }) => {
        const last = found.at(-1);

        if (last !== undefined) {
          last.text += text;
        }
      },
    })
    .transform(html);

  return found;
};

const CONTROLS = "a, button, input, select, textarea, [tabindex]";

const tabStopsOf = (html: string) =>
  elementsOf(html, CONTROLS)
    .filter(({ attributes }) => attributes.get("tabindex") !== "-1")
    .map(({ attributes, text }) => attributes.get("aria-label") ?? text);

const tableHtml = () =>
  renderToStaticMarkup(
    <MachineTable
      marks={new Map()}
      now={NOW}
      onSort={() => {
        throw new Error("nothing sorts in this test");
      }}
      rows={tableRows({ machines: FLEET, outages: [], watched: WATCHED }, NOW)}
      sort={DEFAULT_SORT}
    />
  );

const rowsOf = (html: string) =>
  html.slice(html.indexOf("<tbody")).split("<tr").slice(1);

const cellsOf = (row: string) => row.split("<td").slice(1);

describe("a reading or uptime strip in the machine table", () => {
  test("leaves each row one stop for the keyboard, its link", () => {
    const html = tableHtml();

    expect(tabStopsOf(html.slice(html.indexOf("<tbody")))).toHaveLength(1);

    for (const row of rowsOf(html)) {
      expect(elementsOf(row, CONTROLS)).toHaveLength(1);
    }
  });

  test("puts nothing above the row's link, so a click on it is a click on the link to the machine, whatever the button or key held", () => {
    const html = tableHtml();

    for (const [index, row] of rowsOf(html).entries()) {
      const [link] = elementsOf(row, "a");

      expect(link?.attributes.get("href")).toBe(
        hrefOf({
          kind: "machine",
          name: FLEET[index]?.name ?? "",
          tab: "overview",
        })
      );
      expect(link?.attributes.get("class")).toContain("after:absolute");
      expect(link?.attributes.get("class")).toContain("after:w-[100cqw]");

      const cells = cellsOf(row);

      expect(cells.filter((cell) => cell.includes("%"))).toHaveLength(4);

      const lifted = cells
        .flatMap((cell) => elementsOf(cell, "[class]"))
        .flatMap(({ attributes }) => attributes.get("class")?.split(" ") ?? [])
        .filter((name) => name === "relative" || name.startsWith("z-"));

      expect(lifted).toEqual([]);
    }
  });
});

const latencyOf = (name: string) => {
  const samples = LATENCY[name] ?? [];

  return {
    buckets: latencyBuckets(samples, 60),
    percentiles: latencyPercentiles(samples),
    readouts: latencyReadouts(snapshot, [name]),
  };
};

const cardHtml = (full: boolean) => {
  const [first = machine("edge-7")] = FLEET;

  return renderToStaticMarkup(
    full ? (
      <MachineCard
        barReadouts={stateReadouts(snapshot, first.name)}
        bars={bars(STATES[first.name] ?? "", 60)}
        day=""
        latency={latencyOf(first.name)}
        machine={first}
        now={NOW}
      />
    ) : (
      <MachineCard
        barReadouts={[]}
        bars={[]}
        day=""
        latency={{ buckets: [], percentiles: null, readouts: [] }}
        machine={{ ...first, vitals: null }}
        now={NOW}
      />
    )
  );
};

describe("a machine's card", () => {
  test("takes no keyboard stop for its strip, latency or readings", () => {
    expect(tabStopsOf(cardHtml(true))).toEqual(tabStopsOf(cardHtml(false)));
    expect(elementsOf(cardHtml(true), "input")).toEqual([]);
  });

  test("names each reading's meter with its percent and level, and gives the rest as its value", () => {
    const meters = elementsOf(cardHtml(true), "meter").map(({ attributes }) => [
      attributes.get("aria-label"),
      attributes.get("aria-valuetext"),
    ]);

    expect(meters).toEqual([
      [
        "Load, 30%",
        "One-minute load average, 0.30 per core, Warning from 80%, high past 100%",
      ],
      [
        "Memory, 83%, warning",
        "26 of 32 GiB used, Warning from 80%, high from 95%",
      ],
      [
        "Disk, 97%, high",
        "194 of 200 GiB used, Warning from 80%, high from 95%",
      ],
    ]);
  });
});

const page = () => {
  const [first = machine("edge-7")] = FLEET;

  return renderToStaticMarkup(
    <MachineView
      bands={latencyBands([LATENCY[first.name] ?? []], 60)}
      barReadouts={stateReadouts(snapshot, first.name)}
      bars={bars(STATES[first.name] ?? "", 60)}
      day=""
      items={[]}
      latency={latencyOf(first.name)}
      latencyNote={latencyNote(snapshot.history, [first.name])}
      layout={(_, content) => <main>{content}</main>}
      machine={first}
      month={MONTH}
      now={NOW}
      tab="overview"
      uptime={100}
      usage={machineUsage(snapshot, first.name)}
    />
  );
};

describe("a machine's page", () => {
  test("keeps each chart one keyboard stop, named for the machine, that starts at the newest half hour", () => {
    const charts = elementsOf(page(), 'input[type="range"]').map(
      ({ attributes }) => [
        attributes.get("aria-label"),
        attributes.get("aria-valuetext"),
        attributes.get("value"),
      ]
    );

    expect(charts).toEqual([
      [
        "Load on edge-7 over the last 24 hours",
        `${newest(stateReadouts(snapshot, "edge-7")).split(",")[0]}, Average 30%, Peak 30%`,
        "47",
      ],
      [
        "State of edge-7 over the last 30 days",
        newest(MONTH === null ? [] : dayReadouts(MONTH)),
        "29",
      ],
      [
        "State of edge-7 over the last 24 hours",
        newest(stateReadouts(snapshot, "edge-7")),
        "47",
      ],
      [
        "Latency between edge-7 and the hub, p50, p95 and p99, over the last 24 hours",
        newest(latencyReadouts(snapshot, ["edge-7"])),
        "47",
      ],
    ]);
  });

  test("takes no keyboard stop for a fact or a reading, which says all it has, but its copy", () => {
    expect(
      elementsOf(page(), "dd button, dd a, [role=meter] button").filter(
        ({ attributes }) =>
          attributes.get("aria-label")?.startsWith("Copy ") !== true
      )
    ).toEqual([]);
  });
});

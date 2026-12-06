import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MachineView } from "@/components/machine-view";
import { UsagePanel } from "@/components/usage";
import { latencyBands } from "@/lib/latency";
import { bars, NO_HISTORY } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { usageMark } from "@/lib/readout";
import { machineUsage, NO_USAGE, usageBuckets } from "@/lib/usage";

const DAY = 1440;
const GENERATED_AT = new Date(2026, 11, 2, 14, 32).toISOString();
const GB = 1024 ** 3;

const flat = (length: number, value: number | null) =>
  Array.from({ length }, () => value);

const snapshotOf = (
  load: readonly (number | null)[],
  rest: {
    cpu?: (number | null)[];
    disk?: (number | null)[];
    memory?: (number | null)[];
    network?: (number | null)[];
  } = {}
) =>
  ({
    generatedAt: GENERATED_AT,
    history: {
      latency: {},
      sampleSeconds: 60,
      startedAt: GENERATED_AT,
      states: { "edge-7": "1".repeat(load.length) },
      vitals: {
        "edge-7": {
          cpu: rest.cpu ?? [],
          disk: rest.disk ?? flat(load.length, 60),
          load: [...load],
          memory: rest.memory ?? flat(load.length, 40),
          network: rest.network ?? [],
        },
      },
    },
  }) satisfies Pick<Snapshot, "generatedAt" | "history">;

const panel = (snapshot: Pick<Snapshot, "generatedAt" | "history">) =>
  renderToStaticMarkup(
    <UsagePanel
      name="edge-7"
      now={Date.parse(snapshot.generatedAt)}
      sampled={(snapshot.history.states["edge-7"] ?? "").trim() !== ""}
      usage={machineUsage(snapshot, "edge-7")}
    />
  );

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join(" ")
    .replaceAll(/\s+/gu, " ")
    .replaceAll("&#x27;", "'")
    .trim();

const lineOf = (html: string) =>
  /<path class="stroke-current" d="(?<d>[^"]*)"/u.exec(html)?.groups?.d ?? "";

describe("usage buckets", () => {
  test("keep each half hour's mean and peak, and skip samples with no reading", () => {
    const samples = [...flat(29, 30), 60, ...flat(10, null), ...flat(20, 50)];

    const buckets = usageBuckets(samples, 60);

    expect(buckets).toHaveLength(48);
    expect(buckets.at(-2)).toEqual({ average: 31, peak: 60 });
    expect(buckets.at(-1)).toEqual({ average: 50, peak: 50 });
    expect(buckets.slice(0, -2).every((bucket) => bucket === null)).toBe(true);
  });

  test("a half hour with no reading has no bucket, so the line breaks there", () => {
    const samples = [...flat(30, 10), ...flat(30, null), ...flat(30, 20)];

    expect(usageBuckets(samples, 60).slice(-3)).toEqual([
      { average: 10, peak: 10 },
      null,
      { average: 20, peak: 20 },
    ]);
  });
});

describe("the Usage panel", () => {
  const PEAK_AT = DAY - 1 - 27;

  const load = flat(DAY, 30).map((value, index) =>
    index === PEAK_AT ? 84 : value
  );

  test("says the day's mean and peak beside its title", () => {
    const html = panel(snapshotOf(load));

    expect(textOf(html)).toContain("Usage");
    expect(textOf(html)).toContain("avg 30% peak 84%");
    expect(html).toContain('<span class="ml-auto flex gap-3 tabular-nums">');
  });

  test("marks the day's peak and when it fell while nothing is hovered", () => {
    expect(textOf(panel(snapshotOf(load)))).toContain("Peak 84%, 14:05");
  });

  test("names the hovered half hour's mean and peak in the same label", () => {
    const { buckets, summary } = machineUsage(snapshotOf(load), "edge-7").load;

    if (summary === null) {
      throw new Error("the load has samples");
    }

    expect(usageMark("load", summary, buckets, 47)).toBe(
      "Average 32%, peak 84%"
    );
    expect(usageMark("load", summary, buckets, 0)).toBe(
      "Average 30%, peak 30%"
    );
  });

  test("offers Load, CPU, Memory, Disk and Network as one choice, Load first", () => {
    const html = panel(snapshotOf(load));

    expect(html).toContain('aria-label="Reading"');
    expect(textOf(html)).toContain("Load CPU Memory Disk Network");
  });

  test("is a slider named for the reading and the machine", () => {
    expect(panel(snapshotOf(load))).toContain(
      'aria-label="Load on edge-7 over the last 24 hours"'
    );
  });

  test("breaks its line over a gap instead of drawing it to zero", () => {
    const gapped = [...flat(DAY - 90, 30), ...flat(60, null), ...flat(30, 30)];
    const line = lineOf(panel(snapshotOf(gapped)));

    expect(line.match(/M/gu)).toHaveLength(2);
    expect(line).not.toMatch(/ 138(?=[LM]|$)/u);
  });

  test("says a half hour with no reading has no sample, as the other charts do", () => {
    const gapped = [...flat(DAY - 60, 30), ...flat(30, null), ...flat(30, 30)];
    const { readouts } = machineUsage(snapshotOf(gapped), "edge-7").load;

    expect(readouts.at(-2)?.lines).toEqual(["No sample"]);
    expect(readouts.at(-1)?.lines).toEqual(["Average 30%", "Peak 30%"]);
  });

  test("colours the line by the newest reading's level, not the peak's", () => {
    const calm = panel(snapshotOf(load));
    const busy = panel(snapshotOf([...load.slice(1), 90]));
    const over = panel(snapshotOf([...load.slice(1), 130]));

    expect(calm).toContain('<g class="text-soft">');
    expect(busy).toContain('<g class="text-accent">');
    expect(over).toContain('<g class="text-destructive">');
  });

  test("raises its scale for a load past every core, and keeps 100 otherwise", () => {
    expect(textOf(panel(snapshotOf(load)))).toMatch(/^Usage .* 0 50 100 /u);
    expect(textOf(panel(snapshotOf([...load.slice(1), 130])))).toMatch(
      / 0 80 160 /u
    );
  });

  test("draws CPU against 100% with memory's levels", () => {
    const busy = machineUsage(
      snapshotOf(load, { cpu: [...flat(DAY - 1, 20), 90] }),
      "edge-7"
    ).cpu.summary;

    expect(busy).toMatchObject({ level: "warning", max: 100, peak: 90 });
  });

  test("says network as rates, with no level, on a scale in the unit of its peak", () => {
    const network = [
      ...flat(DAY - 60, 400),
      2500,
      ...flat(29, 1200),
      ...flat(30, null),
    ];

    const { buckets, readouts, summary } = machineUsage(
      snapshotOf(load, { network }),
      "edge-7"
    ).network;

    if (summary === null) {
      throw new Error("the network has samples");
    }

    expect(summary).toMatchObject({
      level: "ok",
      max: 4,
      peak: 2500,
      per: 1000,
    });
    expect(readouts.at(-2)?.lines).toEqual([
      "Average 1.2 MB/s",
      "Peak 2.5 MB/s",
    ]);
    expect(readouts.at(-1)?.lines).toEqual(["No sample"]);
    expect(usageMark("network", summary, buckets, null)).toMatch(
      /^Peak 2.5 MB\/s, \d\d:\d\d$/u
    );
  });

  test("keeps a quiet network on a scale of whole kilobytes a second", () => {
    const { summary } = machineUsage(
      snapshotOf(load, { network: flat(DAY, 3) }),
      "edge-7"
    ).network;

    expect(summary).toMatchObject({ average: 3, max: 4, per: 1 });
  });

  test("says in one sentence when the machine reported no usage, and still offers a longer span", () => {
    const html = panel(
      snapshotOf(flat(DAY, null), {
        disk: flat(DAY, null),
        memory: flat(DAY, null),
      })
    );

    expect(textOf(html)).toBe(`Usage 24h 7d 30d ${NO_USAGE}`);
    expect(html).not.toContain("Reading");
  });

  test("offers nothing to choose before the hub has a sample of the machine", () => {
    const html = panel({
      generatedAt: GENERATED_AT,
      history: {
        latency: {},
        sampleSeconds: 60,
        startedAt: GENERATED_AT,
        states: {},
        vitals: {},
      },
    });

    expect(textOf(html)).toBe(`Usage ${NO_HISTORY}`);
  });

  test("keeps the history of a machine that went offline, up to when it left", () => {
    const left = [...flat(DAY - 120, 30), ...flat(120, null)];
    const html = panel(snapshotOf(left));

    expect(textOf(html)).toContain("avg 30% peak 30%");
    expect(lineOf(html)).not.toBe("");
  });
});

const machine = {
  apps: [],
  chosen: null,
  devbox: null,
  here: false,
  installed: null,
  kind: "vm",
  name: "edge-7",
  rex: null,
  runs: null,
  spoke: "trusted",
  state: "online",
  t3: null,
  tailscale: null,
  tunnel: null,
  units: null,
  vitals: {
    cpu: null,
    disk: { total: 100 * GB, used: 60 * GB },
    load: 0.3,
    memory: { total: 100 * GB, used: 40 * GB },
    network: null,
  },
} satisfies Machine;

const page = (snapshot: Pick<Snapshot, "generatedAt" | "history">) =>
  renderToStaticMarkup(
    <MachineView
      bands={latencyBands([], 60)}
      barReadouts={[]}
      bars={bars(snapshot.history.states["edge-7"] ?? "", 60)}
      day=""
      items={[]}
      latency={{ buckets: [], percentiles: null, readouts: [] }}
      latencyNote=""
      machine={machine}
      now={Date.parse(GENERATED_AT)}
      tab="overview"
      uptime={null}
      usage={machineUsage(snapshot, "edge-7")}
    />
  );

const tileOf = (html: string, label: string) =>
  new RegExp(`<dt[^>]*>${label}</dt><dd[^>]*>(.*?)</dd>`, "u").exec(
    html
  )?.[1] ?? "";

const overview = (m: Machine) =>
  renderToStaticMarkup(
    <MachineView
      bands={latencyBands([], 60)}
      barReadouts={[]}
      bars={[]}
      day=""
      items={[]}
      latency={{ buckets: [], percentiles: null, readouts: [] }}
      latencyNote=""
      machine={m}
      now={Date.parse(GENERATED_AT)}
      tab="overview"
      uptime={null}
      usage={machineUsage(snapshotOf([]), "edge-7")}
    />
  );

describe("a machine's vitals tiles", () => {
  test("draw the reading's day under its number, hidden from assistive tech", () => {
    const html = page(snapshotOf(flat(DAY, 30)));

    for (const label of ["Load", "Memory", "Disk"]) {
      expect(tileOf(html, label)).toMatch(/<svg aria-hidden="true"[^>]*>/u);
    }

    expect(tileOf(html, "Load")).not.toContain("<input");
  });

  test("show CPU as a percent and network as a rate, and a dash for either a machine does not report", () => {
    const reporting = {
      ...machine,
      vitals: {
        ...machine.vitals,
        cpu: 42.5,
        network: { received: 1_200_000, sent: 57_000 },
      },
    };

    expect(textOf(tileOf(overview(reporting), "CPU"))).toStartWith("43%");
    expect(textOf(tileOf(overview(reporting), "Network"))).toBe(
      "1.3 MB/s Received 1.2 MB/s, Sent 57 kB/s"
    );
    expect(textOf(tileOf(overview(machine), "CPU"))).toBe("–");
    expect(textOf(tileOf(overview(machine), "Network"))).toBe("–");
    expect(textOf(tileOf(overview(machine), "Memory"))).toContain("40%");
  });

  test("draw nothing under the number before the hub has a sample", () => {
    const html = page({
      generatedAt: GENERATED_AT,
      history: {
        latency: {},
        sampleSeconds: 60,
        startedAt: GENERATED_AT,
        states: {},
        vitals: {},
      },
    });

    expect(tileOf(html, "Memory")).not.toContain("<svg");
    expect(textOf(html)).toContain(NO_HISTORY);
    expect(textOf(html)).not.toContain(NO_USAGE);
  });
});

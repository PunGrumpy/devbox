import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { Usage } from "@/components/usage";
import { latencyBands, latencyPercentiles } from "@/lib/latency";
import { isSampled, NO_HISTORY } from "@/lib/machines";
import type { Host, Machine, Snapshot } from "@/lib/machines";
import { behindOf } from "@/lib/readings";
import type { LatencyDay } from "@/lib/readings";
import { latencyReadouts } from "@/lib/readout";
import { machineUsage, usageBuckets } from "@/lib/usage";

const DAY = 1440;
const GENERATED_AT = new Date(2026, 11, 2, 14, 32).toISOString();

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

const machine = (over: Partial<Machine> = {}) =>
  ({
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
    vitals: null,
    ...over,
  }) satisfies Machine;

const NO_LATENCY = {
  bands: latencyBands([[]], 60),
  note: NO_HISTORY,
  percentiles: null,
  readouts: [],
};

interface Shown {
  latency?: LatencyDay;
  machine?: Machine;
}

const panel = (
  snapshot: Pick<Snapshot, "generatedAt" | "history">,
  { latency = NO_LATENCY, machine: shown = machine() }: Shown = {}
) =>
  renderToStaticMarkup(
    <Usage
      latency={latency}
      machine={shown}
      now={Date.parse(snapshot.generatedAt)}
      sampled={isSampled(snapshot.history.states["edge-7"] ?? "")}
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

const toneOf = (html: string) =>
  /<svg[^>]*class="[^"]*overflow-visible (?<tone>[^" ]*)"/u.exec(html)?.groups
    ?.tone;

const HOST: Host = {
  disks: [],
  ops: [],
  ports: [
    { address: "0.0.0.0", port: 443, process: null, protocol: "tcp" },
    { address: "0.0.0.0", port: 22, process: "sshd", protocol: "tcp" },
  ],
  processes: [
    { cpu: 0.4, memory: 3 * 1024 ** 3, name: "postgres", pid: 1, user: "db" },
    { cpu: 42, memory: 1024 ** 2, name: "node", pid: 2, user: "dev" },
  ],
  receivedAt: GENERATED_AT,
  root: true,
  services: [],
  swap: null,
  updates: null,
};

const topOf = (load: readonly (number | null)[]) =>
  machineUsage(snapshotOf(load), "edge-7").load.summary?.max;

const isStop = (html: string) =>
  /role="tabpanel"[^>]*tabindex="0"/iu.test(html);

describe("a machine's Usage", () => {
  const PEAK_AT = DAY - 1 - 27;

  const memory = flat(DAY, 30).map((value, index) =>
    index === PEAK_AT ? 84 : value
  );

  const memoryOf = (values: readonly (number | null)[]) =>
    snapshotOf(flat(DAY, 20), { memory: [...values] });

  test("says the day's mean, and its peak and when it fell", () => {
    expect(textOf(panel(memoryOf(memory)))).toContain(
      "Average 30%, peak 84% at 14:05"
    );
  });

  test("is one chart, named for the reading, the machine and the span, with a tab for every reading", () => {
    const html = panel(memoryOf(memory));

    expect(html.match(/type="range"/gu)).toHaveLength(1);
    expect(html).toContain(
      'aria-label="Memory on edge-7 over the last 24 hours"'
    );
    expect(
      [...html.matchAll(/data-reading="(?<key>[a-z]+)"/gu)].map(
        ({ groups }) => groups?.key
      )
    ).toEqual(["memory", "disk", "load", "latency"]);
  });

  test("breaks its line over a gap instead of drawing it to zero", () => {
    const gapped = [...flat(DAY - 90, 30), ...flat(60, null), ...flat(30, 30)];
    const line = lineOf(panel(memoryOf(gapped)));

    expect(line.match(/M/gu)).toHaveLength(2);
    expect(line).not.toMatch(/ 220(?=[LM]|$)/u);
  });

  test("says a half hour with no reading has no sample, as the other charts do", () => {
    const gapped = [...flat(DAY - 60, 30), ...flat(30, null), ...flat(30, 30)];
    const { readouts } = machineUsage(snapshotOf(gapped), "edge-7").load;

    expect(readouts.at(-2)?.lines).toEqual(["No sample"]);
    expect(readouts.at(-1)?.lines).toEqual(["Average 30%", "Peak 30%"]);
  });

  test("colours the line by the newest reading's level, not the peak's", () => {
    expect(toneOf(panel(memoryOf(memory)))).toBe("text-muted");
    expect(toneOf(panel(memoryOf([...memory.slice(1), 90])))).toBe(
      "text-severity-warning"
    );
    expect(toneOf(panel(memoryOf([...memory.slice(1), 97])))).toBe(
      "text-destructive"
    );
  });

  test("says its scale in the reading's unit", () => {
    expect(textOf(panel(memoryOf(memory)))).toContain(" 100% 50% ");
  });

  test("raises its scale for a load past every core, and keeps 100 otherwise", () => {
    expect(topOf(memory)).toBe(100);
    expect(topOf([...memory.slice(1), 130])).toBe(160);
  });

  test("draws CPU against 100% with memory's levels", () => {
    const busy = machineUsage(
      snapshotOf(memory, { cpu: [...flat(DAY - 1, 20), 90] }),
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

    const { readouts, summary } = machineUsage(
      snapshotOf(memory, { network }),
      "edge-7"
    ).network;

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
  });

  test("keeps a quiet network on a scale of whole kilobytes a second", () => {
    const { summary } = machineUsage(
      snapshotOf(memory, { network: flat(DAY, 3) }),
      "edge-7"
    ).network;

    expect(summary).toMatchObject({ average: 3, max: 4, per: 1 });
  });

  test("draws latency as its median, with the p95 over it", () => {
    const samples = [...flat(DAY - 30, 40), ...flat(27, 40), ...flat(3, 80)];
    const empty = flat(DAY, null);

    const snapshot = snapshotOf(empty, {
      disk: [...empty],
      memory: [...empty],
    });

    const html = panel(snapshot, {
      latency: {
        bands: latencyBands([samples], 60),
        note: NO_HISTORY,
        percentiles: latencyPercentiles(samples),
        readouts: latencyReadouts(
          {
            ...snapshot,
            history: { ...snapshot.history, latency: { "edge-7": samples } },
          },
          ["edge-7"]
        ),
      },
      machine: machine({ latencyMs: 41 }),
    });

    expect(textOf(html)).toContain("Latency 41 ms Median 40 ms, p95 40 ms");
    expect(html).toContain(
      'aria-label="Latency on edge-7 over the last 24 hours"'
    );
  });

  test("says in one sentence when the machine reported no usage, and still offers a longer span", () => {
    const html = panel(
      snapshotOf(flat(DAY, null), {
        disk: flat(DAY, null),
        memory: flat(DAY, null),
      }),
      { machine: machine({ state: "offline" }) }
    );

    expect(textOf(html)).toBe(
      "Usage 24h 7d 30d Offline, so its daemon sends no readings."
    );
  });

  test("offers no span before the hub has a sample of the machine, but says what it reads now", () => {
    const html = panel(
      {
        generatedAt: GENERATED_AT,
        history: {
          latency: {},
          sampleSeconds: 60,
          startedAt: GENERATED_AT,
          states: {},
          vitals: {},
        },
      },
      {
        machine: machine({
          vitals: {
            cpu: 12,
            disk: { total: 100, used: 40 },
            load: 0.2,
            memory: { total: 100, used: 30 },
            network: null,
          },
        }),
      }
    );

    expect(textOf(html)).toContain("Usage CPU 12% Memory 30%");
    expect(textOf(html)).toContain(NO_HISTORY);
    expect(html).not.toContain('aria-label="Span"');
  });

  test("is a stop for Tab around the chart only while it has a sentence in the chart's place", () => {
    const drawn = panel(memoryOf(flat(DAY, 30)));

    const empty = panel(memoryOf([]), {
      machine: machine({
        vitals: {
          cpu: 12,
          disk: { total: 100, used: 40 },
          load: 0.2,
          memory: { total: 100, used: 30 },
          network: null,
        },
      }),
    });

    expect(drawn).toContain('type="range"');
    expect(isStop(drawn)).toBe(false);
    expect(empty).not.toContain('type="range"');
    expect(isStop(empty)).toBe(true);
  });

  test("keeps the history of a machine that went offline, up to when it left, and says nothing is read now", () => {
    const left = [...flat(DAY - 120, 30), ...flat(120, null)];

    const html = panel(memoryOf(left), {
      machine: machine({ state: "offline" }),
    });

    expect(textOf(html)).toContain("Memory – Unknown");
    expect(textOf(html)).toContain("Average 30%, peak 30%");
    expect(lineOf(html)).not.toBe("");
  });
});

describe("what is behind a reading", () => {
  const m = machine({ host: HOST });

  const namesOf = (key: Parameters<typeof behindOf>[1]) =>
    behindOf(m, key)?.lines.map(({ name, value }) => [name, value]);

  test("is the processes that use the most of it, or the ports that listen", () => {
    expect(namesOf("cpu")).toEqual([
      ["node", "42%"],
      ["postgres", "0.4%"],
    ]);
    expect(namesOf("memory")?.[0]?.[0]).toBe("postgres");
    expect(namesOf("network")).toEqual([
      ["sshd", "22"],
      ["Unknown process", "443"],
    ]);
  });

  test("is nothing where devboxd sends none of it", () => {
    expect(behindOf(machine(), "cpu")).toBeNull();
    expect(
      behindOf(machine({ host: { ...HOST, ports: [] } }), "network")
    ).toBeNull();
    expect(behindOf(m, "latency")).toBeNull();
  });
});

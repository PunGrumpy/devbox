import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { UsageView } from "@/components/usage";
import { latencyBands } from "@/lib/latency";
import { NO_HISTORY } from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { requestMonth } from "@/lib/month";
import type { Month, MonthAnswer } from "@/lib/month";
import {
  LATENCY_DAY_ONLY,
  MONTH_ASKED,
  MONTH_FAILED,
  readingsOf,
} from "@/lib/readings";
import { dayTime } from "@/lib/readout";
import { machineUsage, noUsageIn, spanUsage } from "@/lib/usage";
import type { SpanKey } from "@/lib/usage";

const HOUR = 3_600_000;
const NOW = new Date(2026, 11, 2, 14, 32).getTime();
const HOUR_AT = new Date(2026, 11, 2, 14).getTime();

const flat = (length: number, value: number | null) =>
  Array.from({ length }, () => value);

const hours = (average: readonly (number | null)[], peak = average) => ({
  average: [...average],
  peak: [...peak],
});

const monthOf = (
  memory: { average: (number | null)[]; peak: (number | null)[] },
  name = "edge-7"
) =>
  ({
    hourAt: new Date(HOUR_AT).toISOString(),
    vitals: {
      [name]: {
        memory,
        cpu: hours(memory.average.map(() => null)),
        disk: hours(memory.average.map(() => 60)),
        load: hours(memory.average.map(() => 40)),
        network: hours(memory.average.map(() => null)),
      },
    },
  }) satisfies Month;

const day = {
  generatedAt: new Date(NOW).toISOString(),
  history: {
    latency: {},
    sampleSeconds: 60,
    startedAt: new Date(NOW).toISOString(),
    states: { "edge-7": "1".repeat(60) },
    vitals: {
      "edge-7": {
        cpu: [],
        disk: flat(60, 60),
        load: flat(60, 20),
        memory: flat(60, 40),
        network: [],
      },
    },
  },
} satisfies Pick<Snapshot, "generatedAt" | "history">;

const read = (month: Month) => ({ kind: "read", month }) satisfies MonthAnswer;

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

const propsOf = (span: SpanKey, month: MonthAnswer) => ({
  month,
  span,
  latency: NO_LATENCY,
  machine: machine({ latencyMs: 12 }),
  now: NOW,
  sampled: true,
  usage: machineUsage(day, "edge-7"),
});

const view = (span: SpanKey, month: MonthAnswer) =>
  renderToStaticMarkup(<UsageView {...propsOf(span, month)} />);

const textOf = (html: string) =>
  html
    .split(/[<>]/u)
    .filter((_, i) => i % 2 === 0)
    .join(" ")
    .replaceAll(/\s+/gu, " ")
    .trim();

const lineOf = (html: string) =>
  /<path class="stroke-current" d="(?<d>[^"]*)"/u.exec(html)?.groups?.d ?? "";

describe("a week of usage", () => {
  test("is 84 buckets of two hours, each the mean of its hours' means and the highest peak", () => {
    const memory = hours(
      [...flat(166, 10), 20, 40],
      [...flat(166, 15), 30, 90]
    );

    const { buckets, readouts, summary } = spanUsage(
      monthOf(memory),
      "edge-7",
      "week",
      NOW
    ).memory;

    expect(buckets).toHaveLength(84);
    expect(buckets.at(-1)).toEqual({ average: 30, peak: 90 });
    expect(buckets.at(0)).toEqual({ average: 10, peak: 15 });
    expect(readouts.at(-1)).toEqual({
      head: "Dec 2 13:00 to 14:32",
      lines: ["Average 30%", "Peak 90%"],
    });
    expect(readouts.at(0)?.head).toBe("Nov 25 15:00 to 17:00");
    expect(summary).toMatchObject({ average: 10, peak: 90 });
    expect(summary?.peakAt).toBe(HOUR_AT);
  });

  test("of a machine the hub has kept a few hours of draws only those hours, at the right", () => {
    const memory = hours([30, null, 50]);
    const usage = spanUsage(monthOf(memory), "edge-7", "week", NOW).memory;

    expect(usage.buckets.slice(0, -2).every((b) => b === null)).toBe(true);
    expect(usage.buckets.slice(-2)).toEqual([
      { average: 30, peak: 30 },
      { average: 50, peak: 50 },
    ]);
    expect(usage.readouts.at(0)?.lines).toEqual(["No sample"]);
    expect(usage.summary).toMatchObject({ average: 40, peak: 50 });

    const line = lineOf(view("week", read(monthOf(memory))));
    expect(line).not.toBe("");
    expect(Number(/^M(?<x>[\d.]+)/u.exec(line)?.groups?.x)).toBeGreaterThan(
      950
    );
  });

  test("names the span, labels its axis in days, and marks the peak with its day", () => {
    const memory = hours([...flat(100, 20), 70, ...flat(67, 20)]);
    const html = view("week", read(monthOf(memory)));

    expect(html).toContain(
      'aria-label="Memory on edge-7 over the last 7 days"'
    );
    expect(textOf(html)).toContain("7d 6d 5d 4d 3d 2d 1d now");
    expect(textOf(html)).toContain(
      `Average 20%, peak 70% on ${dayTime(HOUR_AT - 67 * HOUR)}`
    );
  });
});

describe("a month of usage", () => {
  test("is 120 buckets of six hours over 30 days, its axis in days", () => {
    const memory = hours(flat(720, 35));
    const html = view("month", read(monthOf(memory)));
    const usage = spanUsage(monthOf(memory), "edge-7", "month", NOW).memory;

    expect(usage.buckets).toHaveLength(120);
    expect(usage.readouts.at(-1)?.head).toBe("Dec 2 09:00 to 14:32");
    expect(textOf(html)).toContain("30d 25d 20d 15d 10d 5d now");
    expect(html).toContain(
      'aria-label="Memory on edge-7 over the last 30 days"'
    );
  });

  test("keeps only the last week of the month in the week", () => {
    const memory = hours([...flat(552, 90), ...flat(168, 10)]);

    expect(
      spanUsage(monthOf(memory), "edge-7", "week", NOW).memory.summary
    ).toMatchObject({ average: 10, peak: 10 });
    expect(
      spanUsage(monthOf(memory), "edge-7", "month", NOW).memory.summary
    ).toMatchObject({ average: 71, peak: 90 });
  });
});

const keysOf = (span: SpanKey, month: MonthAnswer) =>
  readingsOf(propsOf(span, month)).readings.map(({ key }) => key);

describe("the Usage panel over a longer span", () => {
  test("offers the day, a week and a month, the day first", () => {
    const html = view("day", { kind: "asked" });

    expect(html).toContain('aria-label="Span"');
    expect(textOf(html)).toContain("24h 7d 30d");
  });

  test("says it is asking while the hub has not answered with its month", () => {
    const html = view("week", { kind: "asked" });

    expect(textOf(html)).toContain(MONTH_ASKED);
    expect(html).toContain('aria-label="Span"');
  });

  test("says so when the hub did not answer with its month", () => {
    expect(textOf(view("month", { kind: "failed" }))).toContain(MONTH_FAILED);
  });

  test("says the machine reported nothing in the span when the month has none of it", () => {
    const html = view("week", read(monthOf(hours([10]), "edge-8")));

    expect(textOf(html)).toContain(noUsageIn("Memory", "7 days"));
  });

  test("keeps the same readings while the hub is asked, so their row holds still", () => {
    const before = keysOf("day", { kind: "asked" });

    expect(before).toEqual(["memory", "disk", "load", "latency"]);
    expect(keysOf("week", { kind: "asked" })).toEqual(before);
    expect(keysOf("week", { kind: "failed" })).toEqual(before);
    expect(keysOf("week", read(monthOf(hours([10]))))).toEqual(before);
  });

  test("says the hub keeps latency for the day alone", () => {
    const latency = readingsOf(propsOf("week", { kind: "asked" })).readings.at(
      -1
    );

    expect(latency?.now).toBe("12 ms");
    expect(latency?.trace).toBeNull();
    expect(latency?.note).toBe(LATENCY_DAY_ONLY);
  });
});

const answering =
  (status: number, body: Month | { readonly [key: string]: string | number }) =>
  async () =>
    await Promise.resolve(Response.json(body, { status }));

describe("asking the hub for its month", () => {
  test("gives the month it answers with", async () => {
    const month = monthOf(hours([10]));

    expect(await requestMonth(answering(200, month))).toEqual(read(month));
  });

  test("is signed out on 401, and failed on anything that is not a month", async () => {
    expect(await requestMonth(answering(401, {}))).toEqual({
      kind: "signed-out",
    });
    expect(await requestMonth(answering(404, { error: "Nothing" }))).toEqual({
      kind: "failed",
    });
    expect(await requestMonth(answering(200, { hourAt: 3 }))).toEqual({
      kind: "failed",
    });
  });
});

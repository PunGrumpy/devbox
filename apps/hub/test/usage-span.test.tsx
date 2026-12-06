import { describe, expect, test } from "bun:test";

import { renderToStaticMarkup } from "react-dom/server";

import { MONTH_ASKED, MONTH_FAILED, UsageView } from "@/components/usage";
import type { Snapshot } from "@/lib/machines";
import { requestMonth } from "@/lib/month";
import type { Month, MonthAnswer } from "@/lib/month";
import { dayTime, usageMark } from "@/lib/readout";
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
  load: { average: (number | null)[]; peak: (number | null)[] },
  name = "edge-7"
) =>
  ({
    hourAt: new Date(HOUR_AT).toISOString(),
    vitals: {
      [name]: {
        load,
        cpu: hours(load.average.map(() => null)),
        disk: hours(load.average.map(() => 60)),
        memory: hours(load.average.map(() => 40)),
        network: hours(load.average.map(() => null)),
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

const view = (span: SpanKey, month: MonthAnswer) =>
  renderToStaticMarkup(
    <UsageView
      month={month}
      name="edge-7"
      now={NOW}
      sampled
      span={span}
      usage={machineUsage(day, "edge-7")}
    />
  );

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
    const load = hours([...flat(166, 10), 20, 40], [...flat(166, 15), 30, 90]);

    const { buckets, readouts, summary } = spanUsage(
      monthOf(load),
      "edge-7",
      "week",
      NOW
    ).load;

    expect(buckets).toHaveLength(84);
    expect(buckets.at(-1)).toEqual({ average: 30, peak: 90 });
    expect(buckets.at(0)).toEqual({ average: 10, peak: 15 });
    expect(readouts.at(-1)).toEqual({
      head: "Dec 2 13:00 to 14:32",
      lines: ["Average 30%", "Peak 90%"],
    });
    expect(readouts.at(0)?.head).toBe("Nov 25 15:00 to 17:00");
    expect(summary).toMatchObject({ average: 10, peak: 90, peakBucket: 83 });
    expect(summary?.peakAt).toBe(HOUR_AT);
  });

  test("of a machine the hub has kept a few hours of draws only those hours, at the right", () => {
    const load = hours([30, null, 50]);
    const usage = spanUsage(monthOf(load), "edge-7", "week", NOW).load;

    expect(usage.buckets.slice(0, -2).every((b) => b === null)).toBe(true);
    expect(usage.buckets.slice(-2)).toEqual([
      { average: 30, peak: 30 },
      { average: 50, peak: 50 },
    ]);
    expect(usage.readouts.at(0)?.lines).toEqual(["No sample"]);
    expect(usage.summary).toMatchObject({ average: 40, peak: 50 });

    const line = lineOf(view("week", read(monthOf(load))));
    expect(line).not.toBe("");
    expect(Number(/^M(?<x>[\d.]+)/u.exec(line)?.groups?.x)).toBeGreaterThan(
      950
    );
  });

  test("names the span, labels its axis in days, and marks the peak with its day", () => {
    const load = hours([...flat(100, 20), 70, ...flat(67, 20)]);
    const html = view("week", read(monthOf(load)));

    expect(html).toContain('aria-label="Load on edge-7 over the last 7 days"');
    expect(textOf(html)).toContain("7d 6d 5d 4d 3d 2d 1d now");
    expect(textOf(html)).toContain(`Peak 70%, ${dayTime(HOUR_AT - 67 * HOUR)}`);
    expect(textOf(html)).toContain("avg 20% peak 70%");
  });
});

describe("a month of usage", () => {
  test("is 120 buckets of six hours over 30 days, its axis in days", () => {
    const load = hours(flat(720, 35));
    const html = view("month", read(monthOf(load)));
    const usage = spanUsage(monthOf(load), "edge-7", "month", NOW).load;

    expect(usage.buckets).toHaveLength(120);
    expect(usage.readouts.at(-1)?.head).toBe("Dec 2 09:00 to 14:32");
    expect(textOf(html)).toContain("30d 25d 20d 15d 10d 5d now");
    expect(html).toContain('aria-label="Load on edge-7 over the last 30 days"');
  });

  test("keeps only the last week of the month in the week", () => {
    const load = hours([...flat(552, 90), ...flat(168, 10)]);

    expect(
      spanUsage(monthOf(load), "edge-7", "week", NOW).load.summary
    ).toMatchObject({ average: 10, peak: 10 });
    expect(
      spanUsage(monthOf(load), "edge-7", "month", NOW).load.summary
    ).toMatchObject({ average: 71, peak: 90 });
  });

  test("the mark of a hovered bucket names its mean and peak", () => {
    const { buckets, summary } = spanUsage(
      monthOf(hours([10, 20, 30, 40, 50, 60], [15, 25, 35, 45, 55, 95])),
      "edge-7",
      "month",
      NOW
    ).load;

    if (summary === null) {
      throw new Error("the load has hours");
    }

    expect(usageMark("load", summary, buckets, 119, dayTime)).toBe(
      "Average 35%, peak 95%"
    );
  });
});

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

    expect(textOf(html)).toContain(noUsageIn("7 days"));
    expect(html).not.toContain('aria-label="Reading"');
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

import { niceMax } from "@/lib/chart";
import { msText } from "@/lib/count";
import { fullestDisk, storageOf } from "@/lib/disks";
import { cpuText } from "@/lib/gauge";
import { formatMemory, sortPorts } from "@/lib/host";
import type { latencyBands, latencyPercentiles } from "@/lib/latency";
import { formatRate, latencyOf, NO_HISTORY, usageText } from "@/lib/machines";
import type { Level, Machine, VitalKey } from "@/lib/machines";
import { vitalsMeters } from "@/lib/meters";
import type { MonthAnswer } from "@/lib/month";
import { clockTime, dayTime } from "@/lib/readout";
import type { Readout } from "@/lib/readout";
import type { MachineTab } from "@/lib/route";
import { LONG_SPANS, noUsageIn, spanUsage } from "@/lib/usage";
import type { LongSpan, MachineUsage, SpanKey, UsageBucket } from "@/lib/usage";

/** Everything the hub measures on a machine, in the order its page shows them. */
export const READINGS = [
  { key: "cpu", label: "CPU" },
  { key: "memory", label: "Memory" },
  { key: "disk", label: "Disk" },
  { key: "load", label: "Load" },
  { key: "network", label: "Network" },
  { key: "latency", label: "Latency" },
] as const satisfies readonly { key: VitalKey | "latency"; label: string }[];

export type ReadingKey = (typeof READINGS)[number]["key"];

/** What a reading says while the hub has not answered with its month. */
export const MONTH_ASKED = "Asking the hub for its month of usage.";

/** What a reading says when the hub did not answer with its month. */
export const MONTH_FAILED = "The hub did not answer with its month of usage.";

/** What Latency says over a span longer than the hub keeps it for. */
export const LATENCY_DAY_ONLY = "The hub keeps latency for 24 hours only.";

const DAY = {
  times: ["24h ago", "18h", "12h", "6h", "now"],
  words: "24 hours",
} as const;

/** How a reading went over the span, as its chart draws it. */
interface Trace {
  readonly buckets: readonly (UsageBucket | null)[];
  readonly level: Level;
  /** The top of the scale, in the reading's own unit. */
  readonly max: number;
  readonly readouts: readonly Readout[];
  /** The span in one line, such as `Average 30%, peak 84% at 14:05`. */
  readonly said: string;
}

/** One thing the hub measures on a machine: what it is now, and how it went over the span. */
export interface Reading {
  readonly key: ReadingKey;
  readonly label: string;
  readonly level: Level;
  /** What the reading says where it has no `trace`. */
  readonly note: string;
  /** What it is now, or null for a machine that does not say or is offline. */
  readonly now: string | null;
  /** Writes a value of the chart's scale in the reading's unit. */
  readonly say: (value: number) => string;
  readonly trace: Trace | null;
}

/** A machine's latency to the hub over the last day. */
export interface LatencyDay {
  readonly bands: ReturnType<typeof latencyBands>;
  /** What the page says when it has no line, from `latencyNote`. */
  readonly note: string;
  readonly percentiles: ReturnType<typeof latencyPercentiles>;
  readonly readouts: readonly Readout[];
}

const fellAt = (at: number, day: boolean) =>
  day ? `at ${clockTime(at)}` : `on ${dayTime(at)}`;

const usageTrace = (
  key: VitalKey,
  { buckets, readouts, summary }: MachineUsage[VitalKey],
  day: boolean
) => {
  if (summary === null) {
    return null;
  }

  const average = usageText(key, summary.average);
  const peak = usageText(key, summary.peak);

  return {
    buckets,
    readouts,
    level: summary.level,
    max: summary.max * summary.per,
    said: `Average ${average}, peak ${peak} ${fellAt(summary.peakAt, day)}`,
  } satisfies Trace;
};

const latencyTrace = ({ bands, percentiles, readouts }: LatencyDay) => {
  const peaks = bands.p95.filter((value) => value !== null);

  return peaks.length === 0
    ? null
    : ({
        readouts,
        buckets: bands.p50.map((average, index) => {
          const peak = bands.p95[index] ?? null;

          return average === null || peak === null ? null : { average, peak };
        }),
        level: "ok",
        max: niceMax(Math.max(2, ...peaks)),
        said:
          percentiles === null
            ? ""
            : `Median ${msText(percentiles.p50)}, p95 ${msText(percentiles.p95)}`,
      } satisfies Trace);
};

const nowOf = ({ state, vitals, ...machine }: Machine) => {
  const now = new Map<VitalKey, { level: Level; text: string }>();

  if (state === "offline") {
    return now;
  }

  const fullest = fullestDisk(storageOf({ vitals, ...machine })?.disks ?? []);

  if (fullest !== null) {
    now.set("disk", {
      level: fullest.meter.level,
      text: fullest.meter.percent,
    });
  }

  if (vitals === null) {
    return now;
  }

  for (const { key, level, percent } of vitalsMeters(vitals)) {
    if (key !== "disk") {
      now.set(key, { level, text: percent });
    }
  }

  if (vitals.network !== null) {
    const { received, sent } = vitals.network;

    now.set("network", { level: "ok", text: formatRate(received + sent) });
  }

  return now;
};

interface ReadingsInput {
  readonly latency: LatencyDay;
  readonly machine: Machine;
  /** What the page has of the hub's month, which a span longer than the day draws from. */
  readonly month: MonthAnswer;
  readonly now: number;
  /** Whether the hub has samples of the machine at all. */
  readonly sampled: boolean;
  readonly span: SpanKey;
  readonly usage: MachineUsage;
}

const shownOf = (
  { machine, month, now, usage }: ReadingsInput,
  long: LongSpan | null
) => {
  if (long === null) {
    return usage;
  }

  return month.kind === "read"
    ? spanUsage(month.month, machine.name, long, now)
    : null;
};

const unreadOf = (month: MonthAnswer) =>
  month.kind === "failed" ? MONTH_FAILED : MONTH_ASKED;

const noteOf = (
  { month, sampled }: ReadingsInput,
  shown: MachineUsage | null,
  label: string,
  words: string
) => {
  if (shown === null) {
    return unreadOf(month);
  }

  return sampled ? noUsageIn(label, words) : NO_HISTORY;
};

const silenceOf = (
  { latency, machine, month }: ReadingsInput,
  shown: MachineUsage | null
) => {
  if (shown === null) {
    return unreadOf(month);
  }

  return machine.state === "offline"
    ? "Offline, so its daemon sends no readings."
    : `This machine's daemon sends no readings. ${latency.note}`;
};

/**
 * What the hub measures on a machine, each reading with what it is now and how it went over the
 * span. A reading is there when the machine says it now, or said it in the day or the span, so the
 * row of them holds still while the hub is asked for its month. Disk also stays while the machine
 * is offline, for the disks it last reported, and Latency beside any other, to say why it has no
 * line. With none, `note` says why. What Disk says now is the fullest disk the machine reports,
 * and the list beside the chart names every one of them.
 */
export const readingsOf = (input: ReadingsInput) => {
  const { latency, machine, span, usage } = input;
  const long = span === "day" ? null : span;
  const { times, words } = long === null ? DAY : LONG_SPANS[long];
  const shown = shownOf(input, long);
  const current = nowOf(machine);
  const latest = latencyOf(machine);
  const day = latencyTrace(latency);

  const usageReading = (key: VitalKey, label: string) => {
    const at = current.get(key);

    const trace =
      shown === null ? null : usageTrace(key, shown[key], long === null);

    const silent =
      at === undefined && trace === null && usage[key].summary === null;

    return silent && (key !== "disk" || storageOf(machine) === null)
      ? []
      : [
          {
            key,
            label,
            trace,
            level: at?.level ?? "ok",
            note: noteOf(input, shown, label, words),
            now: at?.text ?? null,
            say: (value: number) => usageText(key, value),
          } satisfies Reading,
        ];
  };

  const measured = READINGS.flatMap<Reading>(({ key, label }) =>
    key === "latency" ? [] : usageReading(key, label)
  );

  const readings: readonly Reading[] =
    measured.length === 0 && latest === null && day === null
      ? []
      : [
          ...measured,
          {
            key: "latency",
            label: "Latency",
            level: "ok",
            note: long === null ? latency.note : LATENCY_DAY_ONLY,
            now: latest === null ? null : msText(latest),
            say: msText,
            trace: long === null ? day : null,
          },
        ];

  return {
    readings,
    words,
    note: silenceOf(input, shown),
    times: times satisfies readonly string[],
  };
};

const TOP = 6;

interface Behind {
  readonly lines: readonly {
    readonly key: string;
    readonly name: string;
    readonly value: string;
  }[];
  readonly link: string;
  readonly tab: MachineTab;
  readonly title: string;
}

const busiestOf = (
  host: NonNullable<Machine["host"]>,
  by: "cpu" | "memory"
) => ({
  lines: host.processes
    .toSorted((left, right) => right[by] - left[by])
    .slice(0, TOP)
    .map((process) => ({
      key: String(process.pid),
      name: process.name,
      value:
        by === "memory" ? formatMemory(process.memory) : cpuText(process.cpu),
    })),
  link: "All processes",
  tab: "processes" as const,
  title: by === "memory" ? "Most memory" : "Most CPU, of one core",
});

const listeningOf = ({ ports }: NonNullable<Machine["host"]>) => ({
  lines: sortPorts(ports)
    .slice(0, TOP)
    .map(({ key, port, process }) => ({
      key,
      name: process ?? "Unknown process",
      value: String(port),
    })),
  link: "All ports",
  tab: "network" as const,
  title: "Listening",
});

/**
 * What is behind a reading, from its devboxd: the processes that use the most of it, or the ports
 * that listen. Null where devboxd sends nothing of it. The disks are behind Disk, which
 * `storageOf` gives.
 */
export const behindOf = ({ host }: Machine, key: ReadingKey) => {
  if (host === undefined || key === "disk" || key === "latency") {
    return null;
  }

  const behind: Behind =
    key === "network"
      ? listeningOf(host)
      : busiestOf(host, key === "memory" ? "memory" : "cpu");

  return behind.lines.length === 0 ? null : behind;
};

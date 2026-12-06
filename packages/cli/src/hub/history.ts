import type {
  MachineState,
  Snapshot,
  Vitals,
} from "@devbox/machine/snapshot.ts";

/** One value per sample, newest last, null where there was none. */
export type Series = readonly (number | null)[];

/**
 * A machine's load, CPU, memory and disk as whole percents, and its network in whole kilobytes
 * (1000 bytes) a second, received and sent together. Load is the one-minute load average per core,
 * so it passes 100 when the machine has more work than cores. CPU is the share of CPU time that was
 * not idle. Memory and disk are used over total.
 */
export interface UsageSeries {
  readonly load: Series;
  readonly cpu: Series;
  readonly memory: Series;
  readonly disk: Series;
  readonly network: Series;
}

export interface History {
  readonly sampleSeconds: number;
  readonly startedAt: string;
  readonly states: Readonly<Record<string, string>>;
  /**
   * The machine's latency to its hub in whole milliseconds per sample, as `Machine.latencyMs` has
   * it, else T3 Code's answer time for a machine whose devbox is too old to time its hub, null
   * where neither was timed.
   */
  readonly latency: Readonly<Record<string, Series>>;
  /** Usage per sample, null where the machine reported no vitals. */
  readonly vitals: Readonly<Record<string, UsageSeries>>;
}

export const SAMPLE_SECONDS = 60;

/** 24 hours of samples. */
export const HISTORY_LIMIT = 1440;

const CODE: Record<MachineState, string> = {
  t3: "2",
  online: "1",
  offline: "0",
};

const UNKNOWN = " ";

const PERCENT = 100;
const KILOBYTE = 1000;

const shareOf = ({ used, total }: Vitals["memory"]) =>
  total > 0 ? Math.round((used / total) * PERCENT) : null;

const NO_USAGE = {
  load: null,
  cpu: null,
  memory: null,
  disk: null,
  network: null,
};

/** A machine's vitals as the whole numbers the history keeps. */
export const usageOf = ({ cpu, disk, load, memory, network }: Vitals) => ({
  load: Math.round(load * PERCENT),
  cpu: cpu === null ? null : Math.round(cpu),
  memory: shareOf(memory),
  disk: shareOf(disk),
  network:
    network === null
      ? null
      : Math.round((network.received + network.sent) / KILOBYTE),
});

const latencyOf = ({ latencyMs, t3 }: Snapshot["machines"][number]) => {
  const ms = latencyMs ?? t3?.latencyMs ?? null;

  return ms === null ? null : Math.round(ms);
};

const sampleOf = (machine: Snapshot["machines"][number]) => ({
  state: CODE[machine.state],
  latency: latencyOf(machine),
  usage: machine.vitals === null ? NO_USAGE : usageOf(machine.vitals),
});

const MISSING = { state: UNKNOWN, latency: null, usage: NO_USAGE };

const UNSEEN: UsageSeries = {
  load: [],
  cpu: [],
  memory: [],
  disk: [],
  network: [],
};

const aligned = (prior: Series, width: number, value: number | null) => {
  const padded = [
    ...Array.from({ length: Math.max(0, width - prior.length) }, () => null),
    ...prior,
  ];

  return [...padded.slice(padded.length - width), value].slice(-HISTORY_LIMIT);
};

/**
 * One character per sample, newest last. A machine seen late is padded on the left, a machine
 * missing from a sample gets a blank, and one blank for the whole window is dropped. Latency and
 * usage follow the same alignment, with null where there was no reading.
 */
export const nextHistory = (
  previous: History | undefined,
  snapshot: Snapshot
) => {
  const before = previous?.states ?? {};
  const beforeLatency = previous?.latency ?? {};
  const beforeVitals = previous?.vitals ?? {};

  const width = Math.max(
    0,
    ...Object.values(before).map((states) => states.length)
  );

  const now = new Map<string, ReturnType<typeof sampleOf>>();

  for (const m of snapshot.machines) {
    if (!now.has(m.name)) {
      now.set(m.name, sampleOf(m));
    }
  }

  const states: Record<string, string> = {};
  const latency: Record<string, Series> = {};
  const vitals: Record<string, UsageSeries> = {};

  for (const name of new Set([...Object.keys(before), ...now.keys()])) {
    const sample = now.get(name) ?? MISSING;

    const next =
      `${(before[name] ?? "").padStart(width, UNKNOWN)}${sample.state}`.slice(
        -HISTORY_LIMIT
      );

    if (next.trim() === "") {
      continue;
    }

    const prior = beforeVitals[name] ?? UNSEEN;
    states[name] = next;
    latency[name] = aligned(beforeLatency[name] ?? [], width, sample.latency);
    vitals[name] = {
      load: aligned(prior.load, width, sample.usage.load),
      cpu: aligned(prior.cpu, width, sample.usage.cpu),
      memory: aligned(prior.memory, width, sample.usage.memory),
      disk: aligned(prior.disk, width, sample.usage.disk),
      network: aligned(prior.network, width, sample.usage.network),
    };
  }

  return {
    sampleSeconds: SAMPLE_SECONDS,
    startedAt: previous?.startedAt ?? snapshot.generatedAt,
    states,
    latency,
    vitals,
  } satisfies History;
};

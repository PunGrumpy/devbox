import type { MachineState, Snapshot } from "./snapshot.ts";

export interface History {
  readonly sampleSeconds: number;
  readonly startedAt: string;
  readonly states: Readonly<Record<string, string>>;
  /** T3 Code's answer time in whole milliseconds per sample, null where it did not answer. */
  readonly latency: Readonly<Record<string, readonly (number | null)[]>>;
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

/**
 * One character per sample, newest last. A machine seen late is padded on the left, a machine
 * missing from a sample gets a blank, and one blank for the whole window is dropped. Latency
 * follows the same alignment, with null where T3 Code did not answer.
 */
export const nextHistory = (
  previous: History | undefined,
  snapshot: Snapshot
) => {
  const before = previous?.states ?? {};
  const beforeLatency = previous?.latency ?? {};

  const width = Math.max(
    0,
    ...Object.values(before).map((states) => states.length)
  );

  const now = new Map<
    string,
    { readonly state: string; readonly latency: number | null }
  >();

  for (const m of snapshot.machines) {
    if (!now.has(m.name)) {
      now.set(m.name, {
        state: CODE[m.state],
        latency:
          m.t3 === null || m.t3.latencyMs === null
            ? null
            : Math.round(m.t3.latencyMs),
      });
    }
  }

  const states: Record<string, string> = {};
  const latency: Record<string, readonly (number | null)[]> = {};

  for (const name of new Set([...Object.keys(before), ...now.keys()])) {
    const sample = now.get(name);

    const next =
      `${(before[name] ?? "").padStart(width, UNKNOWN)}${sample?.state ?? UNKNOWN}`.slice(
        -HISTORY_LIMIT
      );

    if (next.trim() === "") {
      continue;
    }

    const prior = beforeLatency[name] ?? [];

    const padded = [
      ...Array.from({ length: Math.max(0, width - prior.length) }, () => null),
      ...prior,
    ];

    const aligned = padded.slice(padded.length - width);
    states[name] = next;
    latency[name] = [...aligned, sample?.latency ?? null].slice(-HISTORY_LIMIT);
  }

  return {
    sampleSeconds: SAMPLE_SECONDS,
    startedAt: previous?.startedAt ?? snapshot.generatedAt,
    states,
    latency,
  } satisfies History;
};

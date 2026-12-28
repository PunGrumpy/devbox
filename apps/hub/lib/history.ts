import type { Series } from "@/lib/chart";
import type { Snapshot } from "@/lib/machines";

type History = Snapshot["history"];

type Usage = History["vitals"][string];

const NO_USAGE: Usage = {
  cpu: [],
  disk: [],
  load: [],
  memory: [],
  network: [],
};

const mapped = <From, To>(
  record: Readonly<Record<string, From>>,
  to: (value: From, name: string) => To
) => {
  const made = Object.fromEntries(
    Object.entries(record).map(([name, value]) => [name, to(value, name)])
  );

  Object.setPrototypeOf(made, null);

  return made;
};

/** The path that asks for the hub's machines, and of the samples only what `history` lacks. */
export const machinesPath = (history: History | undefined) =>
  history?.mark === undefined
    ? "/api/machines"
    : `/api/machines?since=${encodeURIComponent(history.mark)}`;

const join = (before: Series, after: Series, samples: number) =>
  after.length === 0
    ? [...before]
    : [...before, ...after].slice(-Math.max(samples, 1));

const joinUsage = (before: Usage, after: Usage, samples: number) =>
  ({
    cpu: join(before.cpu, after.cpu, samples),
    disk: join(before.disk, after.disk, samples),
    load: join(before.load, after.load, samples),
    memory: join(before.memory, after.memory, samples),
    network: join(before.network, after.network, samples),
  }) satisfies Usage;

const joinHistory = (
  had: History,
  { latency, mark, sampleSeconds, startedAt, states, vitals }: History,
  samples: number
) =>
  ({
    mark,
    samples,
    sampleSeconds,
    startedAt,
    latency: mapped(latency, (series, name) =>
      join(had.latency[name] ?? [], series, samples)
    ),
    states: mapped(states, (line, name) =>
      `${had.states[name] ?? ""}${line}`.slice(-samples)
    ),
    vitals: mapped(vitals, (usage, name) =>
      joinUsage(had.vitals[name] ?? NO_USAGE, usage, samples)
    ),
  }) satisfies History;

/**
 * `sent` with the whole day of samples the hub holds, when it sent only the ones after those in
 * `had`. A hub that is older or that started again sends the whole day by itself. Null when the two
 * do not join: the samples follow others than `had` holds, or a machine is not the one `had` has
 * samples of, as one that is new or was forgotten and joined again is not.
 */
export const joinSnapshot = (had: Snapshot | null, sent: Snapshot) => {
  const { mark, samples, since, states } = sent.history;

  if (since === undefined) {
    return sent;
  }

  const names = Object.keys(states);

  if (
    had === null ||
    had.history.mark !== since ||
    samples === undefined ||
    names.some(
      (name) =>
        had.history.states[name] === undefined ||
        had.watched?.[name] !== sent.watched?.[name]
    )
  ) {
    return null;
  }

  const isSame =
    mark === since && names.length === Object.keys(had.history.states).length;

  return {
    ...sent,
    history: isSame
      ? had.history
      : joinHistory(had.history, sent.history, samples),
  } satisfies Snapshot;
};

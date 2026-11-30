import { latencyPercentiles } from "@/lib/latency";
import { osLabel, uptime } from "@/lib/machines";
import type { Machine, MachineState, Snapshot, Vitals } from "@/lib/machines";

export type SortDirection = "ascending" | "descending";

export interface Row {
  latency: number | null;
  machine: Machine;
  uptime: number | null;
}

type Order = (left: Row, right: Row, sign: number) => number;

interface Column {
  first: SortDirection;
  key: string;
  label: string;
  numeric: boolean;
  order: Order;
}

const collator = new Intl.Collator("en", { numeric: true });

const ordered =
  <T>(measure: (row: Row) => T | null, compare: (a: T, b: T) => number) =>
  (left: Row, right: Row, sign: number) => {
    const a = measure(left);
    const b = measure(right);

    if (a === null) {
      return b === null ? 0 : 1;
    }

    return b === null ? -1 : sign * compare(a, b);
  };

const byNumber = (measure: (row: Row) => number | null) =>
  ordered(measure, (a, b) => a - b);

const byText = (measure: (row: Row) => string | null) =>
  ordered(measure, collator.compare);

const STATE_RANK = {
  offline: 0,
  online: 1,
  t3: 2,
} satisfies Record<MachineState, number>;

const share = (usage: Vitals["disk"] | undefined) =>
  usage === undefined || usage.total <= 0 ? null : usage.used / usage.total;

export const COLUMNS = [
  {
    first: "ascending",
    key: "name",
    label: "Name",
    numeric: false,
    order: byText(({ machine }) => machine.name),
  },
  {
    first: "ascending",
    key: "state",
    label: "State",
    numeric: false,
    order: byNumber(({ machine }) => STATE_RANK[machine.state]),
  },
  {
    first: "ascending",
    key: "system",
    label: "System",
    numeric: false,
    order: byText(({ machine }) => `${osLabel(machine)} ${machine.kind}`),
  },
  {
    first: "descending",
    key: "load",
    label: "Load",
    numeric: true,
    order: byNumber(({ machine }) => machine.vitals?.load ?? null),
  },
  {
    first: "descending",
    key: "memory",
    label: "Memory",
    numeric: true,
    order: byNumber(({ machine }) => share(machine.vitals?.memory)),
  },
  {
    first: "descending",
    key: "disk",
    label: "Disk",
    numeric: true,
    order: byNumber(({ machine }) => share(machine.vitals?.disk)),
  },
  {
    first: "descending",
    key: "latency",
    label: "Latency",
    numeric: true,
    order: byNumber(({ latency }) => latency),
  },
  {
    first: "ascending",
    key: "uptime",
    label: "Uptime",
    numeric: true,
    order: byNumber((row) => row.uptime),
  },
  {
    first: "ascending",
    key: "version",
    label: "T3 Code",
    numeric: false,
    order: byText(({ machine }) => machine.t3?.version ?? null),
  },
] as const satisfies readonly Column[];

export type SortKey = (typeof COLUMNS)[number]["key"];

export interface Sort {
  direction: SortDirection;
  key: SortKey;
}

export const DEFAULT_SORT: Sort = { direction: "ascending", key: "name" };

const columnOf = (key: SortKey) =>
  COLUMNS.find((column) => column.key === key) ?? COLUMNS[0];

export const sortRows = (rows: readonly Row[], { direction, key }: Sort) => {
  const { order } = columnOf(key);
  const sign = direction === "ascending" ? 1 : -1;

  return rows.toSorted(
    (left, right) =>
      order(left, right, sign) ||
      collator.compare(left.machine.name, right.machine.name)
  );
};

export const nextSort = (sort: Sort, key: SortKey) => {
  if (sort.key !== key) {
    return { direction: columnOf(key).first, key } satisfies Sort;
  }

  return {
    direction: sort.direction === "ascending" ? "descending" : "ascending",
    key,
  } satisfies Sort;
};

export const tableRows = (
  machines: readonly Machine[],
  history: Snapshot["history"]
) =>
  machines.map(
    (machine) =>
      ({
        latency:
          latencyPercentiles(history.latency[machine.name] ?? [])?.p50 ?? null,
        uptime: uptime(history.states[machine.name] ?? ""),
        machine,
      }) satisfies Row
  );

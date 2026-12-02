import { appsOf } from "@/lib/apps";
import type { Series } from "@/lib/chart";
import { latencyBuckets, latencyPercentiles } from "@/lib/latency";
import { bars, osLabel, uptime } from "@/lib/machines";
import type {
  BarState,
  Machine,
  MachineState,
  Snapshot,
  Vitals,
} from "@/lib/machines";

export type SortDirection = "ascending" | "descending";

export interface Row {
  hourly: Series;
  latency: number | null;
  machine: Machine;
  strip: readonly BarState[];
  uptime: number | null;
}

type Order = (left: Row, right: Row, sign: number) => number;

interface Column {
  first: SortDirection;
  key: string;
  label: string;
  end: boolean;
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
    end: false,
    order: byText(({ machine }) => machine.name),
  },
  {
    first: "ascending",
    key: "state",
    label: "State",
    end: false,
    order: byNumber(({ machine }) => STATE_RANK[machine.state]),
  },
  {
    first: "descending",
    key: "apps",
    label: "Apps",
    end: false,
    order: byNumber(({ machine }) => appsOf(machine).length),
  },
  {
    first: "ascending",
    key: "system",
    label: "System",
    end: false,
    order: byText(({ machine }) => `${osLabel(machine)} ${machine.kind}`),
  },
  {
    first: "descending",
    key: "load",
    label: "Load",
    end: true,
    order: byNumber(({ machine }) => machine.vitals?.load ?? null),
  },
  {
    first: "descending",
    key: "memory",
    label: "Memory",
    end: true,
    order: byNumber(({ machine }) => share(machine.vitals?.memory)),
  },
  {
    first: "descending",
    key: "disk",
    label: "Disk",
    end: true,
    order: byNumber(({ machine }) => share(machine.vitals?.disk)),
  },
  {
    first: "descending",
    key: "latency",
    label: "Latency, 24h",
    end: false,
    order: byNumber(({ latency }) => latency),
  },
  {
    first: "ascending",
    key: "uptime",
    label: "Uptime, 24h",
    end: false,
    order: byNumber((row) => row.uptime),
  },
  {
    first: "ascending",
    key: "version",
    label: "T3 Code",
    end: true,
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

const HOURS = 24;

export const tableRows = (
  machines: readonly Machine[],
  { latency, sampleSeconds, states }: Snapshot["history"]
) =>
  machines.map((machine) => {
    const samples = latency[machine.name] ?? [];
    const line = states[machine.name] ?? "";

    return {
      hourly: latencyBuckets(samples, sampleSeconds, HOURS),
      latency: latencyPercentiles(samples)?.p50 ?? null,
      strip: bars(line, sampleSeconds, HOURS),
      uptime: uptime(line),
      machine,
    } satisfies Row;
  });

const PAGE_ROWS = 10;

const ROW_KEYS = {
  ArrowDown: (index: number) => index + 1,
  ArrowUp: (index: number) => index - 1,
  End: (_: number, last: number) => last,
  Home: () => 0,
  PageDown: (index: number) => index + PAGE_ROWS,
  PageUp: (index: number) => index - PAGE_ROWS,
} satisfies Record<string, (index: number, last: number) => number>;

const isRowKey = (key: string): key is keyof typeof ROW_KEYS =>
  Object.hasOwn(ROW_KEYS, key);

/**
 * The row a key moves to in a list of `count` rows, or null for a key that does not move.
 * The machine table is one Tab stop: arrows, Home, End and Page keys move between rows.
 */
export const rowAfter = (key: string, index: number, count: number) => {
  if (!isRowKey(key) || count === 0) {
    return null;
  }

  const last = count - 1;

  return Math.min(last, Math.max(0, ROW_KEYS[key](index, last)));
};

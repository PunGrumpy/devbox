import { appsWithT3Of } from "@/lib/apps";
import { saidOf, SEVERITY_LABEL } from "@/lib/attention";
import type { Item } from "@/lib/attention";
import type { Series } from "@/lib/chart";
import { usedParts } from "@/lib/disk-size";
import { fullestDisk, mountNamed, storageOf } from "@/lib/disks";
import { missingCount, missingWords } from "@/lib/drift";
import {
  formatGb,
  isTailscaleOnly,
  machineCounts,
  osLabel,
} from "@/lib/machines";
import type { Machine, MachineState, Snapshot, Vitals } from "@/lib/machines";
import { vitalsMeters } from "@/lib/meters";
import type { MachineFilter } from "@/lib/route";
import { remember } from "@/lib/same";
import { heldFor, uptimeOf } from "@/lib/uptime";
import type { Uptime } from "@/lib/uptime";

/** The readings a row draws the last day of. */
export const TREND_KEYS = ["cpu", "memory", "disk"] as const;

/** A machine's last day of each reading, in percent, as a few points a small line can draw. */
export type Trend = Readonly<Record<(typeof TREND_KEYS)[number], Series>>;

export interface Row {
  /** Its last day of readings, or undefined when the hub holds no sample of it. */
  day?: Trend;
  /** How long the machine has been in its state, such as `12d`, or null when the hub cannot say. */
  held: string | null;
  machine: Machine;
  /** Its last 30 days, or null from a hub too old to say since when it watched the machine. */
  month: Uptime | null;
}

type Order = (left: Row, right: Row, sign: number) => number;

interface Sortable {
  first: "ascending" | "descending";
  key: string;
  label: string;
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
} satisfies Record<MachineState, number>;

const share = (usage: Vitals["memory"] | undefined) =>
  usage === undefined || usage.total <= 0 ? null : usage.used / usage.total;

const diskShare = ({ machine }: Row) => {
  const fullest = fullestDisk(storageOf(machine)?.disks ?? []);

  return fullest === null ? null : fullest.meter.fill;
};

/** Every way the machine table sorts, in the order the Sort menu offers them. */
export const SORTS = [
  {
    first: "ascending",
    key: "name",
    label: "Name",
    order: byText(({ machine }) => machine.name),
  },
  {
    first: "ascending",
    key: "state",
    label: "State",
    order: byNumber(({ machine }) => STATE_RANK[machine.state]),
  },
  {
    first: "ascending",
    key: "system",
    label: "Platform",
    order: byText(({ machine }) => `${osLabel(machine)} ${machine.kind}`),
  },
  {
    first: "descending",
    key: "days",
    label: "Last 30 days",
    order: byNumber(
      ({ month }) =>
        month?.days.filter(({ state }) => state === "down").length ?? null
    ),
  },
  {
    first: "ascending",
    key: "uptime",
    label: "Uptime",
    order: byNumber(({ month }) => month?.percent ?? null),
  },
  {
    first: "descending",
    key: "cpu",
    label: "CPU",
    order: byNumber(({ machine }) => machine.vitals?.cpu ?? null),
  },
  {
    first: "descending",
    key: "memory",
    label: "Memory",
    order: byNumber(({ machine }) => share(machine.vitals?.memory)),
  },
  {
    first: "descending",
    key: "disk",
    label: "Disk",
    order: byNumber(diskShare),
  },
  {
    first: "descending",
    key: "apps",
    label: "Apps",
    order: byNumber(({ machine }) => appsWithT3Of(machine).length),
  },
] as const satisfies readonly Sortable[];

export type SortKey = (typeof SORTS)[number]["key"];

type SortDirection = "ascending" | "descending";

export interface Sort {
  direction: SortDirection;
  key: SortKey;
}

export const DEFAULT_SORT: Sort = { direction: "ascending", key: "name" };

/**
 * The machine table's columns, left to right, each named by the sort its head chooses: every sort
 * but Uptime, whose share the Last 30 days column shows after its ticks.
 */
export const COLUMNS = SORTS.filter(
  (sort): sort is Exclude<(typeof SORTS)[number], { key: "uptime" }> =>
    sort.key !== "uptime"
);

const sortOf = (key: SortKey) =>
  SORTS.find((sort) => sort.key === key) ?? SORTS[0];

export const sortRows = (rows: readonly Row[], { direction, key }: Sort) => {
  const { order } = sortOf(key);
  const sign = direction === "ascending" ? 1 : -1;

  return rows.toSorted(
    (left, right) =>
      order(left, right, sign) ||
      collator.compare(left.machine.name, right.machine.name)
  );
};

/** What choosing `key` sorts by: the same key again flips its direction, a new one opens on its first. */
export const nextSort = (sort: Sort, key: SortKey) => {
  if (sort.key !== key) {
    return { direction: sortOf(key).first, key } satisfies Sort;
  }

  return {
    direction: sort.direction === "ascending" ? "descending" : "ascending",
    key,
  } satisfies Sort;
};

/** What the sort is called, as the Sort menu and the table's caption say it. */
export const sortLabel = (key: SortKey) => sortOf(key).label;

const isIn = (
  row: Row,
  filter: MachineFilter | null,
  marks: ReadonlyMap<string, Item>
) => {
  if (filter === null) {
    return true;
  }

  return filter === "look"
    ? marks.has(row.machine.name) && !isTailscaleOnly(row.machine)
    : row.machine.state === filter;
};

/** How many machines each of the Machines page's tabs holds, every machine first. */
export const filterCounts = (
  rows: readonly Row[],
  marks: ReadonlyMap<string, Item>
) => {
  const { all, offline, online } = machineCounts(
    rows.map(({ machine }) => machine)
  );

  return {
    look: rows.filter((row) => isIn(row, "look", marks)).length,
    all,
    offline,
    online,
  } satisfies Record<MachineFilter | "all", number>;
};

/**
 * The machines the Machines page lists: those in `filter`, then those whose name holds `query`,
 * whatever its case and the spaces around it.
 */
export const rowsIn = (
  rows: readonly Row[],
  {
    filter,
    marks,
    query,
  }: {
    filter: MachineFilter | null;
    marks: ReadonlyMap<string, Item>;
    query: string;
  }
) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return rows.filter(
    (row) =>
      isIn(row, filter, marks) &&
      row.machine.name.toLocaleLowerCase("en").includes(wanted)
  );
};

/** Where a machine answers on the tailnet, as its page's hostname line says it, or null. */
export const tailnetName = ({ t3, tailscale }: Machine) =>
  tailscale?.dns ?? t3?.link?.urls[0] ?? null;

interface Reading {
  readonly meter: ReturnType<typeof vitalsMeters>[number];
  readonly mount: string | null;
  readonly total: string | null;
  readonly used: string;
}

const diskReading = (machine: Pick<Machine, "host" | "vitals">) => {
  const disks = storageOf(machine)?.disks ?? [];
  const fullest = fullestDisk(disks);

  if (fullest === null) {
    return null;
  }

  const { total, used } = usedParts(fullest);

  return {
    meter: fullest.meter,
    mount: mountNamed(disks, fullest),
    total: `/ ${total}`,
    used,
  } satisfies Reading;
};

/**
 * One reading in a machine's row: its meter, and what it says beside its bar. Memory and disk say
 * how much is used over how much there is, in GiB and GB, the total apart so it can be muted. CPU has no
 * total and says its percent. Disk is the fullest disk the machine reports, named by where it is
 * mounted on a machine that has more than one.
 */
export const usageOf = (
  machine: Pick<Machine, "host" | "vitals">,
  key: "cpu" | "disk" | "memory"
) => {
  if (key === "disk") {
    return diskReading(machine);
  }

  const { vitals } = machine;

  const found =
    vitals === null
      ? undefined
      : vitalsMeters(vitals).find((each) => each.key === key);

  if (vitals === null || found === undefined) {
    return null;
  }

  return {
    meter: found,
    mount: null,
    total: key === "cpu" ? null : `/ ${formatGb(vitals.memory.total)} GiB`,
    used: key === "cpu" ? found.percent : formatGb(vitals.memory.used),
  } satisfies Reading;
};

const TREND_POINTS = 24;

const pointOf = (samples: Series) => {
  const known = samples.filter((value) => value !== null);

  return known.length === 0
    ? null
    : known.reduce((sum, value) => sum + value, 0) / known.length;
};

const pointsOf = (samples: Series) => {
  const size = Math.ceil(samples.length / TREND_POINTS);

  return Array.from({ length: Math.ceil(samples.length / size) }, (_, at) =>
    pointOf(samples.slice(at * size, (at + 1) * size))
  );
};

const trendOf = remember((vitals: Trend) => {
  const samples = TREND_KEYS.map((key) => vitals[key]);

  return samples.some((series) => series.some((value) => value !== null))
    ? ({
        cpu: pointsOf(samples[0] ?? []),
        disk: pointsOf(samples[2] ?? []),
        memory: pointsOf(samples[1] ?? []),
      } satisfies Trend)
    : undefined;
});

const MINUTE_MS = 60_000;

const monthOf = remember(
  (
    machine: Machine,
    outages: Snapshot["outages"],
    watched: Snapshot["watched"],
    now: number
  ) => uptimeOf(machine.name, outages, watched, now)
);

const rowOf = remember(
  (
    machine: Machine,
    held: string | null,
    month: Uptime | null,
    samples: Trend | undefined
  ) =>
    ({
      get day() {
        return samples === undefined ? undefined : trendOf(samples);
      },
      held,
      month,
      machine,
    }) satisfies Row
);

/**
 * Each machine as the table shows it, with how long its state has held at `now`, and its last 30
 * days to the minute. A machine that says the same is the same row from one snapshot to the next.
 */
export const tableRows = (
  {
    machines,
    outages,
    watched,
    history,
  }: Pick<Snapshot, "outages" | "watched"> &
    Partial<Pick<Snapshot, "history">> & {
      machines: readonly Machine[];
    },
  now: number
) =>
  machines.map((machine) =>
    rowOf(
      machine,
      heldFor(machine, outages, watched, now),
      monthOf(
        machine,
        outages,
        watched,
        Math.floor(now / MINUTE_MS) * MINUTE_MS
      ),
      history?.vitals[machine.name]
    )
  );

const reasonOf = (item: Item) => saidOf(item).sentence.replace(/\.$/u, "");

/**
 * What a link to a machine is called for assistive tech: its name, how much it needs the person
 * and why, as its most urgent item says it, what it chose and lacks unless that is the why, and
 * whether it is this machine, every part apart.
 */
export const machineLabel = (machine: Machine, item: Item | null) => {
  const missing = item?.kind === "missing" ? 0 : missingCount(machine);

  return [
    machine.name,
    ...(item === null
      ? []
      : [SEVERITY_LABEL[item.severity].toLowerCase(), reasonOf(item)]),
    ...(missing === 0 ? [] : [missingWords(missing)]),
    ...(machine.here ? ["this machine"] : []),
  ].join(", ");
};

const PAGE_ROWS = 10;

const ROW_KEYS = {
  ArrowDown: (index: number) => index + 1,
  ArrowUp: (index: number) => index - 1,
  End: (_: number, last: number) => last,
  Home: () => 0,
  j: (index: number) => index + 1,
  k: (index: number) => index - 1,
  PageDown: (index: number) => index + PAGE_ROWS,
  PageUp: (index: number) => index - PAGE_ROWS,
} satisfies Record<string, (index: number, last: number) => number>;

const isRowKey = (key: string): key is keyof typeof ROW_KEYS =>
  Object.hasOwn(ROW_KEYS, key);

/**
 * The row a key moves to in a list of `count` rows, or null for a key that does not move.
 * The machine table is one Tab stop: arrows, J and K, Home, End and Page keys move between rows.
 */
export const rowAfter = (key: string, index: number, count: number) => {
  if (!isRowKey(key) || count === 0) {
    return null;
  }

  const last = count - 1;

  return Math.min(last, Math.max(0, ROW_KEYS[key](index, last)));
};

/** The tabs of the machine list, in order. */
export const MACHINE_LIST_TABS = [
  { key: "all", label: "All" },
  { key: "online", label: "Online" },
  { key: "offline", label: "Offline" },
  { key: "look", label: "Needs a look" },
] as const satisfies readonly {
  key: MachineFilter | "all";
  label: string;
}[];

type ColumnKey = (typeof COLUMNS)[number]["key"];

/** What each column's head says. */
export const COLUMN_HEAD = {
  apps: "Apps",
  cpu: "CPU",
  days: "Last 30 days",
  disk: "Disk",
  memory: "Memory",
  name: "Machine",
  state: "State",
  system: "Platform",
} satisfies Record<ColumnKey, string>;

/** Says a machine's platform, which its mark shows, where the table has no room for that column. */
export const PLATFORM_SAID =
  "sr-only @max-[40rem]:hidden @min-[75rem]:hidden";

/** The classes that hide a column where the table has no room for it. */
export const COLUMN_HIDES = {
  apps: "@max-[82rem]:hidden",
  cpu: "",
  days: "@max-[69rem]:hidden",
  disk: "",
  memory: "",
  name: "",
  state: "",
  system: "@max-[75rem]:hidden",
} satisfies Record<ColumnKey, string>;

import { appsWithT3Of } from "@/lib/apps";
import { saidOf, SEVERITY_LABEL, SEVERITY_RANK } from "@/lib/attention";
import type { Item, Severity } from "@/lib/attention";
import { isSettingUp, missingCount, missingWords } from "@/lib/drift";
import { lastSeen, osLabel, STATE_LABEL } from "@/lib/machines";
import type { Machine, MachineState, Snapshot, Vitals } from "@/lib/machines";
import { heldFor, uptimeOf } from "@/lib/uptime";
import type { Uptime } from "@/lib/uptime";

type SortDirection = "ascending" | "descending";

export interface Row {
  /** How long the machine has been in its state, such as `12d`, or null when the hub cannot say. */
  held: string | null;
  machine: Machine;
  /** Its last 30 days, or null from a hub too old to say since when it watched the machine. */
  month: Uptime | null;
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
    key: "days",
    label: "Last 30 days",
    end: false,
    order: byNumber(
      ({ month }) =>
        month?.days.filter(({ state }) => state === "down").length ?? null
    ),
  },
  {
    first: "ascending",
    key: "uptime",
    label: "Uptime",
    end: true,
    order: byNumber(({ month }) => month?.percent ?? null),
  },
  {
    first: "descending",
    key: "apps",
    label: "Apps",
    end: false,
    order: byNumber(({ machine }) => appsWithT3Of(machine).length),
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
    key: "cpu",
    label: "CPU",
    end: true,
    order: byNumber(({ machine }) => machine.vitals?.cpu ?? null),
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
    key: "network",
    label: "Network",
    end: true,
    order: byNumber(({ machine }) => {
      const network = machine.vitals?.network ?? null;

      return network === null ? null : network.received + network.sent;
    }),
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

const UNMARKED = Object.keys(SEVERITY_RANK).length;

const needOf = (marks: ReadonlyMap<string, Item>, row: Row) => {
  const item = marks.get(row.machine.name);

  return item === undefined ? UNMARKED : SEVERITY_RANK[item.severity];
};

/**
 * The phone list's order, which has no sort to choose: the machines that need the person first,
 * urgent, then warning, then news, then the rest, each by its most urgent item in `marks`, and by
 * name within each as the table orders names.
 */
export const byNeed = (
  rows: readonly Row[],
  marks: ReadonlyMap<string, Item>
) =>
  rows.toSorted(
    (left, right) =>
      needOf(marks, left) - needOf(marks, right) ||
      collator.compare(left.machine.name, right.machine.name)
  );

export const nextSort = (sort: Sort, key: SortKey) => {
  if (sort.key !== key) {
    return { direction: columnOf(key).first, key } satisfies Sort;
  }

  return {
    direction: sort.direction === "ascending" ? "descending" : "ascending",
    key,
  } satisfies Sort;
};

/** Each machine as the table shows it, with its last 30 days and how long its state has held at `now`. */
export const tableRows = (
  {
    machines,
    outages,
    watched,
  }: Pick<Snapshot, "outages" | "watched"> & {
    machines: readonly Machine[];
  },
  now: number
) =>
  machines.map(
    (machine) =>
      ({
        held: heldFor(machine, outages, watched, now),
        month: uptimeOf(machine.name, outages, watched, now),
        machine,
      }) satisfies Row
  );

const reasonOf = (item: Item) => saidOf(item).sentence.replace(/\.$/u, "");

/**
 * What a link to a machine is called for assistive tech: its name, how much it needs the person
 * and why, as its most urgent item says it, what it chose and lacks unless that is the why,
 * whether it is this machine, then each of `facts`, every part apart.
 */
export const machineLabel = (
  machine: Machine,
  item: Item | null,
  facts: readonly string[] = []
) => {
  const missing = item?.kind === "missing" ? 0 : missingCount(machine);

  return [
    machine.name,
    ...(item === null
      ? []
      : [SEVERITY_LABEL[item.severity].toLowerCase(), reasonOf(item)]),
    ...(missing === 0 ? [] : [missingWords(missing)]),
    ...(machine.here ? ["this machine"] : []),
    ...facts,
  ].join(", ");
};

/**
 * One fact on the second line of a machine in the phone list, how much it needs the person, or
 * null for a plain fact, and what it says when heard, which can say more than the line has room
 * for.
 */
export interface Fact {
  readonly heard: string;
  readonly severity: Severity | null;
  readonly text: string;
}

interface Lines {
  readonly facts: readonly Fact[];
  readonly here: boolean;
  readonly label: string;
  readonly mark: Severity | null;
  readonly missing: number;
  readonly name: string;
  readonly state: MachineState;
}

const plain = (text: string, heard = text) =>
  ({ severity: null, heard, text }) satisfies Fact;

const stateFact = (machine: Machine, now: number) => {
  if (machine.state === "offline") {
    const seen = lastSeen(machine, now);

    return plain(seen === null ? "Offline" : `Offline, last seen ${seen}`);
  }

  return plain(
    isSettingUp(machine) ? "Setting up…" : STATE_LABEL[machine.state]
  );
};

/**
 * A machine's two lines in the phone list. The first holds its state, its name, how much it needs
 * the person and how many things it chose and lacks. The second says first why it needs the
 * person, as `item`, its most urgent item, says it, so a mark never stands without its reason
 * and the reason is the last thing a narrow screen cuts. Then come its state in words,
 * `Setting up…` while it sets itself up and when an offline machine was last seen, unless its
 * reason already says it is offline. A reading shows only as that reason, so the row warns of what
 * Needs attention raises and nothing else. An offline machine says only that it is offline, since
 * what else the hub knows of it is old. `label` is what its link is called, as `machineLabel` says
 * it.
 */
export const linesOf = (machine: Machine, item: Item | null, now: number) => {
  const rest = item?.kind === "offline" ? [] : [stateFact(machine, now)];

  const label = machineLabel(
    machine,
    item,
    rest.map(({ heard }) => heard)
  );

  return {
    facts: [
      ...(item === null
        ? []
        : [{ ...plain(reasonOf(item)), severity: item.severity }]),
      ...rest,
    ],
    here: machine.here,
    mark: item?.severity ?? null,
    missing: missingCount(machine),
    name: machine.name,
    state: machine.state,
    label,
  } satisfies Lines;
};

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

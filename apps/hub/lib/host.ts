import { ago, formatGb, meter, shareOf, sizeOf, span } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";

/** What a hub may ask root on a machine to do, in the order the page offers them. */
export const ROOT_OPS = [
  "restart-unit",
  "journal",
  "updates",
  "reboot",
] as const;

export type RootOp = (typeof ROOT_OPS)[number];

/** A system service as its machine's devboxd reports it. */
export type Service = Host["services"][number];

/** A running process as its machine's devboxd reports it. */
export type Process = Host["processes"][number];

/** A listening socket as its machine's devboxd reports it. */
export type Port = Host["ports"][number];

const isRootOp = (op: string): op is RootOp =>
  ROOT_OPS.some((known) => known === op);

/**
 * The ops a hub may ask root on `machine` to do: the ones its `daemon.json` allows that this page
 * knows, and none while the machine is offline, since nothing there would answer.
 */
export const allowedOps = ({ host, state }: Machine) =>
  new Set<RootOp>(
    host === undefined || state === "offline"
      ? []
      : (host.ops ?? []).filter(isRootOp)
  );

/** The command root runs on a machine to let a hub ask for every op. */
export const OPS_COMMAND = `devboxd enroll --ops ${ROOT_OPS.join(",")}`;

/** Where the README says how to install devboxd on a machine. */
export const DAEMON_README =
  "https://github.com/PunGrumpy/devbox#install-the-daemon-as-root";

/**
 * What the page says over a host it shows: nothing for a machine that reports now, and for an
 * offline one when the hub received what it shows, since every number in it is that old.
 */
export const staleNote = ({ host, state }: Machine, now: number) =>
  host === undefined || state !== "offline"
    ? null
    : `Offline. What follows is what its devboxd sent ${ago(host.receivedAt, now)}, at ${new Date(host.receivedAt).toLocaleString("en")}.`;

/** Which services a list shows: all of them, or only the failed ones. */
export type ServiceFilter = "all" | "failed";

export const isFailed = ({ active }: Pick<Service, "active">) =>
  active === "failed";

const collator = new Intl.Collator("en", { numeric: true });

const holds = (text: string, query: string) =>
  text.toLowerCase().includes(query.trim().toLowerCase());

/**
 * The services a list shows, failed first and by name within each, keeping those that `filter`
 * keeps and whose unit or description holds `query`, in any case.
 */
export const servicesShown = (
  services: readonly Service[],
  filter: ServiceFilter,
  query: string
) =>
  services
    .filter(
      (service) =>
        (filter === "all" || isFailed(service)) &&
        (holds(service.unit, query) || holds(service.description, query))
    )
    .toSorted(
      (left, right) =>
        Number(isFailed(right)) - Number(isFailed(left)) ||
        collator.compare(left.unit, right.unit)
    );

// WARNING: these mirror UNIT and RESTARTABLE in packages/machine/src/fields.ts and packages/daemon/src/ops.ts. devboxd decides again, so a looser copy only offers a restart it then refuses.
const UNIT = /^[A-Za-z0-9][A-Za-z0-9@_.:-]{0,246}\.service$/u;

const NEVER_RESTARTED = new Set(["devboxd.service", "devbox-updates.service"]);

const RESTARTABLE = [
  { active: "active", sub: "running" },
  { active: "activating", sub: "auto-restart" },
  { active: "failed", sub: null },
] as const;

/**
 * Whether the page offers to restart `service`: devboxd restarts a service with a running process,
 * one systemd waits to start again after it crashed, and one that failed, never its own unit or the
 * one its security updates run in. It reads the unit's type itself and refuses a oneshot, which the
 * inventory does not say, so that refusal comes back from the machine with its reason.
 */
export const canRestart = ({ active, sub, unit }: Service) =>
  UNIT.test(unit) &&
  !NEVER_RESTARTED.has(unit) &&
  RESTARTABLE.some(
    (row) => row.active === active && (row.sub === null || row.sub === sub)
  );

const USER_MANAGER = /^user@\d+\.service$/u;

/** What the page asks before it restarts `unit` on `machine`, which says what else stops with it. */
export const restartQuestion = (machine: string, unit: string) =>
  USER_MANAGER.test(unit)
    ? `Restart ${unit} on ${machine}? It stops and starts every user service under it, which ends every agent session T3 Code runs there.`
    : `Restart ${unit} on ${machine}? Whatever it serves stops for a moment.`;

/** How long a service has been in its state, such as `12d`, or null where systemd does not say. */
export const sinceText = ({ since }: Pick<Service, "since">, now: number) =>
  since === null || Number.isNaN(Date.parse(since))
    ? null
    : span(now - Date.parse(since));

/** What systemd says of a service beside its state, such as `running` or `exited`, or null when it says nothing more. */
export const subOf = ({ active, sub }: Pick<Service, "active" | "sub">) =>
  sub === "" || sub === active ? null : sub;

/** A column of the processes table, and the way it sorts first. */
export type ProcessKey = "name" | "pid" | "user" | "cpu" | "memory";

export interface ProcessSort {
  readonly direction: "ascending" | "descending";
  readonly key: ProcessKey;
}

/** The processes table's columns in order: whether each sits at the end of its cell, and how it sorts first. */
export const PROCESS_COLUMNS = [
  { end: false, first: "ascending", key: "name", label: "Process" },
  { end: true, first: "ascending", key: "pid", label: "PID" },
  { end: false, first: "ascending", key: "user", label: "User" },
  { end: true, first: "descending", key: "cpu", label: "CPU" },
  { end: true, first: "descending", key: "memory", label: "Memory" },
] as const satisfies readonly {
  end: boolean;
  first: ProcessSort["direction"];
  key: ProcessKey;
  label: string;
}[];

/** The processes table opens busiest first. */
export const BUSIEST: ProcessSort = { direction: "descending", key: "cpu" };

const ORDER = {
  cpu: (left, right) => left.cpu - right.cpu,
  memory: (left, right) => left.memory - right.memory,
  name: (left, right) => collator.compare(left.name, right.name),
  pid: (left, right) => left.pid - right.pid,
  user: (left, right) => collator.compare(left.user, right.user),
} satisfies Record<ProcessKey, (left: Process, right: Process) => number>;

/** `processes` sorted by `sort`, and by pid within a tie, so the order holds from one report to the next. */
export const sortProcesses = (
  processes: readonly Process[],
  sort: ProcessSort
) => {
  const order = ORDER[sort.key];
  const sign = sort.direction === "ascending" ? 1 : -1;

  return processes.toSorted(
    (left, right) => sign * order(left, right) || left.pid - right.pid
  );
};

/** The sort after a press on column `key`: its first direction, or the other way when it already sorts. */
export const nextProcessSort = (sort: ProcessSort, key: ProcessKey) => {
  if (sort.key !== key) {
    const column = PROCESS_COLUMNS.find((each) => each.key === key);

    return {
      direction: column?.first ?? "ascending",
      key,
    } satisfies ProcessSort;
  }

  return {
    direction: sort.direction === "ascending" ? "descending" : "ascending",
    key,
  } satisfies ProcessSort;
};

const MEBIBYTE = 1024 ** 2;
const GIBIBYTE = 1024 ** 3;

/** Bytes as the page writes a process's memory: whole MB under 1 GB, else GB as `formatGb` writes it. */
export const formatBytes = (bytes: number) =>
  bytes < GIBIBYTE
    ? `${Math.round(Math.max(0, bytes) / MEBIBYTE)} MB`
    : `${formatGb(bytes)} GB`;

const TENTH = 10;

/** A process's CPU, the percent of one core it uses: `0.4%`, `112%`. */
export const cpuText = (cpu: number) =>
  `${cpu < TENTH ? (Math.round(cpu * TENTH) / TENTH).toFixed(1) : Math.round(cpu)}%`;

/** The listening ports, by port, then by protocol and address. */
export const sortPorts = (ports: readonly Port[]) =>
  ports.toSorted(
    (left, right) =>
      left.port - right.port ||
      collator.compare(left.protocol, right.protocol) ||
      collator.compare(left.address, right.address)
  );

/** One disk as the page draws it: where it is mounted, what it is, and how full. */
export interface DiskRow {
  readonly detail: string;
  readonly meter: ReturnType<typeof meter>;
  readonly mount: string;
}

/** Every disk of a host, the root first and then by where each is mounted. */
export const disksOf = ({ disks }: Pick<Host, "disks">) =>
  disks
    .toSorted(
      (left, right) =>
        Number(right.mount === "/") - Number(left.mount === "/") ||
        collator.compare(left.mount, right.mount)
    )
    .map(
      (disk) =>
        ({
          detail: `${disk.device} · ${disk.fs}`,
          meter: meter("disk", shareOf(disk), sizeOf(disk)),
          mount: disk.mount,
        }) satisfies DiskRow
    );

/** A host's swap as a meter, or null on a machine with none. */
export const swapOf = ({ swap }: Pick<Host, "swap">) =>
  swap === null || swap.total <= 0
    ? null
    : meter("memory", shareOf(swap), sizeOf(swap));

const counted = (count: number, one: string, many = `${one}s`) =>
  `${count} ${count === 1 ? one : many}`;

/** What waits to be installed, in words, and how much it needs the person. */
export interface UpdatesView {
  readonly checked: string;
  readonly checkedOn: string;
  readonly headline: string;
  readonly reboot: boolean;
  readonly security: number;
  readonly sentence: string;
}

/**
 * What a host's package manager has to install, or null where devboxd could not tell: how many
 * wait, how many of them fix security, whether the machine waits for a reboot, and when it looked.
 */
export const updatesOf = ({ updates }: Pick<Host, "updates">, now: number) => {
  if (updates === null) {
    return null;
  }

  const { checkedAt, pending, rebootRequired, security: fixes } = updates;

  return {
    checked: `Checked ${ago(checkedAt, now)}`,
    checkedOn: new Date(checkedAt).toLocaleString("en"),
    headline:
      pending === 0 ? "Up to date" : `${counted(pending, "update")} waiting`,
    reboot: rebootRequired,
    security: fixes,
    sentence: [
      fixes === 0 ? null : `${fixes} for security`,
      rebootRequired ? "a reboot is required" : null,
    ]
      .filter((part) => part !== null)
      .join(", "),
  } satisfies UpdatesView;
};

/** What a host says at a glance on a machine's Overview, and what needs the person first. */
export interface Glance {
  readonly failed: readonly string[];
  readonly reboot: boolean;
  readonly running: number;
  readonly services: number;
}

/** The services that failed on a host, by name, whether it waits for a reboot, and how many run. */
export const glanceOf = ({ services, updates }: Host) => {
  const failed: string[] = [];
  let active = 0;

  for (const service of services) {
    if (isFailed(service)) {
      failed.push(service.unit);
    }

    if (service.active === "active") {
      active += 1;
    }
  }

  return {
    failed: failed.toSorted(collator.compare),
    reboot: updates?.rebootRequired === true,
    running: active,
    services: services.length,
  } satisfies Glance;
};

/** How many of something, in words: `1 service`, `3 services`. */
export const countWords = counted;

/** The journal lines a person can ask for at once, as devboxd allows. */
export const JOURNAL_LINES = [50, 200, 500] as const;

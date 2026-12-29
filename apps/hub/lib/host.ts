import { exactTime } from "@/lib/activity";
import { countText, listed } from "@/lib/count";
import { ago, formatGb, meter, shareOf, sizeOf, span } from "@/lib/machines";
import type { Host, Machine } from "@/lib/machines";
import { leastFor, may, ROLES, roleSentence } from "@/lib/roles";
import type { Ask, Role } from "@/lib/roles";
import { remember } from "@/lib/same";

export const ROOT_OPS = [
  "restart-unit",
  "journal",
  "updates",
  "reboot",
  "project",
  "remove-project",
  "deploy",
  "project-log",
  "project-secret",
  "backup-project",
  "database",
  "backup-database",
  "remove-database",
  "connections",
] as const;

export type RootOp = (typeof ROOT_OPS)[number];

/** A system service as its machine's devboxd reports it. */
export type Service = Host["services"][number];

type Process = Host["processes"][number];

type Port = Host["ports"][number];

const isRootOp = (op: string): op is RootOp =>
  ROOT_OPS.some((known) => known === op);

const OP = /^[a-z][a-z-]{0,62}$/u;

const opsOf = ({ host }: Pick<Machine, "host">) =>
  (host?.ops ?? []).filter(isRootOp);

type Withheld =
  | { readonly why: "no-daemon" }
  | { readonly why: "offline" }
  | { readonly why: "silent" }
  | { readonly why: "untrusted" }
  | { readonly why: "not-allowed"; readonly ops: readonly RootOp[] }
  | {
      readonly why: "role";
      readonly ops: readonly RootOp[];
      readonly role: Role;
    };

type Asked = Parameters<typeof may>[2];

/**
 * Why the hub would refuse all of `ops` on `machine`, or null when it would take one. The hub
 * takes an op only from a machine whose report says it trusts the hub's key, as `admit` in the
 * hub checks, and the machine then does only the ops its `daemon.json` allows.
 */
export const withheldOf = (
  machine: Pick<Machine, "host" | "role" | "spoke" | "state">,
  ops: readonly RootOp[],
  asked?: Asked
) => {
  if (machine.host === undefined) {
    return { why: "no-daemon" } satisfies Withheld;
  }

  const { role } = machine;
  const reached = ops.filter((op) => may(role, op, asked));

  if (role !== undefined && reached.length === 0) {
    return { ops, role, why: "role" } satisfies Withheld;
  }

  if (machine.state === "offline") {
    return { why: "offline" } satisfies Withheld;
  }

  if (machine.spoke !== "trusted") {
    return {
      why: machine.spoke === null ? "silent" : "untrusted",
    } satisfies Withheld;
  }

  const allowed = new Set(opsOf(machine));

  return reached.some((op) => allowed.has(op))
    ? null
    : ({ ops: reached, why: "not-allowed" } satisfies Withheld);
};

const either = (ops: readonly string[]) =>
  ops.length < 2
    ? ops.join("")
    : `${ops.slice(0, -1).join(", ")} or ${ops.at(-1)}`;

const WITHHELD = {
  "no-daemon": (name) =>
    `${name} does not run the daemon as root, devboxd, which is what takes these from a hub.`,
  offline: (name) =>
    `${name} is offline, so the hub can ask it for nothing until it reports again.`,
  silent: (name) =>
    `${name} has not told this hub whether it trusts the hub's key, so the hub asks it for nothing.`,
  untrusted: (name) =>
    `${name} does not trust this hub's key, so the hub asks it for nothing.`,
} satisfies Record<
  Exclude<Withheld["why"], "not-allowed" | "role">,
  (name: string) => string
>;

const DOING = {
  "backup-database": "restoring a dump",
  "backup-project": "backing a project up",
  connections: "seeing what a machine talks to",
  database: "setting up a database",
  deploy: "deploying",
  journal: "reading a journal",
  project: "setting up a project",
  "project-log": "reading what a project printed",
  "project-secret": "writing its secrets",
  reboot: "rebooting a machine",
  "remove-database": "removing one",
  "remove-project": "removing one",
  "restart-unit": "restarting a service",
  updates: "installing security updates",
} as const satisfies Record<RootOp, string>;

const lowest = (asks: readonly Ask[]) =>
  ROLES.find((role) => asks.some((ask) => leastFor(ask) === role)) ?? "owner";

const beyond = (ops: readonly RootOp[], role: Role) => {
  const least = lowest(ops);

  const doing = ops.flatMap((op) =>
    leastFor(op) === least ? [DOING[op]] : []
  );

  const said = listed(doing);

  return roleSentence(
    `${said.slice(0, 1).toUpperCase()}${said.slice(1)}`,
    least,
    role,
    doing.length === 1 ? "takes" : "take"
  );
};

const isOnlyConnections = (ops: readonly RootOp[]) =>
  ops.every((op) => op === "connections");

/** Why the hub asks `name` for none of some ops, in one sentence. */
export const withheldSentence = (name: string, withheld: Withheld) => {
  if (withheld.why === "role") {
    return beyond(withheld.ops, withheld.role);
  }

  if (withheld.why === "not-allowed" && isOnlyConnections(withheld.ops)) {
    return `${name} does not let the hub ask what it talks to.`;
  }

  return withheld.why === "not-allowed"
    ? `${name} does not allow ${either(withheld.ops)}, so the hub cannot ask for it.`
    : WITHHELD[withheld.why](name);
};

/**
 * The ops of `wanted` a page has to explain: those `machine` does not take from this hub, or all of
 * them where the person's role reaches none.
 */
export const unmetOps = (machine: Machine, wanted: readonly RootOp[]) => {
  const reached = wanted.filter((op) => may(machine.role, op));
  const allowed = allowedOps(machine);

  return reached.length === 0
    ? wanted
    : reached.filter((op) => !allowed.has(op));
};

/**
 * The ops `devboxd enroll --ops` names to let the hub ask for `wanted` on `machine`: the ones its
 * `daemon.json` allows now, so a run of `enroll` takes none away, and `wanted`, in the page's order.
 * After them come the ones this page does not ask for itself, such as `workspace`.
 */
export const opsWith = (
  { host }: Pick<Machine, "host">,
  wanted: readonly RootOp[]
) => {
  const allowed = (host?.ops ?? []).filter((op) => OP.test(op));
  const has = new Set<string>([...allowed, ...wanted]);

  return [
    ...ROOT_OPS.filter((op) => has.has(op)),
    ...allowed.filter((op) => !isRootOp(op)),
  ];
};

/** The hub a machine's devboxd reports to, as this page knows it: its address and its key. */
export interface DaemonHub {
  readonly key: string;
  readonly url: string;
}

/**
 * The hub this page's devboxd commands name: a hub on Cloudflare (`enroll`), the one devboxd
 * reports to, at the page's own address and with the key it serves. Null anywhere else.
 */
export const daemonHubOf = (enroll: boolean, key: string | null) =>
  enroll && key !== null && typeof window !== "undefined"
    ? ({ key, url: window.location.origin } satisfies DaemonHub)
    : null;

// WARNING: these narrow what the page puts in a command a person runs as root to what enroll takes: PublicKey and HubUrl in packages/machine, and a name as recipe.ts allows one.
const HUB_KEY = /^[A-Za-z0-9_-]{43}$/u;

const HUB_URL =
  /^(?:https:\/\/[A-Za-z0-9.-]+|http:\/\/(?:127\.0\.0\.1|localhost))(?::\d{1,5})?$/u;

const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;

const CODE = /^[A-Za-z0-9_-]+$/u;

const fits = (hub: DaemonHub, name: string) =>
  HUB_KEY.test(hub.key) && HUB_URL.test(hub.url) && NAME.test(name);

const enrollFlags = (hub: DaemonHub, name: string, ops: readonly string[]) =>
  [
    `--hub ${hub.url}`,
    `--trust=${hub.key}`,
    `--name ${name}`,
    ops.length === 0 ? "--ops=" : `--ops ${ops.join(",")}`,
  ].join(" ");

/**
 * The whole `devboxd enroll` root runs on `name` to let this hub ask for `ops`, or null when the
 * page cannot write it all. A devboxd up to 0.2.0 drops the keys, the ops and the name a run of
 * `enroll` leaves out, and a newer one keeps them for the same hub, so the hub, its key and the name
 * the machine reports as are each here or there is no command.
 */
export const enrollCommand = (
  hub: DaemonHub | null,
  name: string,
  ops: readonly string[]
) =>
  hub === null || ops.length === 0 || !fits(hub, name)
    ? null
    : `sudo devboxd enroll ${enrollFlags(hub, name, ops)}`;

const DAEMON_SCRIPT =
  "https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh";

/**
 * The whole command that installs devboxd on a server and joins it to `hub` as `name`, or null when
 * something in it could break out of its word. The code goes in the environment, where no process
 * list and no sudo log shows it: `daemon.sh` and `enroll` both refuse one in an argument. With no
 * ops it ends in `--ops=`, since a server that joined this hub before keeps the ones a run leaves
 * out. An older devboxd takes that too, and takes `none` for an op it does not know.
 */
export const joinCommand = (
  hub: DaemonHub,
  { code, name, ops }: { code: string; name: string; ops: readonly RootOp[] }
) =>
  fits(hub, name) && CODE.test(code)
    ? `curl -fsSL ${DAEMON_SCRIPT} | DEVBOX_JOIN=${code} sudo --preserve-env=DEVBOX_JOIN sh -s -- ${enrollFlags(hub, name, ops)}`
    : null;

/** What the page says under {@link enrollCommand}: what it cannot know, and so leaves out. */
export const ENROLL_CAVEAT =
  "The key here takes the place of every key the machine trusts, so add any other --trust root gave it before, and its --etc or --state.";

/**
 * What root on `name` does about `withheld` when the page cannot write the whole command: run
 * `enroll` again with the flags it gave before and the one it lacks. Null when root can do nothing.
 */
export const enrollAgain = (
  name: string,
  withheld: Withheld,
  ops: readonly string[]
) => {
  if (withheld.why === "untrusted") {
    return `Root on ${name} trusts it by running devboxd enroll again with the flags it gave before and --trust with this hub's key.`;
  }

  return withheld.why === "not-allowed"
    ? `Root on ${name} allows it by running devboxd enroll again with the flags it gave before and --ops ${ops.join(",")}.`
    : null;
};

/** What a hub misses on a machine that reports by its spoke. `devbox up` says it with the same words. */
export const WITHOUT_ROOT =
  "devbox runs here as one user, so the hub cannot see this machine's services, ports and updates, or run projects and databases on it.";

const NOT_LINUX: ReadonlySet<Machine["kind"]> = new Set(["mac", "windows"]);

/**
 * Whether `machine` is Linux and reports by its spoke alone, so devboxd would add what
 * {@link WITHOUT_ROOT} says. One that does not trust the hub takes nothing from it either way.
 */
export const lacksRoot = ({
  host,
  hostPassedOver,
  kind,
  spoke,
  state,
}: Pick<Machine, "host" | "hostPassedOver" | "kind" | "spoke" | "state">) => {
  const sent = host ?? hostPassedOver;

  return (
    sent === undefined &&
    spoke === "trusted" &&
    state !== "offline" &&
    !NOT_LINUX.has(kind)
  );
};

const opsOn: (machine: Machine) => ReadonlySet<RootOp> = remember(
  (machine: Machine) =>
    new Set(ROOT_OPS.filter((op) => withheldOf(machine, [op]) === null))
);

const NO_OPS: ReadonlySet<RootOp> = new Set();

/**
 * The ops this hub would take for `machine` now, as {@link withheldOf} decides each, and none where
 * the hub does not list the machine.
 */
export const allowedOps = (machine: Machine | null | undefined) =>
  machine === null || machine === undefined ? NO_OPS : opsOn(machine);

/** Whether the hub can ask `machine` to run a project now. */
export const takesProjects = (machine: Machine) =>
  allowedOps(machine).has("project");

/** A dump takes a lower role than a restore, though both are `backup-database`. */
export const canDump = (machine: Machine) =>
  withheldOf(machine, ["backup-database"], { act: "dump" }) === null;

/** How often devboxd sends what it reads, as `REPORT_MS` in `packages/daemon/src/dial.ts` says. */
export const REPORT_MS = 60_000;

/**
 * How old a host is before the page says so: three reports, so one late or lost report and the
 * page's own wait between reads of the hub never set it off, and a devboxd that stopped does.
 */
export const STALE_AFTER_MS = 3 * REPORT_MS;

/** Whether the hub received `host` so long ago that devboxd has missed reports since. */
export const isStale = (
  { receivedAt }: Pick<Host, "receivedAt">,
  now: number
) => now - Date.parse(receivedAt) > STALE_AFTER_MS;

// WARNING: this mirrors MAX_HOST_FRAME_BYTES in packages/machine/src/wire.ts.
/** What the page says of a report from devboxd that the hub passes over for its length. */
export const TOO_LONG = "longer than the 256 KiB the hub reads";

/** What a person does about a report that is {@link TOO_LONG}. devboxd leaves the rest out itself. */
export const MAKE_SHORTER =
  "To make the report shorter, remove projects or databases that nobody needs.";

/** What the page says where the hub has passed over every report from devboxd on `name`, and so has none to show. */
export const neverRead = (name: string) =>
  `Each report from the daemon on ${name} is ${TOO_LONG}, so there is nothing to show here yet. What runs there goes on. ${MAKE_SHORTER}`;

/**
 * What the page says over a host it shows: nothing for one the hub received within
 * {@link STALE_AFTER_MS}, and otherwise when it received it, since every number in it is that old.
 * Where the hub passes over what devboxd sends now, it says so at once, and why.
 */
export const staleNote = (
  { host, hostPassedOver, name, state }: Machine,
  now: number
) => {
  if (host === undefined) {
    return null;
  }

  const at = exactTime(host.receivedAt);

  if (state === "offline") {
    return `Offline. What follows is what its daemon sent ${ago(host.receivedAt, now)}, at ${at}.`;
  }

  if (hostPassedOver !== undefined) {
    return `Each report from the daemon on ${name} is now ${TOO_LONG}. What follows is what it sent ${ago(host.receivedAt, now)}, at ${at}. What runs there goes on. ${MAKE_SHORTER}`;
  }

  return isStale(host, now)
    ? `The daemon on ${name} has sent nothing new for ${span(now - Date.parse(host.receivedAt))}, though it reports each minute. What follows is what it sent at ${at}.`
    : null;
};

const isFailed = ({ active }: Pick<Service, "active">) => active === "failed";

const collator = new Intl.Collator("en", { numeric: true });

// WARNING: these mirror UNIT and RESTARTABLE in packages/machine/src/fields.ts and packages/daemon/src/ops.ts. devboxd decides again, so a looser copy only offers a restart it then refuses.
const UNIT = /^[A-Za-z0-9][A-Za-z0-9@_.:-]{0,246}\.service$/u;

/** The unit devboxd installs security updates in, whose journal says how they go. */
export const UPDATES_UNIT = "devbox-updates.service";

const NEVER_RESTARTED = new Set(["devboxd.service", UPDATES_UNIT]);

/**
 * Whether the hub reads `unit`'s journal: a name it takes, which leaves out one systemd escapes,
 * such as `systemd-fsck@dev-disk-by\x2duuid-1234.service`, though devboxd lists it.
 */
export const canReadJournal = (unit: string) => UNIT.test(unit);

export const mayReadJournal = ({ role }: Machine, unit: string) =>
  canReadJournal(unit) && may(role, "journal", { unit });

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

const SECOND_MS = 1000;
const MINUTE_MS = 60 * SECOND_MS;
const HOUR_MS = 60 * MINUTE_MS;
const DAY_MS = 24 * HOUR_MS;

const twoUnits = (
  ms: number,
  big: readonly [number, string],
  small: readonly [number, string]
) => {
  const whole = Math.floor(ms / big[0]);
  const rest = Math.floor((ms % big[0]) / small[0]);

  return rest === 0
    ? `${whole}${big[1]}`
    : `${whole}${big[1]} ${rest}${small[1]}`;
};

/**
 * How long something has run, as ServerOS writes uptime: in days and hours, `9d 2h`, or hours and
 * minutes, `3h 20m`, under that in minutes or seconds alone, always cut down, never rounded up.
 */
export const uptimeText = (milliseconds: number) => {
  const ms = Math.max(0, milliseconds);

  if (ms >= DAY_MS) {
    return twoUnits(ms, [DAY_MS, "d"], [HOUR_MS, "h"]);
  }

  if (ms >= HOUR_MS) {
    return twoUnits(ms, [HOUR_MS, "h"], [MINUTE_MS, "m"]);
  }

  return ms >= MINUTE_MS
    ? `${Math.floor(ms / MINUTE_MS)}m`
    : `${Math.floor(ms / SECOND_MS)}s`;
};

/** How long a service has been in its state, such as `9d 2h`, or null where systemd does not say. */
export const sinceText = ({ since }: Pick<Service, "since">, now: number) =>
  since === null || Number.isNaN(Date.parse(since))
    ? null
    : uptimeText(now - Date.parse(since));

type ProcessKey = "name" | "pid" | "user" | "cpu" | "memory";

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

const KIBIBYTE = 1024;
const MEBIBYTE = 1024 ** 2;
const GIBIBYTE = 1024 ** 3;

/**
 * Memory as the page writes it, in binary units: whole KiB under half a MiB, which would round to
 * 0 MiB, whole MiB under 1 GiB, else GiB as `formatGb` rounds it. Any memory at all is at least
 * 1 KiB.
 */
export const formatMemory = (bytes: number) => {
  if (bytes < MEBIBYTE / 2) {
    return `${Math.max(bytes > 0 ? 1 : 0, Math.round(bytes / KIBIBYTE))} KiB`;
  }

  return bytes < GIBIBYTE
    ? `${Math.round(bytes / MEBIBYTE)} MiB`
    : `${formatGb(bytes)} GiB`;
};

const portKey = ({ address, port, process, protocol }: Port) =>
  `${protocol} ${address} ${port} ${process ?? ""}`;

/**
 * The listening ports, by port, then by protocol, address and process, each once: processes that
 * share a socket, such as a server's workers, are one row, and no two rows have the same `key`.
 */
export const sortPorts = (ports: readonly Port[]) => {
  const rows = new Map<string, Port>();

  for (const port of ports.toSorted(
    (left, right) =>
      left.port - right.port ||
      collator.compare(left.protocol, right.protocol) ||
      collator.compare(left.address, right.address) ||
      collator.compare(left.process ?? "", right.process ?? "")
  )) {
    rows.set(portKey(port), port);
  }

  return [...rows].map(([key, port]) => ({ ...port, key }));
};

/** The parts of a host its daemon names in `unread` when it could not send them. */
type HostPart = "disks" | "ports" | "processes" | "reboot" | "services";

/** Whether the daemon could not send `part` of a host, whose empty list then says nothing. */
export const isUnread = (
  { unread = [] }: Pick<Host, "unread">,
  part: HostPart
) => unread.includes(part);

/** What stands in place of a list the daemon on `name` could not send. */
export const unreadText = (name: string, what: string) =>
  `The daemon on ${name} could not send its ${what}, so the hub does not know them.`;

/** A host's swap as a meter, or null on a machine with none. */
export const swapOf = ({ swap }: Pick<Host, "swap">) =>
  swap === null || swap.total <= 0
    ? null
    : meter("memory", shareOf(swap), sizeOf(swap));

const counted = (count: number, one: string, many = `${one}s`) =>
  `${countText(count)} ${count === 1 ? one : many}`;

/**
 * What a host's package manager has to install, or null where devboxd could not tell: how many
 * wait, how many of them fix security, whether the machine waits for a reboot, and when it looked.
 */
export const updatesOf = (
  host: Pick<Host, "unread" | "updates">,
  now: number
) => {
  if (host.updates === null) {
    return null;
  }

  const { checkedAt, pending, security: fixes } = host.updates;

  const told = [
    ...(pending === 0
      ? []
      : [`${fixes === 0 ? "none" : countText(fixes)} for security`]),
    ...(isUnread(host, "reboot")
      ? []
      : [
          host.updates.rebootRequired
            ? "a reboot is required"
            : "no reboot needed",
        ]),
  ].join(", ");

  return {
    checkedAt,
    checked: `Checked ${ago(checkedAt, now)}`,
    headline:
      pending === 0 ? "Up to date" : `${counted(pending, "update")} waiting`,
    sentence:
      told === "" ? null : `${told.charAt(0).toUpperCase()}${told.slice(1)}`,
  };
};

/**
 * What the page asks before it installs security updates on `name`, from what its devboxd said
 * waits: how many, that none did when it last looked, or that it did not say.
 */
export const updatesQuestion = (name: string, updates: Host["updates"]) => {
  const after = "A service they touch may restart while they install.";

  if (updates === null) {
    return `Install security updates on ${name}? Its daemon did not say what waits. ${after}`;
  }

  return updates.security === 0
    ? `${name} said no security update waited when it last looked. Install security updates anyway? ${after}`
    : `Install the ${counted(updates.security, "security update")} waiting on ${name}? ${after}`;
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

const HIDES_NARROW = "@max-2xl:hidden";

/** The classes that hide a column of the processes where the table has no room for it. */
export const PROCESS_HIDES = {
  cpu: "",
  memory: "",
  name: "",
  pid: HIDES_NARROW,
  user: HIDES_NARROW,
} satisfies Record<ProcessSort["key"], string>;

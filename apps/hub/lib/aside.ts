import { newestRun } from "@/lib/activity";
import { machineAgents } from "@/lib/agents";
import { countText } from "@/lib/count";
import { missingCount } from "@/lib/drift";
import { disksOf, glanceOf, updatesOf } from "@/lib/host";
import type { UpdatesView } from "@/lib/host";
import {
  ago,
  formatGb,
  hubLatency,
  linkSentence,
  vitalsMeters,
} from "@/lib/machines";
import type { Level, Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import type { MachineTab } from "@/lib/route";
import { listedSockets } from "@/lib/services";

interface UsageRow {
  readonly key: "cpu" | "disk" | "memory";
  readonly label: string;
  readonly level: Level;
  readonly percent: number;
  readonly text: string;
}

const coresOf = (cores: number | undefined) =>
  cores === undefined ? "" : ` of ${cores} ${cores === 1 ? "core" : "cores"}`;

const usedOf = ({ total, used }: { total: number; used: number }) =>
  `${formatGb(used)} of ${formatGb(total)} GiB`;

const rootDisk = (machine: Machine) => {
  const [root] = machine.host === undefined ? [] : disksOf(machine.host);

  return root === undefined
    ? null
    : ({
        key: "disk",
        label: "Disk",
        level: root.meter.level,
        percent: root.meter.fill,
        text: root.meter.value,
      } satisfies UsageRow);
};

/**
 * What a machine uses of what it has, as its page's aside lists it: CPU against its cores, then
 * memory and disk against their size, each filled to its share. A reading the machine did not
 * send is left out. Without a spoke's report, the disk is devboxd's root disk.
 */
export const usageRows = (machine: Machine) => {
  const { vitals } = machine;

  if (vitals === null) {
    const disk = rootDisk(machine);

    return disk === null ? [] : [disk];
  }

  const meters = new Map(vitalsMeters(vitals).map((each) => [each.key, each]));
  const rows: UsageRow[] = [];
  const cpu = meters.get("cpu");
  const memory = meters.get("memory");
  const disk = meters.get("disk");

  if (cpu !== undefined) {
    rows.push({
      key: "cpu",
      label: "CPU",
      level: cpu.level,
      percent: cpu.fill,
      text: `${cpu.percent}${coresOf(vitals.cores)}`,
    });
  }

  if (memory !== undefined) {
    rows.push({
      key: "memory",
      label: "Memory",
      level: memory.level,
      percent: memory.fill,
      text: usedOf(vitals.memory),
    });
  }

  if (disk !== undefined) {
    rows.push({
      key: "disk",
      label: "Disk",
      level: disk.level,
      percent: disk.fill,
      text: usedOf(vitals.disk),
    });
  }

  return rows;
};

type JumpTone = "urgent" | "warning";

/** One row of the aside's jump list: a tab or page, its one-line state, and what needs a look. */
export interface JumpRow {
  readonly href: string;
  readonly key: Exclude<MachineTab, "overview" | "processes"> | "agents";
  readonly label: string;
  /** What needs a look there, such as `3 failed`, or null. */
  readonly note: { readonly text: string; readonly tone: JumpTone } | null;
  /** The tab's state in a few words, such as `37 of 47`, or null where the machine did not say. */
  readonly state: string | null;
}

const tabHref = (name: string, tab: MachineTab) =>
  hrefOf({ kind: "machine", name, tab });

const servicesRow = ({ host, name }: Machine) => {
  const glance = host === undefined ? null : glanceOf(host);

  return {
    href: tabHref(name, "services"),
    key: "services",
    label: "Services",
    note:
      glance === null || glance.failed.length === 0
        ? null
        : { text: `${glance.failed.length} failed`, tone: "urgent" },
    state: glance === null ? null : `${glance.running} of ${glance.services}`,
  } satisfies JumpRow;
};

const networkRow = ({ host, name }: Machine) =>
  ({
    href: tabHref(name, "network"),
    key: "network",
    label: "Network",
    note: null,
    state:
      host === undefined || !listedSockets(host)
        ? null
        : `${host.ports.length} listening`,
  }) satisfies JumpRow;

const waitingWords = (pending: number) =>
  pending === 0 ? "Up to date" : `${countText(pending)} waiting`;

const updatesNote = (updates: UpdatesView | null) => {
  const parts = [
    ...(updates === null || updates.security === 0
      ? []
      : [`${countText(updates.security)} security`]),
    ...(updates?.reboot === true ? ["reboot"] : []),
  ];

  return parts.length === 0
    ? null
    : ({ text: parts.join(", "), tone: "warning" } as const);
};

const updatesRow = ({ host, name }: Machine, now: number) => {
  const updates = host === undefined ? null : updatesOf(host, now);

  return {
    href: tabHref(name, "updates"),
    key: "updates",
    label: "Updates",
    note: updatesNote(updates),
    state: updates === null ? null : waitingWords(host?.updates?.pending ?? 0),
  } satisfies JumpRow;
};

const agentsRow = (machine: Machine) => {
  const agents = machineAgents(machine);
  const waiting = agents.filter(({ status }) => status === "blocked").length;

  return {
    href: hrefOf({ kind: "agents", machine: machine.name }),
    key: "agents",
    label: "Agents",
    note: waiting === 0 ? null : { text: `${waiting} waiting`, tone: "urgent" },
    state:
      machine.rex === null || machine.state === "offline"
        ? null
        : String(agents.length),
  } satisfies JumpRow;
};

const activityRow = (machine: Machine, now: number) => {
  const run = newestRun(machine);

  return {
    href: tabHref(machine.name, "activity"),
    key: "activity",
    label: "Activity",
    note: run?.status === "failed" ? { text: "failed", tone: "urgent" } : null,
    state: run === undefined ? null : ago(run.startedAt, now),
  } satisfies JumpRow;
};

const workspaceRow = (machine: Machine) => {
  const missing = missingCount(machine);

  return {
    href: tabHref(machine.name, "workspace"),
    key: "workspace",
    label: "Workspace",
    note:
      missing === 0 ? null : { text: `${missing} missing`, tone: "warning" },
    state: null,
  } satisfies JumpRow;
};

/**
 * The aside's way to the rest of a machine, each row with its state in a few words: how many
 * services run, how many ports listen, what updates wait, how many agents Rex reports and how
 * many wait, the newest run, and what the workspace lacks. Each says what needs a look there.
 */
export const jumpRows = (machine: Machine, now: number) =>
  [
    servicesRow(machine),
    networkRow(machine),
    updatesRow(machine, now),
    agentsRow(machine),
    {
      href: tabHref(machine.name, "logs"),
      key: "logs",
      label: "Logs",
      note: null,
      state: null,
    },
    activityRow(machine, now),
    workspaceRow(machine),
  ] satisfies readonly JumpRow[];

const HUB_LINES = ["trust", "agents", "latency", "daemon"] as const;

/** How a machine and this hub stand with each other, a line each, as the aside's Hub link says. */
export interface HubLinkLine {
  readonly key: (typeof HUB_LINES)[number];
  readonly text: string;
  /** Whether the line says something is not so, drawn muted. */
  readonly off: boolean;
}

const trustLine = ({ devbox, spoke }: Machine) => {
  if (spoke === null) {
    return [];
  }

  const subject = devbox === null ? "devbox" : `devbox ${devbox.version}`;

  return [
    spoke === "trusted"
      ? { key: "trust", off: false, text: `${subject} trusts this hub` }
      : { key: "trust", off: true, text: `${subject} does not trust this hub` },
  ] satisfies HubLinkLine[];
};

const onLinux = ({ kind, tailscale }: Machine) =>
  kind === "wsl" || tailscale?.os.toLowerCase() === "linux";

/**
 * Whether a machine's devbox trusts this hub, whether T3 Code is linked for agents, its latency to
 * the hub, the p50 over the last day once the hub has `p50`, and that a Linux machine runs no
 * devboxd when it sends none, since devboxd is released for Linux alone. A line the machine gave
 * the hub nothing for is left out, but an offline machine still says whether it is linked, as an
 * online one would.
 */
export const hubLinkLines = (
  machine: Machine,
  now: number,
  p50: number | null
) => {
  const latency = hubLatency(machine, p50);
  const link = machine.t3?.link ?? null;

  return [
    ...trustLine(machine),
    ...(machine.t3 === null && machine.state !== "offline"
      ? []
      : [
          {
            key: "agents",
            off: link === null,
            text: linkSentence(link, now).replace(/\.$/u, ""),
          } satisfies HubLinkLine,
        ]),
    ...(latency === null
      ? []
      : [
          {
            key: "latency",
            off: false,
            text: `${latency.ms} ms to the hub, ${latency.which}`,
          } satisfies HubLinkLine,
        ]),
    ...(machine.host === undefined && onLinux(machine)
      ? [
          {
            key: "daemon",
            off: true,
            text: "Runs no devboxd",
          } satisfies HubLinkLine,
        ]
      : []),
  ] satisfies HubLinkLine[];
};

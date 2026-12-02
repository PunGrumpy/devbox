import { z } from "zod";

import { bucketRanges } from "@/lib/buckets";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { needsUpdate } from "@/lib/version";

const tailnetSchema = z.object({
  dns: z.string(),
  ip: z.string(),
  lastSeen: z.string().nullable(),
  online: z.boolean(),
  os: z.string(),
});

const linkSchema = z.object({
  access: z.string(),
  expiresAt: z.string(),
  status: z.string(),
  urls: z.array(z.string()),
});

const t3Schema = z.object({
  environmentId: z.string(),
  label: z.string(),
  latencyMs: z.number().nullable(),
  link: linkSchema.nullable(),
  url: z.string().nullable(),
  version: z.string().nullable(),
});

const usageSchema = z.object({
  total: z.number(),
  used: z.number(),
});

const vitalsSchema = z.object({
  disk: usageSchema,
  load: z.number(),
  memory: usageSchema,
});

const tunnelSchema = z.object({
  url: z.string(),
});

const cloudflareSchema = z.object({
  kind: z.enum(["token", "oauth"]),
  zone: z.string(),
});

const PROGRAM_STATES = [
  "working",
  "blocked",
  "done",
  "failed",
  "idle",
] as const;

const programSchema = z.object({
  app: z.string().nullable().catch(null),
  block: z.string().optional().catch(undefined),
  name: z.string(),
  status: z.enum(PROGRAM_STATES).nullable().catch(null),
});

const rexSchema = z.object({
  address: z.string().nullable().catch(null),
  dnsName: z.string().nullable().catch(null),
  sessions: z
    .array(
      z.object({
        id: z.string(),
        label: z.string().nullable().catch(null),
        programs: z.array(programSchema).catch([]),
      })
    )
    .catch([]),
  startedAt: z.string(),
  version: z.string(),
});

const appSchema = z.object({
  id: z.string(),
  judged: z.boolean().optional().catch(undefined),
  running: z.boolean(),
  version: z.string().nullable().catch(null),
});

const idsOf = <Id extends string>(items: readonly { id: Id }[]) => {
  const known = new Map<string, Id>(items.map(({ id }) => [id, id]));

  return z
    .array(z.string().nullable().catch(null))
    .catch([])
    .transform((ids) =>
      ids.flatMap((id) => {
        const found = id === null ? undefined : known.get(id);

        return found === undefined ? [] : [found];
      })
    );
};

const chosenSchema = z.object({
  agents: idsOf(AGENTS),
  apps: idsOf(APPS),
  tools: idsOf(TOOLS),
});

const installedSchema = z.object({
  agents: idsOf(AGENTS),
  tools: idsOf(TOOLS).nullable(),
});

const runSchema = z.object({
  endedAt: z.string().nullable().catch(null),
  id: z.string(),
  startedAt: z.string(),
  status: z.string(),
  tail: z.array(z.string()).catch([]),
  what: z.string(),
});

export type Run = z.infer<typeof runSchema>;

const machineSchema = z.object({
  apps: z
    .array(appSchema.nullable().catch(null))
    .catch([])
    .transform((apps) => apps.filter((app) => app !== null)),
  chosen: chosenSchema.nullable().catch(null),
  here: z.boolean(),
  installed: installedSchema.nullable().catch(null),
  kind: z
    .enum(["mac", "windows", "wsl", "vm", "computer", "remote"])
    .catch("computer"),
  name: z.string(),
  rex: rexSchema.nullable().catch(null),
  runs: z
    .array(runSchema.nullable().catch(null))
    .nullable()
    .catch(null)
    .transform((runs) => runs?.filter((run) => run !== null) ?? null),
  settingUp: z.boolean().optional().catch(undefined),
  spoke: z.enum(["trusted", "untrusted"]).nullable().default(null),
  state: z.enum(["t3", "online", "offline"]),
  t3: t3Schema.nullable(),
  tailscale: tailnetSchema.nullable(),
  tunnel: tunnelSchema.nullable().default(null),
  vitals: vitalsSchema.nullable().default(null),
});

export const snapshotSchema = z.object({
  cloudflare: cloudflareSchema.nullable().default(null),
  enroll: z.boolean().default(false),
  generatedAt: z.string(),
  history: z.object({
    latency: z.record(z.string(), z.array(z.number().nullable())).default({}),
    sampleSeconds: z.number().positive(),
    startedAt: z.string(),
    states: z.record(z.string(), z.string()),
  }),
  key: z.string().nullable().default(null),
  latest: z.object({ t3: z.string().nullable() }).catch({ t3: null }),
  machines: z.array(machineSchema),
  tailscale: z.boolean(),
});

export type Cloudflare = z.infer<typeof cloudflareSchema>;

export type Tunnel = z.infer<typeof tunnelSchema>;

export type Vitals = z.infer<typeof vitalsSchema>;

export type Machine = z.infer<typeof machineSchema>;

export type Rex = z.infer<typeof rexSchema>;

export type App = z.infer<typeof appSchema>;

export type MachineState = Machine["state"];

export type MachineKind = Machine["kind"];

export type Link = z.infer<typeof linkSchema>;

export type Snapshot = z.infer<typeof snapshotSchema>;

export type BarState = MachineState | "unknown";

const SECOND = 1000;
const MINUTE = 60;
const HOUR = 60;
const TWO_DAYS_IN_HOURS = 48;
const DAY = 24;

export const span = (milliseconds: number) => {
  const seconds = Math.max(0, Math.round(milliseconds / SECOND));

  if (seconds < MINUTE) {
    return `${seconds}s`;
  }

  const minutes = Math.round(seconds / MINUTE);

  if (minutes < HOUR) {
    return `${minutes}m`;
  }

  const hours = Math.round(minutes / HOUR);

  if (hours < TWO_DAYS_IN_HOURS) {
    return `${hours}h`;
  }

  return `${Math.round(hours / DAY)}d`;
};

export const ago = (iso: string, now: number) =>
  `${span(now - Date.parse(iso))} ago`;

export const BAR_COUNT = 48;

/** The character that stands for each state in a machine's line of samples. */
export const SAMPLE = {
  offline: "0",
  online: "1",
  t3: "2",
  unknown: " ",
} satisfies Record<BarState, string>;

const worstState = (samples: string) => {
  if (samples.includes(SAMPLE.offline)) {
    return "offline";
  }

  if (samples.includes(SAMPLE.online)) {
    return "online";
  }

  return samples.includes(SAMPLE.t3) ? "t3" : "unknown";
};

export const bars = (
  states: string,
  sampleSeconds: number,
  count: number = BAR_COUNT
) =>
  bucketRanges(states.length, sampleSeconds, count).map(
    ([start, end]) => worstState(states.slice(start, end)) satisfies BarState
  );

export const STATES = [
  "t3",
  "online",
  "offline",
] as const satisfies readonly MachineState[];

export const countStates = (machines: readonly Machine[]) => {
  const counts = { offline: 0, online: 0, t3: 0 } satisfies Record<
    MachineState,
    number
  >;

  for (const { state } of machines) {
    counts[state] += 1;
  }

  return counts;
};

export const STATE_LABEL = {
  offline: "Offline",
  online: "Online",
  t3: "T3 Code ready",
} satisfies Record<MachineState, string>;

export const t3Sentence = (machine: Machine, now: number) => {
  const { state, t3, tailscale } = machine;

  if (state === "t3" && t3 !== null && t3.latencyMs !== null) {
    const version = t3.version === null ? "" : ` ${t3.version}`;

    return `T3 Code${version} answered in ${Math.round(t3.latencyMs)} ms`;
  }

  if (state === "t3") {
    return "T3 Code answers through its link";
  }

  if (state === "online") {
    return "On the tailnet, with no T3 Code found";
  }

  const lastSeen = tailscale?.lastSeen ?? null;

  return lastSeen === null
    ? "Not answering"
    : `Last seen ${ago(lastSeen, now)}`;
};

/** How long ago an offline machine was last seen on the tailnet, such as `10h ago`, or null. */
export const lastSeen = ({ state, tailscale }: Machine, now: number) => {
  const seen = tailscale?.lastSeen ?? null;

  return state === "offline" && seen !== null ? ago(seen, now) : null;
};

export const linkSentence = (link: Link | null, now: number) => {
  if (link === null) {
    return "Not linked for agents.";
  }

  const left = `${span(Date.parse(link.expiresAt) - now)} left`;

  return link.status === "reachable"
    ? `Linked for agents with ${link.access}, ${left}.`
    : `Linked for agents but ${link.status}, ${left}.`;
};

export const waiting = (failing: boolean) =>
  failing ? "The hub is not answering." : "Asking the hub for its machines.";

const OS_LABELS = new Map([
  ["freebsd", "FreeBSD"],
  ["linux", "Linux"],
  ["macos", "macOS"],
  ["windows", "Windows"],
]);

const OS_ORDER = ["macos", "windows", "linux", "freebsd"];
const ELSEWHERE = "elsewhere";

const rank = (key: string) => {
  if (key === ELSEWHERE) {
    return OS_ORDER.length + 1;
  }

  const index = OS_ORDER.indexOf(key);

  return index === -1 ? OS_ORDER.length : index;
};

const osKey = (machine: Machine) =>
  machine.tailscale?.os.toLowerCase() ?? ELSEWHERE;

const labelOf = (key: string) =>
  key === ELSEWHERE ? "Elsewhere" : (OS_LABELS.get(key) ?? key);

export const osLabel = (machine: Machine) => labelOf(osKey(machine));

export const groupByOs = (machines: readonly Machine[]) => {
  const groups = new Map<string, Machine[]>();

  for (const machine of machines) {
    const key = osKey(machine);
    groups.set(key, [...(groups.get(key) ?? []), machine]);
  }

  return [...groups.entries()]
    .toSorted(([a], [b]) => rank(a) - rank(b) || a.localeCompare(b))
    .map(([key, members]) => ({
      key,
      label: labelOf(key),
      machines: members,
    }));
};

const UPTIME_MIN_SAMPLES = 30;
const PERCENT = 100;

const TENTH = 10;

const upShare = (states: string, scale: number) => {
  const known = states.replaceAll(SAMPLE.unknown, "");

  if (known.length < UPTIME_MIN_SAMPLES) {
    return null;
  }

  const up = known.replaceAll(SAMPLE.offline, "").length;

  return Math.round((up / known.length) * PERCENT * scale) / scale;
};

export const uptime = (states: string) => upShare(states, 1);

type Fleet = Pick<Snapshot, "history" | "machines">;

const statesOf = ({ history, machines }: Fleet) =>
  machines.map(({ name }) => history.states[name] ?? "");

export const fleetUptime = (fleet: Fleet) =>
  upShare(statesOf(fleet).join(""), TENTH);

/**
 * For each half hour of the last day, how many of the fleet's machines the hub has a sample of,
 * and how many of those never went offline in it.
 */
export const fleetBuckets = (fleet: Fleet) => {
  const strips = statesOf(fleet).map((line) =>
    bars(line, fleet.history.sampleSeconds)
  );

  return Array.from({ length: BAR_COUNT }, (_, bar) => {
    let known = 0;
    let up = 0;

    for (const strip of strips) {
      const state = strip[bar] ?? "unknown";

      if (state !== "unknown") {
        known += 1;
        up += state === "offline" ? 0 : 1;
      }
    }

    return { known, up };
  });
};

export const fleetOnline = (fleet: Fleet) =>
  fleetBuckets(fleet).map(({ known, up }) => (known === 0 ? null : up));

export const daySentences = (
  machine: Machine,
  states: string,
  latest: string | null
) => {
  const share = uptime(states);

  return [
    share === null ? null : `Online ${share}% of the last 24 hours.`,
    needsUpdate(machine, latest) ? `T3 Code ${latest} is out.` : null,
  ]
    .filter((sentence) => sentence !== null)
    .join(" ");
};

const GIBIBYTE = 1024 ** 3;
const TENTHS = 10;
const WHOLE_GB = 10;

const formatGb = (bytes: number) => {
  const gb = Math.max(0, bytes) / GIBIBYTE;
  const rounded = Math.round(gb * TENTHS) / TENTHS;

  return rounded < WHOLE_GB ? rounded.toFixed(1) : String(Math.round(gb));
};

const WARN_PERCENT = 80;
const HIGH_PERCENT = 95;

export type VitalKey = keyof Vitals;

/** How worrying a reading is, beside the plain `ok`. */
export type Level = "ok" | "warning" | "high";

/**
 * The page's one rule for a reading, by the percent it shows: 80% and above warns, and 95% and
 * above is high. Load is the one-minute load average for each core, so 100% is all the machine's
 * cores and load is high only past that.
 */
export const levelOf = (key: VitalKey, percent: number) => {
  let level: Level = "ok";

  if (percent >= WARN_PERCENT) {
    level = "warning";
  }

  if (key === "load" ? percent > PERCENT : percent >= HIGH_PERCENT) {
    level = "high";
  }

  return level;
};

/** The rule `levelOf` keeps for a reading, in words. */
export const levelRule = (key: VitalKey) =>
  key === "load"
    ? `Warning from ${WARN_PERCENT}%, high past ${PERCENT}%`
    : `Warning from ${WARN_PERCENT}%, high from ${HIGH_PERCENT}%`;

/** The word that says a level without colour, or null for `ok`. */
export const LEVEL_WORD = {
  high: "high",
  ok: null,
  warning: "warning",
} satisfies Record<Level, string | null>;

type Usage = Vitals["disk"];

const LABELS = {
  disk: "Disk",
  load: "Load",
  memory: "Memory",
} satisfies Record<VitalKey, string>;

const meter = (key: VitalKey, share: number, size?: string) => {
  const percent = Math.max(0, Math.round(share * PERCENT));

  return {
    key,
    fill: Math.min(PERCENT, percent),
    label: LABELS[key],
    level: levelOf(key, percent),
    percent: `${percent}%`,
    value: size ?? `${percent}%`,
  };
};

const shareOf = ({ total, used }: Usage) => (total > 0 ? used / total : 0);

const sizeOf = ({ total, used }: Usage) =>
  `${formatGb(used)} of ${formatGb(total)} GB`;

const tenthGb = (bytes: number) =>
  String(Math.round((Math.max(0, bytes) / GIBIBYTE) * TENTHS) / TENTHS);

/** Used and total to a tenth of a gigabyte at every size, such as `26.4 of 32 GB`. */
export const exactSize = ({ total, used }: Usage) =>
  `${tenthGb(used)} of ${tenthGb(total)} GB`;

export const vitalsMeters = (vitals: Vitals) =>
  [
    meter("load", vitals.load),
    meter("memory", shareOf(vitals.memory), sizeOf(vitals.memory)),
    meter("disk", shareOf(vitals.disk), sizeOf(vitals.disk)),
  ] as const;

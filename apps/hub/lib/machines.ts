import { z } from "zod";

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

const machineSchema = z.object({
  here: z.boolean(),
  kind: z
    .enum(["mac", "windows", "wsl", "vm", "computer", "remote"])
    .catch("computer"),
  name: z.string(),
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
const BAR_SECONDS = 1800;

const SAMPLE = {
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

export const bars = (states: string, sampleSeconds: number) => {
  const perBar = Math.max(1, Math.round(BAR_SECONDS / sampleSeconds));

  return Array.from({ length: BAR_COUNT }, (_, bar) => {
    const end = states.length - (BAR_COUNT - 1 - bar) * perBar;

    return worstState(
      states.slice(Math.max(0, end - perBar), Math.max(0, end))
    ) satisfies BarState;
  });
};

export const FILTERS = [
  { key: "all", label: "All", test: () => true },
  { key: "t3", label: "T3 Code", test: (m: Machine) => m.state === "t3" },
  {
    key: "online",
    label: "Online",
    test: (m: Machine) => m.state !== "offline",
  },
  {
    key: "offline",
    label: "Offline",
    test: (m: Machine) => m.state === "offline",
  },
] as const;

export type FilterKey = (typeof FILTERS)[number]["key"];

export const summarize = (machines: readonly Machine[]) => ({
  linked: machines.filter((m) => m.t3?.link).length,
  ready: machines.filter((m) => m.state === "t3").length,
});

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

export const linkSentence = (link: Link | null, now: number) => {
  if (link === null) {
    return "Not linked for agents.";
  }

  const left = `${span(Date.parse(link.expiresAt) - now)} left`;

  return link.status === "reachable"
    ? `Linked for agents with ${link.access}, ${left}.`
    : `Linked for agents but ${link.status}, ${left}.`;
};

export const lead = (machines: readonly Machine[] | null, failing: boolean) => {
  if (machines === null) {
    return failing
      ? "The hub is not answering."
      : "Asking the hub for its machines.";
  }

  if (machines.length === 0) {
    return "The hub knows no machines.";
  }

  const online = machines.filter((m) => m.state !== "offline").length;
  const noun = machines.length === 1 ? "machine is" : "machines are";

  return online === machines.length
    ? `All ${machines.length} ${noun} online.`
    : `${online} of ${machines.length} ${noun} online.`;
};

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

export const uptime = (states: string) => {
  const known = states.replaceAll(SAMPLE.unknown, "");

  if (known.length < UPTIME_MIN_SAMPLES) {
    return null;
  }

  const up = known.replaceAll(SAMPLE.offline, "").length;

  return Math.round((up / known.length) * PERCENT);
};

export const daySentences = (
  machine: Machine,
  states: string,
  latest: string | null
) => {
  const share = uptime(states);
  const version = machine.t3?.version ?? null;
  const behind = latest !== null && version !== null && version !== latest;

  return [
    share === null ? null : `Online ${share}% of the last 24 hours.`,
    behind ? `T3 Code ${latest} is out.` : null,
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

const HIGH_PERCENT = 90;

type Usage = Vitals["disk"];

const meter = (label: string, share: number, size?: string) => {
  const percent = Math.max(0, Math.round(share * PERCENT));

  return {
    label,
    fill: Math.min(PERCENT, percent),
    high: percent >= HIGH_PERCENT,
    percent: `${percent}%`,
    value: size ?? `${percent}%`,
  };
};

const shareOf = ({ total, used }: Usage) => (total > 0 ? used / total : 0);

const sizeOf = ({ total, used }: Usage) =>
  `${formatGb(used)} of ${formatGb(total)} GB`;

export const vitalsMeters = (vitals: Vitals) =>
  [
    meter("Load", vitals.load),
    meter("Memory", shareOf(vitals.memory), sizeOf(vitals.memory)),
    meter("Disk", shareOf(vitals.disk), sizeOf(vitals.disk)),
  ] as const;

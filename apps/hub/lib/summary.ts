import { systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import {
  formatGb,
  formatRate,
  hubLatency,
  osLabel,
  t3Status,
  upSpan,
  vitalsMeters,
} from "@/lib/machines";
import type {
  Cloudflare,
  Level,
  Machine,
  MachineKind,
  T3Status,
  Vitals,
} from "@/lib/machines";

/** What the page writes for anything it does not know. */
export const UNKNOWN = "–";

/** One fact in a machine's Summary. */
export interface SummaryRow {
  /** The mark drawn before the value, such as the system's logo, or null. */
  brand: Brand | null;
  /** Said after the value in the mono font, such as a commit. */
  code: string | null;
  /** Whether the value is an address, set in mono and offered to copy. */
  copy: boolean;
  label: string;
  /** Said after the value in soft text. */
  note: string | null;
  value: string;
}

const KIND_LABEL = {
  computer: "Computer",
  mac: "Mac",
  remote: "Remote",
  vm: "VM",
  windows: "Windows",
  wsl: "WSL",
} satisfies Record<MachineKind, string>;

const COMMIT_LENGTH = 7;

const row = (
  label: string,
  value: string | null,
  extra: Partial<Pick<SummaryRow, "brand" | "code" | "copy" | "note">> = {}
) =>
  value === null
    ? []
    : [
        {
          brand: null,
          code: null,
          copy: false,
          label,
          note: null,
          value,
          ...extra,
        } satisfies SummaryRow,
      ];

const plural = (count: number, one: string) =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

const sizeOf = (vitals: Vitals | null) => {
  if (vitals === null) {
    return null;
  }

  const memory = `${formatGb(vitals.memory.total)} GiB`;

  return vitals.cores === undefined
    ? memory
    : `${plural(vitals.cores, "core")} · ${memory}`;
};

const T3_SHORT = {
  link: "Answers through its link",
  missing: "None found",
  offline: null,
  silent: "Not answering",
  without: "Set up without it",
} satisfies Record<Exclude<T3Status["kind"], "answered">, string | null>;

const t3Short = (status: T3Status) => {
  if (status.kind !== "answered") {
    return T3_SHORT[status.kind];
  }

  const ms = `${status.ms} ms`;

  return status.version === null ? ms : `${status.version} · ${ms}`;
};

const systemRow = (machine: Machine) => {
  const brand = systemBrand(machine);
  const kind = KIND_LABEL[machine.kind];

  const named =
    brand?.name ?? (machine.tailscale === null ? null : osLabel(machine));

  return row(
    "System",
    [...new Set(named === null ? [kind] : [named, kind])].join(" · "),
    { brand }
  );
};

const UNTRUSTED = "does not trust this hub";

const devboxRow = ({ devbox, spoke }: Machine) => {
  const untrusted = spoke === "untrusted";

  if (devbox === null) {
    return row("devbox", untrusted ? `Runs, and ${UNTRUSTED}` : null);
  }

  return row("devbox", devbox.version, {
    code: devbox.commit?.slice(0, COMMIT_LENGTH) ?? null,
    note: untrusted ? UNTRUSTED : null,
  });
};

const addressRow = ({ t3, tailscale }: Machine) => {
  const [url = null] = t3?.link?.urls ?? [];

  return row("Address", tailscale?.ip ?? url, { copy: true });
};

/**
 * The facts at the top of a machine's Overview, in the order the page shows them: what it is, how
 * big, where it answers, what devbox and devboxd it runs, how long it has been up, and how T3 Code
 * answers. A fact the machine did not send is left out, never written as a dash. `cloudflare`
 * says whether this hub publishes machines, so a machine's public address is one it still serves.
 */
export const summaryOf = (
  machine: Machine,
  now: number,
  cloudflare: Cloudflare | null,
  p50: number | null
) => {
  const { daemon, tailscale, tunnel, vitals } = machine;
  const latency = hubLatency(machine, p50);

  return [
    ...systemRow(machine),
    ...row("Size", sizeOf(vitals)),
    ...addressRow(machine),
    ...row("Tailnet name", tailscale?.dns ?? null, { copy: true }),
    ...row("Public at", cloudflare === null ? null : (tunnel?.url ?? null), {
      copy: true,
    }),
    ...devboxRow(machine),
    ...row("devboxd", daemon?.version ?? null),
    ...row("Up for", upSpan(machine, now)),
    ...row("T3 Code", t3Short(t3Status(machine))),
    ...row("Hub latency", latency === null ? null : `${latency.ms} ms`, {
      note: latency?.which ?? null,
    }),
  ] satisfies SummaryRow[];
};

/** How a unit stands: running, failed, or anything else systemd says, such as activating. */
export type UnitLevel = "active" | "failed" | "other";

export interface ServiceRow {
  level: UnitLevel;
  /** How many times systemd restarted it, in words, or null when it has not. */
  restarts: string | null;
  state: string;
  unit: string;
}

const levelOfUnit = (active: string) => {
  if (active === "active") {
    return "active" satisfies UnitLevel;
  }

  return (active === "failed" ? "failed" : "other") satisfies UnitLevel;
};

/**
 * The systemd units devbox keeps running on a machine, one row each in the order its daemon sent
 * them, or the one sentence the Services panel says instead: that the machine is offline, that its
 * daemon does not say, or that the machine has no units.
 */
export const servicesOf = ({
  state,
  units,
}: Pick<Machine, "state" | "units">) => {
  if (units === null) {
    return {
      kind: "note",
      note:
        state === "offline"
          ? "Offline, so its daemon does not say which units it runs."
          : "This machine's daemon does not say which units it runs.",
    } as const;
  }

  if (units.length === 0) {
    return {
      kind: "note",
      note: "This machine has no systemd units.",
    } as const;
  }

  return {
    kind: "rows",
    rows: units.map(
      ({ active, restarts, unit }) =>
        ({
          level: levelOfUnit(active),
          restarts: restarts > 0 ? plural(restarts, "restart") : null,
          state: active,
          unit,
        }) satisfies ServiceRow
    ),
  } as const;
};

/**
 * A reading the Live panel draws as a ring, filled to `percent`, or a bare ring when unknown.
 * `text` is what the ring shows and `said` what a screen reader hears, which for memory adds the
 * total and the share that the arc draws.
 */
export interface Gauge {
  label: string;
  level: Level;
  percent: number | null;
  said: string;
  text: string;
}

/** A reading the Live panel writes as a number, with its unit apart so it can be set smaller. */
export interface Reading {
  label: string;
  level: Level;
  unit: string | null;
  value: string;
}

const rateOf = (label: string, bytesPerSecond: number | undefined) => {
  if (bytesPerSecond === undefined) {
    return { label, level: "ok", unit: null, value: UNKNOWN } satisfies Reading;
  }

  const [value = UNKNOWN, unit = null] = formatRate(bytesPerSecond).split(" ");

  return { level: "ok", label, unit, value } satisfies Reading;
};

/**
 * What a machine's daemon said in its last report, as the Live panel shows it: CPU and memory as
 * rings, then network each way, load and disk. A machine with no report has one sentence instead,
 * which says why.
 */
export const liveOf = ({ state, vitals }: Machine) => {
  if (vitals === null) {
    return {
      kind: "note",
      note:
        state === "offline"
          ? "Offline, so its daemon sends no readings."
          : "This machine's daemon sends no readings.",
    } as const;
  }

  const meters = new Map(vitalsMeters(vitals).map((each) => [each.key, each]));
  const cpu = meters.get("cpu");
  const memory = meters.get("memory");

  const used = `${formatGb(vitals.memory.used)} GiB`;

  const gauges = [
    cpu === undefined
      ? {
          label: "CPU",
          level: "ok",
          percent: null,
          said: UNKNOWN,
          text: UNKNOWN,
        }
      : {
          label: cpu.label,
          level: cpu.level,
          percent: cpu.fill,
          said: cpu.percent,
          text: cpu.percent,
        },
    {
      label: "Memory",
      level: memory?.level ?? "ok",
      percent: memory?.fill ?? null,
      said: memory === undefined ? used : `${memory.value}, ${memory.percent}`,
      text: used,
    },
  ] satisfies Gauge[];

  const percentOf = (key: "disk" | "load", label: string) => {
    const meter = meters.get(key);

    return {
      label,
      level: meter?.level ?? "ok",
      unit: null,
      value: meter?.percent ?? UNKNOWN,
    } satisfies Reading;
  };

  const readings = [
    rateOf("Network in", vitals.network?.received),
    rateOf("Network out", vitals.network?.sent),
    percentOf("load", "Load"),
    percentOf("disk", "Disk"),
  ] satisfies Reading[];

  return { kind: "readings", gauges, readings } as const;
};

/** The disk that holds the home directory, as the Storage panel shows it, or null with no report. */
export const storageOf = (vitals: Vitals | null) => {
  const disk =
    vitals === null
      ? undefined
      : vitalsMeters(vitals).find(({ key }) => key === "disk");

  return disk === undefined
    ? null
    : {
        fill: disk.fill,
        level: disk.level,
        percent: disk.percent,
        size: disk.value,
      };
};

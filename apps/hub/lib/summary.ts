import { systemBrand } from "@/lib/brands";
import type { Brand } from "@/lib/brands";
import { countText } from "@/lib/count";
import { cpuText } from "@/lib/gauge";
import { disksOf, swapOf } from "@/lib/host";
import {
  ago,
  formatGb,
  formatRate,
  meter,
  osLabel,
  shareOf,
  sizeOf,
  t3Status,
  upSpan,
  vitalsMeters,
  workedAt,
} from "@/lib/machines";
import type {
  Cloudflare,
  Level,
  Machine,
  MachineKind,
  T3Status,
  Vitals,
} from "@/lib/machines";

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
  `${countText(count)} ${one}${count === 1 ? "" : "s"}`;

const machineSize = (vitals: Vitals | null) => {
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

const devboxRow = ({ devbox }: Machine) =>
  row("devbox", devbox?.version ?? null, {
    code: devbox?.commit?.slice(0, COMMIT_LENGTH) ?? null,
  });

const addressRow = ({ t3, tailscale }: Machine) => {
  const [url = null] = t3?.link?.urls ?? [];
  const address = tailscale?.ip ?? url;

  return address === null && tailscale === null
    ? row("Address", "Not on the tailnet.")
    : row("Address", address, { copy: true });
};

const backupRow = ({ backup }: Machine, now: number) => {
  if (backup === null || backup === undefined) {
    return [];
  }

  const worked = workedAt(backup);

  return row("Backed up", worked === null ? "Not yet" : ago(worked, now), {
    note: backup.last === "failed" ? "(last run failed)" : null,
  });
};

/**
 * The facts at the top of a machine's Overview, in the order the page shows them: what it is, how
 * big, where it answers, what devbox and devboxd it runs, how long it has been up, when its last
 * backup that worked ended, and how T3 Code answers. A fact the machine did not send is left out, never written as a dash, but a machine
 * the tailnet does not know says so where its address would be. `cloudflare`
 * says whether this hub publishes machines, so a machine's public address is one it still serves.
 */
export const summaryOf = (
  machine: Machine,
  now: number,
  cloudflare: Cloudflare | null
) => {
  const { daemon, tailscale, tunnel, vitals } = machine;

  return [
    ...systemRow(machine),
    ...row("Size", machineSize(vitals)),
    ...addressRow(machine),
    ...row("Tailnet name", tailscale?.dns ?? null, { copy: true }),
    ...row("Public at", cloudflare === null ? null : (tunnel?.url ?? null), {
      copy: true,
    }),
    ...devboxRow(machine),
    ...row("devboxd", daemon?.version ?? null),
    ...row("Up for", upSpan(machine, now)),
    ...backupRow(machine, now),
    ...row("T3 Code", t3Short(t3Status(machine))),
  ] satisfies SummaryRow[];
};

/** How a unit stands: running, failed, or anything else systemd says, such as activating. */
export type UnitLevel = "active" | "failed" | "other";

interface ServiceRow {
  level: UnitLevel;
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

interface Gauge {
  label: string;
  level: Level;
  percent: number;
  said: string;
  text: string;
}

/** A reading the Live panel writes as a number, with its unit or its subject apart, set smaller. */
export interface Reading {
  label: string;
  level: Level;
  unit: string | null;
  value: string;
}

const gaugesOf = (vitals: Vitals) => {
  const meters = new Map(vitalsMeters(vitals).map((each) => [each.key, each]));
  const cpu = meters.get("cpu");
  const memory = meters.get("memory");
  const gauges: Gauge[] = [];

  if (cpu !== undefined) {
    gauges.push({
      label: cpu.label,
      level: cpu.level,
      percent: cpu.fill,
      said: cpu.percent,
      text: cpu.percent,
    });
  }

  if (memory !== undefined) {
    gauges.push({
      label: "Memory",
      level: memory.level,
      percent: memory.fill,
      said: `${memory.value}, ${memory.percent}`,
      text: `${formatGb(vitals.memory.used)} GiB`,
    });
  }

  return { gauges, load: meters.get("load") ?? null };
};

const rateOf = (label: string, bytesPerSecond: number) => {
  const [value = "", unit = null] = formatRate(bytesPerSecond).split(" ");

  return { level: "ok", label, unit, value } satisfies Reading;
};

const busiestOf = (host: Machine["host"]) => {
  const [busiest] =
    host?.processes.toSorted((left, right) => right.cpu - left.cpu) ?? [];

  return busiest === undefined
    ? []
    : [
        {
          label: "Busiest",
          level: "ok",
          unit: busiest.name,
          value: cpuText(busiest.cpu),
        } satisfies Reading,
      ];
};

/**
 * What a machine said in its last reports, as the Live panel shows it: CPU and memory as rings,
 * then its load, its network each way and its busiest process as numbers. A reading it did not
 * send is left out. A machine that sent none has one sentence instead, which says why.
 */
export const liveOf = ({ host, state, vitals }: Machine) => {
  const { gauges, load } =
    vitals === null ? { gauges: [], load: null } : gaugesOf(vitals);

  const readings = [
    ...(load === null
      ? []
      : [
          {
            label: "Load",
            level: load.level,
            unit: null,
            value: load.percent,
          } satisfies Reading,
        ]),
    ...(vitals?.network === null || vitals?.network === undefined
      ? []
      : [
          rateOf("Network in", vitals.network.received),
          rateOf("Network out", vitals.network.sent),
        ]),
    ...busiestOf(host),
  ] satisfies Reading[];

  if (gauges.length === 0 && readings.length === 0) {
    return {
      kind: "note",
      note:
        state === "offline"
          ? "Offline, so its daemon sends no readings."
          : "This machine's daemon sends no readings.",
    } as const;
  }

  return { kind: "readings", gauges, readings } as const;
};

/** One disk as the Storage panel draws it, filled to how much of it is used. */
export interface StorageDisk {
  /** What the disk is, such as `/dev/vda1 · ext4`, or null where only its use is known. */
  readonly detail: string | null;
  readonly meter: ReturnType<typeof meter>;
  /** Where it is mounted, or what it holds where devboxd did not say. */
  readonly mount: string;
  /** Whether `mount` is a path, set in the mono font. */
  readonly path: boolean;
}

const sumOf = (disks: readonly { total: number; used: number }[]) => ({
  total: disks.reduce((sum, { total }) => sum + total, 0),
  used: disks.reduce((sum, { used }) => sum + used, 0),
});

/**
 * Every disk a machine has, as the Storage panel shows them: what devboxd read, the root first,
 * or else the disk that holds the home directory from the spoke's report. With them, how much is
 * used of all of them together, and the swap devboxd read. Null for a machine that sent neither.
 */
export const storageOf = ({ host, vitals }: Machine) => {
  let disks: StorageDisk[] = [];
  let sizes: { total: number; used: number }[] = [];

  if (host !== undefined && host.disks.length > 0) {
    disks = disksOf(host).map((disk) => ({ ...disk, path: true }));
    sizes = host.disks;
  } else if (vitals !== null) {
    disks = [
      {
        detail: null,
        meter: meter("disk", shareOf(vitals.disk), sizeOf(vitals.disk)),
        mount: "Home directory",
        path: false,
      },
    ];
    sizes = [vitals.disk];
  }

  if (disks.length === 0) {
    return null;
  }

  const all = sumOf(sizes);

  return {
    disks,
    swap: host === undefined ? undefined : swapOf(host),
    total: meter("disk", shareOf(all)),
    used: `${formatGb(all.used)} / ${formatGb(all.total)} GiB`,
  };
};

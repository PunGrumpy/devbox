import type { Item } from "@/lib/attention";
import { providerBrand, systemBrand } from "@/lib/brands";
import { countText } from "@/lib/count";
import { disksOf, swapOf } from "@/lib/host";
import {
  ago,
  formatGb,
  meter,
  osLabel,
  shareOf,
  sizeOf,
  span,
  t3Status,
  workedAt,
} from "@/lib/machines";
import type {
  Cloudflare,
  Machine,
  MachineKind,
  T3Status,
  Vitals,
} from "@/lib/machines";

/** One fact about a machine, under Machine on its Overview. */
export interface SummaryRow {
  /** Said after the value in soft text, such as a commit. */
  code: string | null;
  /** Whether the value is an address, offered to copy. */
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
  extra: Partial<Pick<SummaryRow, "code" | "copy" | "note">> = {}
) =>
  value === null
    ? []
    : [
        {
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

const systemOf = (machine: Machine) => {
  const brand = systemBrand(machine);
  const kind = KIND_LABEL[machine.kind];

  const named =
    brand?.name ?? (machine.tailscale === null ? null : osLabel(machine));

  return [...new Set(named === null ? [kind] : [named, kind])].join(" · ");
};

/**
 * What a machine is, in one line: its system, where it runs and how big it is, such as
 * `Ubuntu 24.04 · VM · DigitalOcean · 8 cores · 30 GiB`. A machine's header says all three, and
 * Home's card leaves out the provider, which the header says, to keep to one line on a narrow card.
 * What the machine did not send is left out.
 */
export const whatItIs = (machine: Machine, { provider = true } = {}) =>
  [
    systemOf(machine),
    provider ? (providerBrand(machine.host?.hardware)?.name ?? null) : null,
    machineSize(machine.vitals),
  ]
    .filter((part) => part !== null)
    .join(" · ");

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

const daemonRow = ({ daemon, host, kind, tailscale }: Machine) => {
  const linux = kind === "wsl" || tailscale?.os.toLowerCase() === "linux";
  const missing = host === undefined && linux ? "Not installed" : null;

  return row("devboxd", daemon?.version ?? missing);
};

const hubRow = ({ here, spoke }: Machine) => {
  if (spoke === null) {
    return row("This hub", here ? "Runs here" : null);
  }

  return row("This hub", spoke === "trusted" ? "Trusted" : "Not trusted", {
    note: here ? "(runs here)" : null,
  });
};

const linkRow = ({ state, t3 }: Machine, now: number) => {
  if (t3 === null) {
    return row("Agent link", state === "offline" ? "Not linked" : null);
  }

  const { link } = t3;

  if (link === null) {
    return row("Agent link", "Not linked");
  }

  return row(
    "Agent link",
    link.status === "reachable" ? "Linked" : `Linked but ${link.status}`,
    { note: `${link.access}, ${span(Date.parse(link.expiresAt) - now)} left` }
  );
};

const SAID_BY = new Map<string, Item["kind"]>([
  ["Backed up", "backup"],
  ["This hub", "untrusted"],
]);

/**
 * The facts about a machine at the foot of its Overview, in the order it shows them: where it
 * answers, what devbox and devboxd it runs, when its last backup that worked ended, how T3 Code
 * answers, and how it stands with this hub. What it is and how big are left to the header, which
 * says them with `whatItIs`. A fact the machine did not send is left out,
 * never written as a dash, but a machine the tailnet does not know says so where its address would
 * be, and a Linux machine without devboxd says that. A fact one of `items` already says is left to
 * it. `cloudflare` says whether this hub publishes machines, so a machine's public address is one
 * it still serves.
 */
export const summaryOf = (
  machine: Machine,
  now: number,
  cloudflare: Cloudflare | null,
  items: readonly Item[] = []
) => {
  const { tailscale, tunnel } = machine;
  const told = new Set(items.map(({ kind }) => kind));

  const rows = [
    ...addressRow(machine),
    ...row("Tailnet name", tailscale?.dns ?? null, { copy: true }),
    ...row("Public at", cloudflare === null ? null : (tunnel?.url ?? null), {
      copy: true,
    }),
    ...devboxRow(machine),
    ...daemonRow(machine),
    ...backupRow(machine, now),
    ...row("T3 Code", t3Short(t3Status(machine))),
    ...hubRow(machine),
    ...linkRow(machine, now),
  ] satisfies SummaryRow[];

  return rows.filter(({ label }) => {
    const kind = SAID_BY.get(label);

    return kind === undefined || !told.has(kind);
  });
};

/**
 * The systemd units devbox keeps on a machine that do not run, each with what systemd says of it
 * and its restarts. A unit that one of `items` already names is left to it.
 */
export const troubledUnits = (
  { units }: Pick<Machine, "units">,
  items: readonly Item[]
) => {
  const told = new Set(
    items.flatMap((item) => {
      if (item.kind === "unit") {
        return [item.unit];
      }

      return item.kind === "failed" ? item.units : [];
    })
  );

  return (units ?? []).flatMap(({ active, restarts, unit }) =>
    active === "active" || told.has(unit)
      ? []
      : [
          {
            state:
              restarts > 0
                ? `${active}, ${plural(restarts, "restart")}`
                : active,
            unit,
          },
        ]
  );
};

interface StorageDisk {
  readonly meter: ReturnType<typeof meter>;
  readonly mount: string;
}

/**
 * Every disk a machine has: what devboxd read, the root first, or else the disk that holds the home
 * directory from the spoke's report. With them the swap devboxd read, undefined without devboxd.
 * Null for a machine that sent neither.
 */
export const storageOf = ({
  host,
  vitals,
}: Pick<Machine, "host" | "vitals">) => {
  let disks: StorageDisk[] = [];

  if (host !== undefined && host.disks.length > 0) {
    disks = disksOf(host);
  } else if (vitals !== null) {
    disks = [
      {
        meter: meter("disk", shareOf(vitals.disk), sizeOf(vitals.disk)),
        mount: "Home directory",
      },
    ];
  }

  return disks.length === 0
    ? null
    : { disks, swap: host === undefined ? undefined : swapOf(host) };
};

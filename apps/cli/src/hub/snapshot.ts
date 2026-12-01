import { Schema } from "effect";

import type { AppStatus, Rex, SpokeAnswer, Vitals } from "../spoke/vitals.ts";

export type { AppStatus, Rex, Vitals } from "../spoke/vitals.ts";

export type MachineState = "t3" | "online" | "offline";

export const Tailnet = Schema.Struct({
  ip: Schema.String,
  dns: Schema.String,
  os: Schema.String,
  online: Schema.Boolean,
  lastSeen: Schema.NullOr(Schema.String),
});

export type Tailnet = typeof Tailnet.Type;

export interface LinkSummary {
  readonly status: string;
  readonly access: string;
  readonly expiresAt: string;
  readonly urls: readonly string[];
}

export interface T3 {
  readonly environmentId: string;
  readonly label: string;
  readonly version: string | null;
  readonly url: string | null;
  readonly latencyMs: number | null;
  readonly link: LinkSummary | null;
}

/**
 * What a machine is, as far as this computer can tell without asking it. Tailscale tells a peer
 * only a machine's name and system, so a virtual machine can be told apart only when it is this
 * one.
 */
export type MachineKind =
  | "mac"
  | "windows"
  | "wsl"
  | "vm"
  | "computer"
  | "remote";

export interface Machine {
  readonly name: string;
  readonly here: boolean;
  readonly kind: MachineKind;
  readonly state: MachineState;
  readonly tailscale: Tailnet | null;
  readonly t3: T3 | null;
  /** Null when no spoke answered. */
  readonly vitals: Vitals | null;
  /** Whether the machine's spoke takes signed requests from this hub, or null when no spoke answered. */
  readonly spoke: "trusted" | "untrusted" | null;
  readonly rex: Rex | null;
  /** The apps the machine's spoke reports installed, empty when no spoke answered. */
  readonly apps: readonly AppStatus[];
}

export interface Snapshot {
  readonly generatedAt: string;
  readonly tailscale: boolean;
  readonly machines: readonly Machine[];
}

export const T3Link = Schema.Struct({
  environmentId: Schema.String,
  label: Schema.String,
  urls: Schema.Array(Schema.String),
  access: Schema.String,
  expiresAt: Schema.String,
  status: Schema.String,
});

export type T3Link = typeof T3Link.Type;

/** A machine as Tailscale (or this host alone) sees it, with what its descriptor said. */
export interface Seen {
  readonly name: string;
  readonly here: boolean;
  readonly tailscale: Tailnet | null;
  readonly t3:
    | (Omit<T3, "link" | "latencyMs"> & { readonly latencyMs: number })
    | null;
  /** The system T3 Code says it runs on, which under WSL is not the one Tailscale reports. */
  readonly platform: string | null;
  /** What the machine's `devbox spoke` answered. */
  readonly spoke: SpokeAnswer | null;
  readonly rex: Rex | null;
}

/** `systemd-detect-virt` when this machine is not virtual, or has no such command. */
export const BARE_METAL = "none";

const kindOf = (
  machine: Pick<Machine, "here" | "tailscale">,
  platform: string | null,
  virt: string
) => {
  const os = machine.tailscale?.os.toLowerCase();

  if (machine.here && virt === "wsl") {
    return "wsl" satisfies MachineKind;
  }

  if (os === "windows") {
    return (platform === "linux" ? "wsl" : "windows") satisfies MachineKind;
  }

  if (os === "macos") {
    return "mac" satisfies MachineKind;
  }

  if (machine.here) {
    return (virt === BARE_METAL ? "computer" : "vm") satisfies MachineKind;
  }

  return (
    machine.tailscale === null ? "remote" : "computer"
  ) satisfies MachineKind;
};

const RANK: Record<MachineState, number> = { t3: 0, online: 1, offline: 2 };

const compareNames = (a: string, b: string) =>
  a.localeCompare(b, undefined, { sensitivity: "base" });

const REX_DEVICE = /-rex$/iu;

const summary = (link: T3Link) =>
  ({
    status: link.status,
    access: link.access,
    expiresAt: link.expiresAt,
    urls: link.urls,
  }) satisfies LinkSummary;

const stateOf = (
  machine: Pick<Machine, "here" | "tailscale" | "t3"> & {
    readonly spoke: SpokeAnswer | null;
  }
) => {
  if (
    machine.t3 !== null &&
    (machine.t3.latencyMs !== null || machine.t3.link?.status === "reachable")
  ) {
    return "t3" satisfies MachineState;
  }

  return (
    machine.here || machine.tailscale?.online === true || machine.spoke !== null
      ? "online"
      : "offline"
  ) satisfies MachineState;
};

/**
 * A link joins the machine whose descriptor has its environment id, else the tailnet node named
 * like its label that has no T3 yet, else it stands alone.
 */
export const merge = (
  seen: readonly Seen[],
  links: readonly T3Link[],
  virt: string = BARE_METAL,
  hubKey?: string
) => {
  const drafts: ({
    -readonly [
      K in keyof Omit<Machine, "state" | "kind" | "vitals" | "spoke" | "apps">
    ]: Machine[K];
  } & {
    readonly platform: string | null;
    readonly spoke: SpokeAnswer | null;
  })[] = seen.map((s) => ({
    ...s,
    t3: s.t3 === null ? null : { ...s.t3, link: null },
  }));

  for (const device of drafts.filter((d) => REX_DEVICE.test(d.name))) {
    const base = device.name.replace(REX_DEVICE, "");

    const owner = drafts.find(
      (d) => d !== device && compareNames(d.name, base) === 0
    );

    if (owner !== undefined) {
      owner.rex ??= device.rex;
      drafts.splice(drafts.indexOf(device), 1);
    }
  }

  const unmatched: T3Link[] = [];

  for (const link of links) {
    const owner = drafts.find(
      (d) => d.t3?.environmentId === link.environmentId
    );

    if (owner === undefined || owner.t3 === null) {
      unmatched.push(link);
    } else {
      owner.t3 = { ...owner.t3, link: summary(link) };
    }
  }

  for (const link of unmatched) {
    const t3: T3 = {
      environmentId: link.environmentId,
      label: link.label,
      version: null,
      url: null,
      latencyMs: null,
      link: summary(link),
    };

    const node = drafts.find(
      (d) =>
        d.tailscale !== null &&
        d.t3 === null &&
        compareNames(d.name, link.label) === 0
    );

    if (node === undefined) {
      drafts.push({
        t3,
        name: link.label,
        here: false,
        tailscale: null,
        platform: null,
        spoke: null,
        rex: null,
      });
    } else {
      node.t3 = t3;
    }
  }

  return drafts
    .map(
      (d) =>
        ({
          name: d.name,
          here: d.here,
          kind: d.spoke?.kind ?? kindOf(d, d.platform, virt),
          state: stateOf(d),
          tailscale: d.tailscale,
          t3: d.t3,
          vitals: d.spoke?.vitals ?? null,
          spoke: trustOf(d.spoke, hubKey),
          rex: d.spoke?.rex ?? d.rex,
          apps: d.spoke?.apps ?? [],
        }) satisfies Machine
    )
    .toSorted(
      (a, b) =>
        Number(b.here) - Number(a.here) ||
        RANK[a.state] - RANK[b.state] ||
        compareNames(a.name, b.name)
    );
};

const trustOf = (spoke: SpokeAnswer | null, hubKey: string | undefined) => {
  if (spoke === null || hubKey === undefined) {
    return null;
  }

  return (
    spoke.trusts.includes(hubKey) ? "trusted" : "untrusted"
  ) satisfies Machine["spoke"];
};

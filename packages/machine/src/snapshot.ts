import { Schema } from "effect";

import { withoutTags } from "./same-accounts.ts";
import type { AccountShown, CopyingShown } from "./same-accounts.ts";
import type { Storage } from "./storage.ts";
import { dnsKey, rexDevice } from "./vitals.ts";
import type {
  AppStatus,
  Backup,
  BackupSetup,
  Chosen,
  Daemon,
  Devbox,
  Doctor,
  DotfilesHere,
  Installed,
  Os,
  OtherAgents,
  Run,
  Rex,
  SkillsHere,
  SpokeAnswer,
  T3Work,
  UnitStatus,
  Users,
  Vitals,
  WorkspaceStatus,
} from "./vitals.ts";

export type { AccountShown, CopyingShown } from "./same-accounts.ts";

export type {
  AppStatus,
  Backup,
  BackupSetup,
  Chosen,
  Daemon,
  Devbox,
  Doctor,
  DotfilesHere,
  Installed,
  Os,
  OtherAgents,
  Rex,
  Run,
  T3Work,
  UnitStatus,
  Users,
  Vitals,
  WorkspaceStatus,
} from "./vitals.ts";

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
  /**
   * How long the machine and its hub take to reach each other, in whole milliseconds, or null when
   * nothing timed it. A hub that asks each machine times its spoke's answer, else T3 Code's where
   * no spoke answers. The hub machines dial takes the time its answer to the machine's report
   * before took to arrive, as the machine timed it, and never T3 Code's answer time, which the
   * machine timed on itself. T3 Code's own answer time is `t3.latencyMs`.
   */
  readonly latencyMs: number | null;
  readonly t3: T3 | null;
  /** Null when no spoke answered. */
  readonly vitals: Vitals | null;
  /** Whether the machine's spoke takes signed requests from this hub, or null when no spoke answered. */
  readonly spoke: "trusted" | "untrusted" | null;
  readonly rex: Rex | null;
  /** The apps the machine's spoke reports installed, empty when no spoke answered. */
  readonly apps: readonly AppStatus[];
  /** The agents, apps and tools the machine has chosen, or null when its spoke did not say. */
  readonly chosen: Chosen | null;
  /** The agents and tools on the machine, or null when its spoke did not say. */
  readonly installed: Installed | null;
  /** The runs of `devbox up` a hub asked the machine for, newest first, or null when its spoke did not say. */
  readonly runs: readonly Run[] | null;
  /** Whether the machine is setting itself up after T3 Code started, false when its spoke did not say. */
  readonly settingUp: boolean;
  /** The units devbox keeps running there, or null when its spoke did not say. */
  readonly units: readonly UnitStatus[] | null;
  /** How the machine's backups stand, or null when none are set up or its spoke did not say. */
  readonly backup: Backup | null;
  /** The devbox the machine's spoke runs, or null when no spoke answered or it did not say. */
  readonly devbox: Devbox | null;
  /** The system the machine's spoke read. Absent when it did not say. */
  readonly os?: Os;
  /** What `t3os doctor` last found there. Absent without t3os, and when the spoke did not say. */
  readonly doctor?: Doctor;
  /** Who can log in there. Absent on a Mac, and when the spoke did not say. */
  readonly users?: Users;
  /**
   * How its nightly backups are set up, with what the page seals settings to. Absent when the spoke
   * did not say, as one too old to be asked for a backup.
   */
  readonly backupSetup?: BackupSetup;
  /**
   * When the hub last heard from the machine's spoke or a direct T3 Code probe, for a machine
   * no longer answering. Null while it answers and for a machine the hub never heard from.
   * The tailnet's own last sight of the machine is `tailscale.lastSeen`.
   */
  readonly lastHeard: string | null;
  /** The devboxd that reports the machine. Absent for a spoke, and for a machine not reporting now. */
  readonly daemon?: Daemon;
  /** The workspace devboxd keeps there. Absent where devboxd keeps none, and as `daemon` is. */
  readonly workspace?: WorkspaceStatus;
  /** The threads in its T3 Code. Absent while that does not run, and when its spoke did not say. */
  readonly t3Work?: T3Work;
  /** The agents T3 Code does not run. Absent when its spoke is too old to look for them. */
  readonly otherAgents?: OtherAgents;
  /** The agent accounts set up in its T3 Code. Absent when its spoke did not say. */
  readonly accounts?: readonly AccountShown[];
  /** What a copy of a setup to or from it has to know. Absent when its spoke is too old to take one. */
  readonly copying?: CopyingShown;
  /** What it can clear, as it last looked. Absent when its spoke is too old to look. */
  readonly storage?: Storage;
  /** The dotfiles it has from a hub, null for none. Absent when its spoke did not say. */
  readonly dotfiles?: DotfilesHere | null;
  /** The skills in the folders its agents read. Absent when its spoke is too old to look. */
  readonly skills?: SkillsHere;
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
  /** As `Machine` has it. */
  readonly latencyMs: number | null;
  /** As `Machine` has it, before links join. `latencyMs` is null for a machine the hub remembers. */
  readonly t3: Omit<T3, "link"> | null;
  /** The system T3 Code says it runs on, which under WSL is not the one Tailscale reports. */
  readonly platform: string | null;
  /** What the machine's `devbox spoke` answered. */
  readonly spoke: SpokeAnswer | null;
  readonly rex: Rex | null;
  /** What devboxd says of itself and the workspace it keeps, from a machine on devboxd. */
  readonly daemon?: Daemon;
  readonly workspace?: WorkspaceStatus;
  /** What the machine can clear, which its agent tells beside `spoke`. */
  readonly storage?: Storage;
  /** The kind a machine the hub remembers last reported, and when the hub last heard from it. */
  readonly remembered?: {
    readonly kind: SpokeAnswer["kind"] | "windows";
    readonly lastHeard: string;
  };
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

interface Draft {
  readonly name: string;
  readonly tailscale: Tailnet | null;
  readonly t3: { readonly label: string } | null;
  readonly spoke: SpokeAnswer | null;
  readonly rex: Rex | null;
}

const firstLabel = (dns: string) => dnsKey(dns).split(".")[0] ?? "";

const rexDevicesOf = <D extends Draft>(drafts: readonly D[]) => {
  const free = new Set(drafts.filter((d) => d.spoke === null && d.t3 === null));
  const pairs: (readonly [D, D])[] = [];

  const take = (owner: D, matches: (device: D) => boolean) => {
    const device = [...free].find((d) => d !== owner && matches(d));

    if (device !== undefined) {
      free.delete(device);
      pairs.push([owner, device]);
    }

    return device !== undefined;
  };

  const unmatched = drafts.filter((owner) => {
    const dns = (owner.spoke?.rex ?? owner.rex)?.dnsName ?? null;

    return !(
      dns !== null &&
      take(
        owner,
        (d) => d.tailscale !== null && dnsKey(d.tailscale.dns) === dns
      )
    );
  });

  for (const owner of unmatched) {
    const names = new Set(
      [
        owner.name,
        owner.tailscale === null ? null : firstLabel(owner.tailscale.dns),
        owner.t3?.label ?? null,
      ].flatMap((name) =>
        name === null || name === "" ? [] : [rexDevice(name)]
      )
    );

    take(
      owner,
      (d) =>
        names.has(d.name.toLowerCase()) ||
        (d.tailscale !== null && names.has(firstLabel(d.tailscale.dns)))
    );
  }

  return pairs;
};

/**
 * A link joins the machine whose descriptor has its environment id, else the tailnet node named
 * like its label that has no T3 yet, else it stands alone.
 *
 * A machine's Rex Server joins the tailnet as a device of its own, which folds into the machine.
 * Only a device with no spoke and no T3 folds. It is the device at the DNS name the machine's Rex
 * reports, else, when Rex did not answer, the device named `<name>-rex` after the machine's name,
 * the first label of its DNS name, or its T3 label.
 */
export const merge = (
  seen: readonly Seen[],
  links: readonly T3Link[],
  virt: string,
  hubKey: string | undefined
) => {
  const drafts: ({
    -readonly [
      K in keyof Omit<
        Machine,
        | "state"
        | "kind"
        | "vitals"
        | "spoke"
        | "apps"
        | "chosen"
        | "installed"
        | "runs"
        | "settingUp"
        | "units"
        | "backup"
        | "devbox"
        | "t3Work"
        | "otherAgents"
        | "accounts"
        | "copying"
        | "os"
        | "doctor"
        | "users"
        | "backupSetup"
        | "dotfiles"
        | "skills"
        | "lastHeard"
      >
    ]: Machine[K];
  } & {
    readonly platform: string | null;
    readonly spoke: SpokeAnswer | null;
    readonly remembered?: Seen["remembered"];
  })[] = seen.map((s) => ({
    ...s,
    t3: s.t3 === null ? null : { ...s.t3, link: null },
  }));

  for (const [owner, device] of rexDevicesOf(drafts)) {
    owner.rex ??= device.rex;
    drafts.splice(drafts.indexOf(device), 1);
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
        latencyMs: null,
        platform: null,
        spoke: null,
        rex: null,
      });
    } else {
      node.t3 = t3;
    }
  }

  const accountsIn = withoutTags(hubKey);

  return drafts
    .map(
      (d) =>
        ({
          name: d.name,
          here: d.here,
          kind:
            d.spoke?.kind ?? d.remembered?.kind ?? kindOf(d, d.platform, virt),
          state: stateOf(d),
          tailscale: d.tailscale,
          latencyMs: d.latencyMs,
          t3: d.t3,
          vitals: d.spoke?.vitals ?? null,
          spoke: trustOf(d.spoke, hubKey),
          rex: d.spoke?.rex ?? d.rex,
          ...said(d.spoke),
          ...accountsIn(d.spoke ?? {}),
          lastHeard: d.remembered?.lastHeard ?? null,
          daemon: d.daemon,
          workspace: d.workspace,
          storage: d.storage,
        }) satisfies Machine
    )
    .toSorted(
      (a, b) =>
        Number(b.here) - Number(a.here) ||
        RANK[a.state] - RANK[b.state] ||
        compareNames(a.name, b.name)
    );
};

const said = (spoke: SpokeAnswer | null) => {
  const {
    backupSetup,
    doctor,
    dotfiles,
    os,
    otherAgents,
    skills,
    t3Work,
    users,
  }: Partial<SpokeAnswer> = spoke ?? {};

  return {
    backupSetup,
    doctor,
    dotfiles,
    os,
    otherAgents,
    skills,
    t3Work,
    users,
    apps: spoke?.apps ?? [],
    chosen: spoke?.chosen ?? null,
    installed: spoke?.installed ?? null,
    runs: spoke?.runs ?? null,
    settingUp: spoke?.settingUp ?? false,
    units: spoke?.units ?? null,
    backup: spoke?.backup ?? null,
    devbox: spoke?.devbox ?? null,
  } satisfies Partial<Machine>;
};

const trustOf = (spoke: SpokeAnswer | null, hubKey: string | undefined) => {
  if (spoke === null || hubKey === undefined) {
    return null;
  }

  return (
    spoke.trusts.includes(hubKey) ? "trusted" : "untrusted"
  ) satisfies Machine["spoke"];
};

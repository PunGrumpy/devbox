import { Effect, Schema } from "effect";

/** Bytes a second, each way. */
export interface Rate {
  readonly received: number;
  readonly sent: number;
}

export interface Vitals {
  /** The one minute load average divided by the number of cores. */
  readonly load: number;
  /**
   * How many cores the machine has, a positive integer. Absent from a spoke too old to send it, and
   * where the system does not say.
   */
  readonly cores?: number;
  /**
   * The percent of CPU time, across all cores, that was not idle since the spoke's previous
   * reading. Null on its first reading, and where the machine does not say.
   */
  readonly cpu: number | null;
  /** NonNegative. */
  readonly memory: { readonly used: number; readonly total: number };
  /** NonNegative, for the filesystem that holds the home directory. */
  readonly disk: { readonly used: number; readonly total: number };
  /**
   * Over the machine's own network interfaces since the spoke's previous reading. Null on its
   * first reading, after a counter went back, and where the machine does not say.
   */
  readonly network: Rate | null;
  /**
   * When the machine booted, as an ISO time, or null where the system does not say. Absent from a
   * spoke too old to send it.
   */
  readonly bootedAt?: string | null;
}

/** CPU time since boot, in whatever ticks the system counts. */
export interface CpuTime {
  readonly busy: number;
  readonly total: number;
}

/** Bytes since boot, by interface. */
export type NetworkBytes = Readonly<Record<string, Rate>>;

/** What only means something against an earlier reading of the same. */
export interface Counters {
  /** Milliseconds on a clock that never goes back. */
  readonly at: number;
  readonly cpu: CpuTime | null;
  readonly network: NetworkBytes | null;
}

/** What the system reports, before it means anything. */
export interface Readings {
  readonly load1: number;
  readonly cores: number;
  readonly memory: { readonly total: number; readonly available: number };
  readonly disk: {
    readonly blocks: number;
    readonly free: number;
    readonly blockSize: number;
  };
  readonly counters: Counters;
}

const PERCENT = 100;
const TENTHS = 10;
const MS = 1000;
const IDLE = 3;
const IOWAIT = 4;

const cpuSince = (now: CpuTime | null, before: CpuTime | null) => {
  if (now === null || before === null) {
    return null;
  }

  const busy = now.busy - before.busy;
  const total = now.total - before.total;

  return busy < 0 || total <= 0 || busy > total
    ? null
    : Math.round((busy / total) * PERCENT * TENTHS) / TENTHS;
};

const networkSince = (
  now: NetworkBytes | null,
  before: NetworkBytes | null,
  seconds: number
) => {
  if (now === null || before === null) {
    return null;
  }

  let received = 0;
  let sent = 0;

  for (const [name, bytes] of Object.entries(now)) {
    const earlier = before[name];

    if (earlier === undefined) {
      continue;
    }

    if (bytes.received < earlier.received || bytes.sent < earlier.sent) {
      return null;
    }

    received += bytes.received - earlier.received;
    sent += bytes.sent - earlier.sent;
  }

  return {
    received: Math.round(received / seconds),
    sent: Math.round(sent / seconds),
  } satisfies Rate;
};

/**
 * Memory in use is what the kernel says a new program could not have without swapping. CPU and
 * network are what changed since `previous`, the counters of the reading before, and none without
 * one, when no time has passed, or when a counter went back. Network counts the interfaces in
 * both readings, so one that comes or goes adds nothing.
 */
export const vitalsOf = (r: Readings, previous: Counters | null = null) => {
  const seconds = previous === null ? 0 : (r.counters.at - previous.at) / MS;

  const since = seconds > 0 ? previous : null;

  const vitals: Vitals = {
    load: r.cores > 0 ? Math.round((r.load1 / r.cores) * 1000) / 1000 : 0,
    cpu: cpuSince(r.counters.cpu, since?.cpu ?? null),
    memory: {
      used: Math.max(0, r.memory.total - r.memory.available),
      total: r.memory.total,
    },
    disk: {
      used: Math.max(0, (r.disk.blocks - r.disk.free) * r.disk.blockSize),
      total: r.disk.blocks * r.disk.blockSize,
    },
    network: networkSince(r.counters.network, since?.network ?? null, seconds),
  };

  return Number.isSafeInteger(r.cores) && r.cores > 0
    ? { ...vitals, cores: r.cores }
    : vitals;
};

/** The counters CPU and network were last measured from, and what they came to. */
export interface Measured {
  readonly from: Counters;
  readonly cpu: number | null;
  readonly network: Rate | null;
}

/** CPU and network are measured over at least this long. */
export const MIN_WINDOW_MS = 5000;

/**
 * A machine's vitals, with CPU and network measured since `last`. More than one reader asks the
 * same spoke: a hub that polls it, the report it dials out with, a person at the command line. A
 * reading that comes sooner than `MIN_WINDOW_MS` after the one CPU and network were last measured
 * from gets those again, and does not move where the next is measured from, so two readers a
 * moment apart do not leave each other a window too short to mean anything.
 */
export const measure = (r: Readings, last: Measured | null) => {
  const waited = last === null ? null : r.counters.at - last.from.at;

  if (
    last !== null &&
    waited !== null &&
    waited >= 0 &&
    waited < MIN_WINDOW_MS
  ) {
    return {
      last,
      vitals: {
        ...vitalsOf(r),
        cpu: last.cpu,
        network: last.network,
      } satisfies Vitals,
    };
  }

  const vitals = vitalsOf(r, last?.from ?? null);

  return {
    vitals,
    last: {
      from: r.counters,
      cpu: vitals.cpu,
      network: vitals.network,
    } satisfies Measured,
  };
};

/**
 * CPU time from the first line of Linux's `/proc/stat`: user, nice, system, idle, iowait, irq,
 * softirq and steal. Idle is idle and waiting on disk. Guest time is inside user and nice already,
 * so it is not counted again. None when the line is not there.
 */
export const cpuOfStat = (text: string) => {
  const line = text.split("\n").find((each) => each.startsWith("cpu "));
  const ticks = (line ?? "").trim().split(/\s+/u).slice(1, 9).map(Number);

  if (ticks.length < 4 || !ticks.every((n) => Number.isFinite(n))) {
    return null;
  }

  const waiting = (ticks[IDLE] ?? 0) + (ticks[IOWAIT] ?? 0);
  const total = ticks.reduce((sum, n) => sum + n, 0);

  return { busy: total - waiting, total } satisfies CpuTime;
};

const VIRTUAL = [
  "lo",
  "docker",
  "br-",
  "veth",
  "virbr",
  "vnet",
  "tap",
  "tun",
  "tailscale",
  "wg",
  "zt",
  "cni",
  "flannel",
  "cali",
  "cilium",
  "vxlan",
  "lxc",
  "lxdbr",
  "podman",
  "kube",
  "dummy",
  "ifb",
  "bond",
  "team",
  "vmbr",
];

const DEV_LINE = /^\s*(?<face>[^:\s]+):(?<counts>.*)$/u;

const SENT_FIELD = 8;

const isVirtual = (face: string) =>
  face.includes(".") || VIRTUAL.some((prefix) => face.startsWith(prefix));

const bytesOf = (line: string) => {
  const { counts = "", face = "" } = DEV_LINE.exec(line)?.groups ?? {};
  const fields = counts.trim().split(/\s+/u).map(Number);
  const received = fields[0] ?? Number.NaN;
  const sent = fields[SENT_FIELD] ?? Number.NaN;

  if (face === "" || !Number.isFinite(received) || !Number.isFinite(sent)) {
    return [];
  }

  return [[face, { received, sent } satisfies Rate] as const];
};

/**
 * Bytes received and sent since boot by each of the machine's own interfaces, from Linux's
 * `/proc/net/dev`. Loopback and the interfaces software makes are left out: container bridges and
 * their veths, virtual machine taps, tunnels such as Tailscale and WireGuard, and bonds, bridges
 * and VLANs such as `bond0`, `vmbr0` and `eth0.100`. What crosses them also crosses a real
 * interface, or never leaves the machine.
 */
export const networkOfDev = (text: string) =>
  Object.fromEntries(
    text
      .split("\n")
      .flatMap(bytesOf)
      .filter(([face]) => !isVirtual(face))
  ) satisfies NetworkBytes;

const MS_PER_SECOND = 1000;

const isoOfSeconds = (text: string | undefined) => {
  const seconds = Number(text);

  return text === undefined || !Number.isSafeInteger(seconds) || seconds <= 0
    ? null
    : new Date(seconds * MS_PER_SECOND).toISOString();
};

/** When Linux booted, from the `btime` line of `/proc/stat`, or null when it is not there. */
export const bootedAtOfStat = (text: string) =>
  isoOfSeconds(/^btime\s+(?<seconds>\d+)\s*$/mu.exec(text)?.groups?.seconds);

/**
 * When macOS booted, from what `sysctl -n kern.boottime` prints, such as
 * `{ sec = 1764990000, usec = 0 } Sat Dec  6 03:00:00 2025`, or null for anything else.
 */
export const bootedAtOfSysctl = (text: string) =>
  isoOfSeconds(
    /^\{\s*sec\s*=\s*(?<seconds>\d+),/u.exec(text.trim())?.groups?.seconds
  );

export const SPOKE_PORT = 3782;

/** What a machine knows itself to be. */
export type SelfKind = "vm" | "wsl" | "computer" | "mac";

/** A number no less than zero. */
export const NonNegative = Schema.Number.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

/** How much of something is in use, out of how much there is, both no less than zero. */
export const Used = Schema.Struct({ used: NonNegative, total: NonNegative });

const ProgramState = Schema.Literals([
  "working",
  "blocked",
  "done",
  "failed",
  "idle",
]);

export type ProgramState = typeof ProgramState.Type;

/** The device Rex Server joins the tailnet as, for a machine named `name`: its first label, then `-rex`. */
export const rexDevice = (name: string) =>
  `${(name.split(".")[0] ?? name).toLowerCase().replaceAll("_", "-")}-rex`;

/** A tailnet DNS name as one key: lower case, no trailing dot. */
export const dnsKey = (dns: string) => dns.toLowerCase().replace(/\.$/u, "");

export const Rex = Schema.Struct({
  version: Schema.String,
  startedAt: Schema.String,
  sessions: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      label: Schema.NullOr(Schema.String),
      programs: Schema.Array(
        Schema.Struct({
          block: Schema.optional(Schema.String),
          name: Schema.String,
          status: Schema.NullOr(ProgramState),
          app: Schema.NullOr(Schema.String),
        })
      ),
    })
  ),
  address: Schema.NullOr(Schema.String),
  /** The tailnet name Rex answers on, as `dnsKey` writes it. A spoke too old to send it reads as null. */
  dnsName: Schema.NullOr(Schema.String).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null))
  ),
});

export type Rex = typeof Rex.Type;

/**
 * What a T3 Code thread is at, as this spoke tells it: an agent works in it, it waits for a person
 * to answer or approve something, its last run failed, or none of these.
 */
export type T3ThreadStatus = "waiting" | "running" | "failed" | "idle";

/**
 * One thread in T3 Code. Its title leaves the machine, and T3 Code may name a thread after the start
 * of its prompt. No message, path, owner of a repository or email does. `status` and the state of a
 * pull request are any string on the wire, for the reason AppStatus gives.
 */
export const T3Thread = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  /** The last part of its project's name, so `owner/repo` gives `repo`. */
  project: Schema.NullOr(Schema.String),
  status: Schema.String,
  /** The `id` of the `Account` it runs on. */
  account: Schema.NullOr(Schema.String),
  model: Schema.NullOr(Schema.String),
  updatedAt: Schema.String,
  /** The newest open one linked to it, else the newest. */
  pullRequest: Schema.NullOr(
    Schema.Struct({ number: Schema.Number, state: Schema.String })
  ),
  /** The `id` of the thread that started it, which may be settled and so not in the list. */
  parent: Schema.NullOr(Schema.String),
});

export type T3Thread = typeof T3Thread.Type;

/**
 * The threads in a machine's T3 Code that are not settled, archived or deleted. `counts` has how many
 * are at each status, and counts those left out of `threads` for room too. `unread` says why a spoke
 * could not read them, and is absent when it could: `unknown-database` when T3 Code keeps them in a
 * way its devbox does not know, or `unreadable`. It is any string on the wire, for the reason
 * AppStatus gives.
 */
export const T3Work = Schema.Struct({
  threads: Schema.Array(T3Thread),
  counts: Schema.Record(Schema.String, NonNegative),
  unread: Schema.optionalKey(Schema.String),
});

export type T3Work = typeof T3Work.Type;

/**
 * One coding agent T3 Code does not run: one in a terminal, herdr, Orca, Rex, tmux or an editor. No
 * path, prompt, message, command line or session id of it leaves the machine. Its title does, and an
 * agent may name a session after the start of its prompt. Which agent, which app and the status are any
 * string on the wire, for the reason AppStatus gives.
 */
export const OtherAgent = Schema.Struct({
  /** The same each minute while it runs. It is a hash, so it tells nothing about the agent. */
  id: Schema.String,
  agent: Schema.String,
  /** The app it runs in, such as `herdr`, `terminal` for one in no app devbox knows, or null when nothing says. */
  app: Schema.NullOr(Schema.String),
  /** Where in that app: the herdr workspace, the Orca worktree or the tmux session. */
  place: Schema.NullOr(Schema.String),
  title: Schema.NullOr(Schema.String),
  /** The last part of the folder it works in, or null for the home folder, which is named after its user. */
  project: Schema.NullOr(Schema.String),
  /** A `T3ThreadStatus`, or `unknown` when neither the agent nor its app says. */
  status: Schema.String,
  /** The `id` of the `Account` whose home it runs from, else the name of that home, or null for the usual one. */
  account: Schema.NullOr(Schema.String),
  /** When its status last changed, or null when nothing says. */
  updatedAt: Schema.NullOr(Schema.String),
  /** The terminal in Rex it runs in, as `Rex` names it. */
  block: Schema.optionalKey(Schema.String),
});

export type OtherAgent = typeof OtherAgent.Type;

/**
 * The agents on a machine that T3 Code does not run, those that wait for a person first. `counts` has
 * how many are at each status, and counts those left out of `agents` for room too.
 */
export const OtherAgents = Schema.Struct({
  agents: Schema.Array(OtherAgent),
  counts: Schema.Record(Schema.String, NonNegative),
});

export type OtherAgents = typeof OtherAgents.Type;

/**
 * An agent account set up in T3 Code, by the name its person gave it, never its email. `signedIn` is
 * null when T3 Code has not looked yet. `limits` is what T3 Code last heard of each of its limits, and
 * `checkedAt` when.
 */
export const Account = Schema.Struct({
  id: Schema.String,
  /** The kind of agent, such as `claudeAgent`: any string on the wire, for the reason AppStatus gives. */
  driver: Schema.String,
  name: Schema.String,
  /** The colour its person gave it in T3 Code, as `#rrggbb`. Absent where it has none, and from an older spoke. */
  color: Schema.optionalKey(Schema.String),
  /**
   * Which home it signs in to: `default` for its agent's own, or `account` for the one devbox makes
   * from its id. It is any string on the wire, for the reason AppStatus gives, and absent for a home
   * someone chose, whose path stays on the machine, and from an older spoke.
   */
  home: Schema.optionalKey(Schema.String),
  plan: Schema.NullOr(Schema.String),
  signedIn: Schema.NullOr(Schema.Boolean),
  limits: Schema.Array(
    Schema.Struct({
      label: Schema.String,
      usedPercent: NonNegative,
      resetsAt: Schema.NullOr(Schema.String),
    })
  ),
  checkedAt: Schema.NullOr(Schema.String),
  /**
   * Which person's account it is, for the hub alone: two accounts with one tag are the same account,
   * and two with two are not. `sameTag` makes it, and `withoutTags` takes it out before a page reads
   * the machine. Absent where the agent does not say who is signed in, and from an older spoke.
   */
  same: Schema.optionalKey(Schema.String),
});

export type Account = typeof Account.Type;

/** An account a report has no room to say more of. */
export const ShortAccount = Schema.Struct({
  id: Account.fields.id,
  driver: Account.fields.driver,
  name: Account.fields.name,
  signedIn: Account.fields.signedIn,
  same: Account.fields.same,
});

export type ShortAccount = typeof ShortAccount.Type;

/** Where an account signs in, as this spoke tells it. */
export type AccountHome = "default" | "account";

/**
 * What a page has to know before it copies a setup to a machine, or from it. A machine that sends it
 * takes a copy, so one that sends none runs a devbox too old to be asked.
 */
export const Copying = Schema.Struct({
  /** The ids of the accounts T3 Code has there and its person turned off, which `accounts` leaves out. */
  off: Schema.Array(Schema.String),
  /** How many more accounts there are than `accounts` had room for, with those in `rest`. */
  unlisted: NonNegative,
  /** The accounts that come after `accounts`, in short. Absent where there are none, and from an older spoke. */
  rest: Schema.optionalKey(Schema.Array(ShortAccount)),
  /**
   * The fingerprint of the hub key every `same` was made with. A tag means nothing to another hub.
   * Absent where no account has one.
   */
  sameFor: Schema.optionalKey(Schema.String),
  /** Whether it takes a sign-in of an account. Absent from one too old to. */
  signsIn: Schema.optionalKey(Schema.Boolean),
});

export type Copying = typeof Copying.Type;

/**
 * An app installed beside T3 Code. herdr has no server, so it never runs. The id is any string on the
 * wire: a spoke newer than the hub may report an app the hub does not know, and one unknown id must
 * not make the hub drop the whole report. `judged` is false when the spoke could not tell whether
 * the app runs, because the systemd manager that keeps it running does not answer there; `running`
 * is then false, which is what a hub too old to read `judged` shows. Absent, it is true.
 */
export const AppStatus = Schema.Struct({
  id: Schema.String,
  version: Schema.NullOr(Schema.String),
  running: Schema.Boolean,
  judged: Schema.optional(Schema.Boolean),
});

export type AppStatus = typeof AppStatus.Type;

/**
 * The agents, apps, tools and skills a machine has chosen, which its next `devbox up` uses. Ids are
 * any string on the wire, for the reason AppStatus gives. `skillRefs` is every skill chosen, each
 * `owner/repo` or `owner/repo@skill`, and absent from a spoke from before refs. `skills` is the
 * same choice as the ids `--skills` took before refs, for a hub or page that reads only those, and
 * null when the choice is not exactly a set of them, or from a spoke too old to say: such a hub
 * leaves a null alone, where it would take an empty list as none. `anyTool` is whether the devbox
 * that sets this machine up takes any tool of mise's registry, and absent from one that takes only
 * the tools of its own list: it refuses a whole list for one other name, so a hub sends it none.
 */
export const Chosen = Schema.Struct({
  agents: Schema.Array(Schema.String),
  apps: Schema.Array(Schema.String),
  tools: Schema.Array(Schema.String),
  skills: Schema.NullOr(Schema.Array(Schema.String)).pipe(
    Schema.withDecodingDefaultKey(Effect.succeed(null))
  ),
  skillRefs: Schema.optionalKey(Schema.Array(Schema.String)),
  anyTool: Schema.optionalKey(Schema.Boolean),
});

export type Chosen = typeof Chosen.Type;

/**
 * The agents and tools on a machine, judged as `devbox up` judges them. Apps need no list here,
 * since `apps` says which are installed and running. `tools` is null on a machine set up with
 * `--no-setup`, where `devbox up` installs no tools, so they are not judged. Ids are any string on
 * the wire, for the reason AppStatus gives.
 */
export const Installed = Schema.Struct({
  agents: Schema.Array(Schema.String),
  tools: Schema.NullOr(Schema.Array(Schema.String)),
});

export type Installed = typeof Installed.Type;

/**
 * The skills in the folders a machine's agents read, whoever put them there: `~/.agents/skills` and
 * the `skills` of each Claude home. It counts and names none, since a skill's name may say who a
 * client is.
 */
export const SkillsHere = Schema.Struct({
  /** A hash of the skills, their contents, their sources and who sees them. It changes when any does. */
  rev: Schema.String,
  /** How many an agent can read. Two copies of one name are one skill. */
  count: NonNegative,
  /** How many of them no repo is known for, or null where the list of sources cannot be read. */
  unsourced: Schema.NullOr(NonNegative),
  /** How many repos the others came from, or null as `unsourced` is. */
  repos: Schema.NullOr(NonNegative),
  /** How many more no agent can read: a folder with no `SKILL.md` or a broken one, or a link to nothing. */
  broken: NonNegative,
  /** How many folders devbox may not read, which nothing else here counts. */
  unread: NonNegative,
  /**
   * How many of `count` each Claude account does not see, by the `id` of its `Account`, else by the
   * name of its home. One that sees them all is not here.
   */
  unseen: Schema.Record(Schema.String, NonNegative),
  /** How many more accounts miss some than `unseen` had room for. */
  unlisted: NonNegative,
  /** How many were taken off and can be put back. Left out for none. */
  aside: Schema.optionalKey(NonNegative),
  /** When the folders were read, as an ISO time. */
  readAt: Schema.String,
});

export type SkillsHere = typeof SkillsHere.Type;

/**
 * What a hub asked a machine for that ran devbox: there, or for an install, on another machine it
 * reached over ssh.
 */
export type RunWhat =
  | "update"
  | "apply"
  | "tunnel"
  | "untunnel"
  | "install"
  | "leave"
  | "backup"
  | "restore"
  | "copy"
  | "clean";

/**
 * Where an install ran devbox's installer and what it chose there, as its run record keeps them. It
 * holds no join code. Ids are any string on the wire, for the reason AppStatus gives.
 */
export const Installing = Schema.Struct({
  /** The name the new machine takes. */
  name: Schema.String,
  user: Schema.String,
  host: Schema.String,
  port: Schema.Number,
  /** The jump hosts ssh went through, comma between hops, or null for none. */
  jump: Schema.NullOr(Schema.String),
  agents: Schema.Array(Schema.String),
  apps: Schema.Array(Schema.String),
  tools: Schema.Array(Schema.String),
  /**
   * As `--skills` took them: old ids when the choice is exactly a set of them, else refs. Absent when
   * the hub named no skills, and from a record written before an install could name them.
   */
  skills: Schema.optional(Schema.Array(Schema.String)),
});

export type Installing = typeof Installing.Type;

/** How a run goes, as this spoke tells it. */
export type RunStatus = "running" | "ok" | "failed";

/**
 * One `devbox up` a hub asked for, as its records on the machine show it. `what` and `status` are
 * any string on the wire, for the reason AppStatus gives: this spoke sends a `RunStatus`, and a
 * newer one may send a status this hub does not know. `endedAt` is null while it runs, and for a
 * run that ended without saying how.
 */
export const Run = Schema.Struct({
  id: Schema.String,
  what: Schema.String,
  startedAt: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
  status: Schema.String,
  /** The last lines it printed. */
  tail: Schema.Array(Schema.String),
  /** Where an install went and what it chose. Absent from every other run, and from an older spoke. */
  install: Schema.optional(Installing),
});

export type Run = typeof Run.Type;

/**
 * A systemd unit devbox keeps running on the machine: its active state as systemd says it, such as
 * active, activating or failed, and how many times systemd has restarted it since it last started
 * the unit by request or the machine booted. `active` is any string on the wire, for the reason
 * AppStatus gives.
 */
export const UnitStatus = Schema.Struct({
  unit: Schema.String,
  active: Schema.String,
  restarts: Schema.Number,
});

export type UnitStatus = typeof UnitStatus.Type;

const At = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/u)
  )
);

/**
 * How the backups of a machine that has them set up stand, by the last `devbox backup run` that
 * ended: none has yet, or when it ended and whether it worked. After one that failed, `workedAt` is
 * when the last one that worked ended, or null when none has.
 */
export const Backup = Schema.Union([
  Schema.Struct({ last: Schema.Literal("never") }),
  Schema.Struct({ last: Schema.Literal("ok"), at: At }),
  Schema.Struct({
    last: Schema.Literal("failed"),
    at: At,
    workedAt: Schema.NullOr(At),
  }),
]);

export type Backup = typeof Backup.Type;

/** When the last backup that worked ended, or null when none has. */
export const workedAt = (backup: Backup) => {
  if (backup.last === "never") {
    return null;
  }

  return backup.last === "ok" ? backup.at : backup.workedAt;
};

const BackupSnapshot = Schema.Struct({
  id: Schema.String,
  at: At,
  bytes: Schema.NullOr(NonNegative),
});

/**
 * A snapshot of a machine's backups: its id in the repository, when it was made, and how many bytes
 * it brings back, or null where restic did not say.
 */
export type BackupSnapshot = typeof BackupSnapshot.Type;

/**
 * How a machine's nightly backups are set up, beside how the last one went. It names no address,
 * bucket or path. What the last run that worked took and left is written down by that run, so a
 * report asks no network for it.
 */
export const BackupSetup = Schema.Struct({
  /**
   * What the hub's page seals new settings to, for this machine alone. It is another one once the
   * machine kept settings or turned its backups off, so a sealed value opens once. Absent where the
   * machine could not keep a key.
   */
  sealTo: Schema.optionalKey(Schema.String),
  /**
   * The kind of place they go to, `r2`, `s3` or `other`, or null with no settings here. It is any
   * string on the wire, for the reason AppStatus gives.
   */
  place: Schema.NullOr(Schema.String),
  /** Whether someone turned them off. The settings, the password and every backup stay. */
  off: Schema.Boolean,
  /**
   * The timer that starts one each night: `on`, `off`, or `none` where no systemd can run one. It is
   * any string on the wire, for the reason AppStatus gives.
   */
  timer: Schema.String,
  /** Whether one runs now. */
  running: Schema.Boolean,
  /** Why the last run failed, on one line without what the settings hold or any path, or null. */
  why: Schema.NullOr(Schema.String),
  /** What the last run that worked took, by the names in `sources`. */
  takes: Schema.Array(Schema.String),
  /** The newest snapshots, newest first. */
  snapshots: Schema.Array(BackupSnapshot),
});

export type BackupSetup = typeof BackupSetup.Type;

/**
 * The devbox a spoke runs: the version `devbox --version` prints, and the short commit of the
 * checkout it runs from, read when the spoke started. `commit` is null for a compiled devbox, which
 * runs from no checkout, and where git cannot say.
 */
export const Devbox = Schema.Struct({
  version: Schema.String,
  commit: Schema.NullOr(Schema.String),
});

export type Devbox = typeof Devbox.Type;

/**
 * The operating system, as `/etc/os-release` names it: `ID`, `NAME` and `VERSION_ID`, such as
 * `ubuntu`, `Ubuntu` and `24.04`. `version` is null for a distribution that has none, as a rolling
 * one. `t3os` is the version of t3os laid over it, which os-release does not name, and is absent on a
 * machine without it.
 */
export const Os = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  version: Schema.NullOr(Schema.String),
  t3os: Schema.optionalKey(Schema.String),
});

export type Os = typeof Os.Type;

/**
 * What t3os's own check of a machine, `t3os doctor`, last found: when it was read, as an ISO time,
 * and the checks that did not pass, the failed ones first. `status` is the doctor's own word,
 * `FAIL` or `WARN`, as any string on the wire, for the reason AppStatus gives. `detail` is its own
 * sentence with names, users, addresses and keys masked, and empty where it said none or where too
 * many checks before it have one.
 */
export const Doctor = Schema.Struct({
  checkedAt: Schema.String,
  failed: Schema.Array(
    Schema.Struct({
      check: Schema.String,
      status: Schema.String,
      detail: Schema.String,
    })
  ),
});

export type Doctor = typeof Doctor.Type;

/**
 * A key that lets its holder log in over SSH, by what tells it from the others: its type, its
 * fingerprint as `ssh-keygen -l` prints it, and its comment, or null where it has none that may leave
 * the machine. Never the key itself.
 */
export const SshKey = Schema.Struct({
  type: Schema.String,
  fingerprint: Schema.String,
  comment: Schema.NullOr(Schema.String),
});

export type SshKey = typeof SshKey.Type;

/**
 * Someone who can log in to a machine. `admin` is whether they are in the group that may use sudo, or
 * root. A rule in sudoers may let in someone who is not, and only root can read those.
 */
export const User = Schema.Struct({
  name: Schema.String,
  admin: Schema.Boolean,
  /** As an ISO time. Absent where the machine keeps no record that every user can read. */
  lastLogin: Schema.optionalKey(Schema.String),
});

export type User = typeof User.Type;

/**
 * Who can log in to a machine: the user devbox runs as, then the others. `more` counts those left out,
 * so a machine with hundreds still fits its frame.
 */
export const Users = Schema.Struct({
  own: Schema.Struct({
    ...User.fields,
    /** Absent where the files that hold them cannot be read. */
    keys: Schema.optionalKey(
      Schema.Struct({ listed: Schema.Array(SshKey), more: NonNegative })
    ),
  }),
  others: Schema.Array(User),
  more: NonNegative,
});

export type Users = typeof Users.Type;

/**
 * The set of dotfiles a machine has from a hub, and what differs there from what came. `changed` names
 * files, `more` counts those left out, and `own` counts the lines a machine has of its own in each file
 * it loads the set into. None of them ever holds a line.
 */
export const DotfilesHere = Schema.Struct({
  /** The key of the hub they came from, or null where that hub has none. */
  hub: Schema.NullOr(Schema.String),
  set: Schema.String,
  version: NonNegative,
  hash: Schema.String,
  changed: Schema.Array(Schema.String),
  more: NonNegative,
  own: Schema.Array(Schema.Struct({ path: Schema.String, lines: NonNegative })),
  /** Whether the machine takes later versions from that hub when it asks. */
  later: Schema.Boolean,
});

export type DotfilesHere = typeof DotfilesHere.Type;

/** The devboxd that sends a machine's report: the version `devboxd --version` prints. */
export const Daemon = Schema.Struct({ version: Schema.String });

export type Daemon = typeof Daemon.Type;

/**
 * The workspace devboxd keeps for a machine: its user, when devboxd last heard that user's agent,
 * as an ISO time or null before it has, and why the agent's half is missing or older than three
 * minutes, in devboxd's own words, or null when it is not.
 */
export const WorkspaceStatus = Schema.Struct({
  user: Schema.String,
  heardAt: Schema.NullOr(Schema.String),
  missing: Schema.NullOr(Schema.String),
});

export type WorkspaceStatus = typeof WorkspaceStatus.Type;

export const SpokeFields = Schema.Struct({
  kind: Schema.Literals(["vm", "wsl", "computer", "mac"]),
  vitals: Schema.Struct({
    load: NonNegative,
    cores: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
    memory: Used,
    disk: Used,
    /** A spoke too old to send CPU or network reads as one that has none to report. */
    cpu: Schema.NullOr(NonNegative).pipe(
      Schema.withDecodingDefaultKey(Effect.succeed(null))
    ),
    network: Schema.NullOr(
      Schema.Struct({ received: NonNegative, sent: NonNegative })
    ).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
    bootedAt: Schema.optional(Schema.NullOr(Schema.String)),
  }),
  trusts: Schema.Array(Schema.String),
  rex: Schema.optional(Schema.NullOr(Rex)),
  apps: Schema.optional(Schema.Array(AppStatus)),
  /** Absent from a spoke too old to take an apply. */
  chosen: Schema.optional(Chosen),
  /** Absent from a spoke too old to say. */
  installed: Schema.optional(Installed),
  /** The newest runs first. Absent from a spoke too old to record them. */
  runs: Schema.optional(Schema.Array(Run)),
  /**
   * Whether a process is setting the machine up after T3 Code started, such as installing the
   * tools, so what it lacks may be on its way. Absent from a spoke too old to say.
   */
  settingUp: Schema.optional(Schema.Boolean),
  /** Empty on a machine without systemd. Absent from a spoke too old to say. */
  units: Schema.optional(Schema.Array(UnitStatus)),
  /** Absent where no backups are set up, and from a spoke too old to say. */
  backup: Schema.optional(Backup),
  /** Absent from a spoke too old to say, or to be asked for a backup. */
  backupSetup: Schema.optional(BackupSetup),
  /** Absent from a spoke too old to say. */
  devbox: Schema.optional(Devbox),
  /** Absent while T3 Code does not run, and from a spoke too old to say. */
  t3Work: Schema.optional(T3Work),
  /** The agents T3 Code does not run. Absent from a spoke too old to look for them. */
  otherAgents: Schema.optional(OtherAgents),
  /** Absent where T3 Code has no settings, and from a spoke too old to say. */
  accounts: Schema.optional(Schema.Array(Account)),
  /** Absent from a spoke too old to take a copy. */
  copying: Schema.optional(Copying),
  /** Absent where the machine has no os-release, as a Mac, and from a spoke too old to say. */
  os: Schema.optional(Os),
  /** Absent without t3os, before its doctor has answered, and from a spoke too old to ask it. */
  doctor: Schema.optional(Doctor),
  /** Absent on a Mac, which keeps no list devbox can read, and from a spoke too old to say. */
  users: Schema.optional(Users),
  /** Null where it has none from a hub. Absent from a spoke too old to say. */
  dotfiles: Schema.optional(Schema.NullOr(DotfilesHere)),
  /** Absent from a spoke too old to look. */
  skills: Schema.optional(SkillsHere),
});

/** `GET /api/spoke`, parsed where the hub reads it. */
export const SpokeAnswer = Schema.fromJsonString(SpokeFields);

export type SpokeAnswer = typeof SpokeAnswer.Type;

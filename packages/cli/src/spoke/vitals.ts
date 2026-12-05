import { Effect, Schema } from "effect";

export interface Vitals {
  /** The one minute load average divided by the number of cores. */
  readonly load: number;
  /** NonNegative. */
  readonly memory: { readonly used: number; readonly total: number };
  /** NonNegative, for the filesystem that holds the home directory. */
  readonly disk: { readonly used: number; readonly total: number };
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
}

/** Memory in use is what the kernel says a new program could not have without swapping. */
export const vitalsOf = (r: Readings) =>
  ({
    load: r.cores > 0 ? Math.round((r.load1 / r.cores) * 1000) / 1000 : 0,
    memory: {
      used: Math.max(0, r.memory.total - r.memory.available),
      total: r.memory.total,
    },
    disk: {
      used: Math.max(0, (r.disk.blocks - r.disk.free) * r.disk.blockSize),
      total: r.disk.blocks * r.disk.blockSize,
    },
  }) satisfies Vitals;

export const SPOKE_PORT = 3782;

/** What a machine knows itself to be. */
export type SelfKind = "vm" | "wsl" | "computer" | "mac";

const NonNegative = Schema.Number.pipe(
  Schema.check(Schema.isGreaterThanOrEqualTo(0))
);

const Used = Schema.Struct({ used: NonNegative, total: NonNegative });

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
 * The agents, apps and tools a machine has chosen, which its next `devbox up` uses. Ids are any
 * string on the wire, for the reason AppStatus gives.
 */
export const Chosen = Schema.Struct({
  agents: Schema.Array(Schema.String),
  apps: Schema.Array(Schema.String),
  tools: Schema.Array(Schema.String),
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
 * What a hub asked a machine for that ran `devbox up`: there, or for an install, on another machine
 * it reached over ssh.
 */
export type RunWhat =
  | "update"
  | "apply"
  | "tunnel"
  | "untunnel"
  | "install"
  | "leave";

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

export const SpokeFields = Schema.Struct({
  kind: Schema.Literals(["vm", "wsl", "computer", "mac"]),
  vitals: Schema.Struct({ load: NonNegative, memory: Used, disk: Used }),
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
});

/** `GET /api/spoke`, parsed where the hub reads it. */
export const SpokeAnswer = Schema.fromJsonString(SpokeFields);

export type SpokeAnswer = typeof SpokeAnswer.Type;

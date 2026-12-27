import { Schema } from "effect";

import { Database } from "./database.ts";
import { Project } from "./project.ts";
import { NonNegative, Used } from "./vitals.ts";

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** A mounted filesystem: where it is mounted, the device it is on, its type, and its bytes. */
export const Disk = Schema.Struct({
  mount: Schema.String,
  device: Schema.String,
  fs: Schema.String,
  total: NonNegative,
  used: NonNegative,
});

export type Disk = typeof Disk.Type;

/** A running process: `cpu` is the percent of one core it uses, `memory` its resident bytes. */
export const Process = Schema.Struct({
  pid: Schema.Int,
  user: Schema.String,
  name: Schema.String,
  cpu: NonNegative,
  memory: NonNegative,
});

export type Process = typeof Process.Type;

/** A port a service listens on. */
export const ServicePort = Schema.Struct({
  protocol: Schema.String,
  port: Schema.Int,
});

export type ServicePort = typeof ServicePort.Type;

/**
 * A systemd unit of the machine's own, as systemd tells it. `active` and `sub` are any string on the
 * wire, for the reason `AppStatus` gives. `since` is when it entered its active state, as an ISO
 * time, or null where systemd does not say.
 *
 * `memory` is the bytes its control group uses, and `cpu` the percent of one core it used since the
 * agent's read before, above 100 for a unit that used more than one core. Each is null where
 * systemd does not account it, and `cpu` also on the agent's first read, after the unit started
 * again, and for a unit that is inactive, failed or waiting to start again after a crash. `pid` is its main process, null where it has
 * none. `ports` are the ports a process in its control group listens on, lowest first and 8 at most,
 * and absent where the agent could not list the machine's sockets. An agent that does not run as
 * root sees who holds only its own user's sockets, so `ports` is short there. An agent before these
 * sends none of them.
 */
export const Service = Schema.Struct({
  unit: Schema.String,
  description: Schema.String,
  active: Schema.String,
  sub: Schema.String,
  since: Schema.NullOr(Schema.String),
  restarts: Schema.Number,
  memory: Schema.optionalKey(Schema.NullOr(NonNegative)),
  cpu: Schema.optionalKey(Schema.NullOr(NonNegative)),
  pid: Schema.optionalKey(Schema.NullOr(Schema.Int)),
  ports: Schema.optionalKey(Schema.Array(ServicePort)),
});

export type Service = typeof Service.Type;

/** A socket that listens, and the process that holds it, or null where the reader may not see it. */
export const Port = Schema.Struct({
  protocol: Schema.String,
  address: Schema.String,
  port: Schema.Int,
  process: Schema.NullOr(Schema.String),
});

export type Port = typeof Port.Type;

/** What the package manager has to install, and when it last looked, as an ISO time. */
export const Updates = Schema.Struct({
  pending: Count,
  security: Count,
  rebootRequired: Schema.Boolean,
  checkedAt: Schema.String,
});

export type Updates = typeof Updates.Type;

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
 * Who made the machine and what it is, as its firmware says, or null where it does not. On a cloud
 * machine these name the provider, such as `DigitalOcean` and `Droplet`, as the firmware writes them.
 */
export const Hardware = Schema.Struct({
  vendor: Schema.NullOr(Schema.String),
  product: Schema.NullOr(Schema.String),
});

export type Hardware = typeof Hardware.Type;

/**
 * What a machine holds beyond its report: every disk, its swap, its processes, its system services,
 * its listening ports and its pending updates. `root` is whether the agent that read it runs as uid
 * 0, since one that does not sees less. `swap` is null on a machine with none, and `updates` null
 * where the agent could not tell. `ops` names the ops its daemon.json lets a hub ask root to do, as
 * any string, so a hub older than an op still keeps the rest; an agent before them sends none. `os`
 * is absent where the agent could not read it, and `hardware` where the firmware says nothing, as
 * from an agent before them. `projects` and `databases` are the ones devboxd runs, each absent from
 * one before them. `unread` names what the agent could not read this time, as any string, and is
 * absent where it read all of it: one of `disks`, `processes`, `services` and `ports`, whose list is
 * then empty and says nothing, or `reboot`, whether the machine needs one.
 */
export const Inventory = Schema.Struct({
  root: Schema.Boolean,
  disks: Schema.Array(Disk),
  swap: Schema.NullOr(Used),
  processes: Schema.Array(Process),
  services: Schema.Array(Service),
  ports: Schema.Array(Port),
  updates: Schema.NullOr(Updates),
  ops: Schema.optionalKey(Schema.Array(Schema.String)),
  os: Schema.optionalKey(Os),
  hardware: Schema.optionalKey(Hardware),
  projects: Schema.optionalKey(Schema.Array(Project)),
  databases: Schema.optionalKey(Schema.Array(Database)),
  unread: Schema.optionalKey(Schema.Array(Schema.String)),
});

export type Inventory = typeof Inventory.Type;

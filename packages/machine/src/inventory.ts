import { Schema } from "effect";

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

/**
 * A systemd unit of the machine's own, as systemd tells it. `active` and `sub` are any string on the
 * wire, for the reason `AppStatus` gives. `since` is when it entered its active state, as an ISO
 * time, or null where systemd does not say.
 */
export const Service = Schema.Struct({
  unit: Schema.String,
  description: Schema.String,
  active: Schema.String,
  sub: Schema.String,
  since: Schema.NullOr(Schema.String),
  restarts: Schema.Number,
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
 * What a machine holds beyond its report: every disk, its swap, its processes, its system services,
 * its listening ports and its pending updates. `root` is whether the agent that read it runs as uid
 * 0, since one that does not sees less. `swap` is null on a machine with none, and `updates` null
 * where the agent could not tell. `ops` names the ops its daemon.json lets a hub ask root to do, as
 * any string, so a hub older than an op still keeps the rest; an agent before them sends none.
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
});

export type Inventory = typeof Inventory.Type;

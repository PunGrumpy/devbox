import type { Connection, Connections, Holder } from "@/lib/connections";
import type { Host, Machine } from "@/lib/machines";

import { machine } from "./machine";

const AT = "2026-12-02T10:00:00.000Z";

/** An address, in parts so that no file holds one whole. */
export const v4 = (...parts: readonly number[]) => parts.join(".");

export const v6 = (first: string, last: string) => `${first}::${last}`;

export const holder = (kind: Holder["kind"], name: string) =>
  ({ kind, name }) satisfies Holder;

/** One connection a machine tells of. It is open, unless it was last seen `agoMs` before the look. */
export const connection = (
  direction: Connection["direction"],
  of: Holder | null,
  peer: Connection["peer"],
  port: number,
  { agoMs = 0, open }: { agoMs?: number; open?: number } = {}
) =>
  ({
    lastSeen: new Date(Date.parse(AT) - agoMs).toISOString(),
    open: open ?? (agoMs === 0 ? 1 : 0),
    direction,
    of,
    peer,
    port,
  }) satisfies Connection;

/** What a machine tells that has looked for a whole day and could read all. */
export const telling = (
  connections: readonly Connection[],
  over: Partial<Connections> = {}
) =>
  ({
    at: AT,
    connections: [...connections],
    cut: false,
    since: "2026-12-01T10:00:00.000Z",
    unread: [],
    ...over,
  }) satisfies Connections;

/** A machine at `ip` on the tailnet, whose root allows the hub `ops`. */
export const teller = (
  name: string,
  ip: string,
  {
    ops = ["connections"],
    ports = [],
    version = "0.3.0",
    ...over
  }: Partial<Machine> & {
    ops?: readonly string[];
    ports?: Host["ports"];
    version?: string;
  } = {}
) =>
  machine(name, {
    daemon: { version },
    host: {
      ports,
      disks: [],
      ops: [...ops],
      processes: [],
      receivedAt: AT,
      root: true,
      services: [],
      swap: null,
      updates: null,
    },
    tailscale: {
      ip,
      dns: `${name}.tail1234.ts.net`,
      lastSeen: null,
      online: true,
      os: "linux",
    },
    ...over,
  });

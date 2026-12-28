import { Schema } from "effect";

const Count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/**
 * Who holds one end of a connection on a machine. `proxy` is the container devbox runs on ports 80
 * and 443, `service` a systemd service, and `process` one that is in none of the others, by the name
 * it gave itself, so a process can be named after anything.
 */
export const Holder = Schema.Struct({
  kind: Schema.Literals(["project", "database", "proxy", "service", "process"]),
  name: Schema.String,
});

export type Holder = typeof Holder.Type;

/**
 * The other end of a connection: an address, without its port. `here` is a holder on the same machine.
 * `visitors` is how many different addresses came in at devbox's proxy at the last look that saw any,
 * since a visitor's own address never leaves the machine.
 */
export const Peer = Schema.Union([
  Schema.Struct({ address: Schema.String }),
  Schema.Struct({ here: Holder }),
  Schema.Struct({ visitors: Count }),
]);

export type Peer = typeof Peer.Type;

/**
 * All TCP connections between one holder and one other end at one port. `port` is the one that
 * listens: the holder's for `in`, the other end's for `out`. `of` is null where the machine cannot
 * see who holds them. `open` is how many were open at the last look, and `lastSeen` the last look
 * that saw one, as an ISO time. A connection between two holders on one machine is told once, as the
 * `out` of the one that connected.
 */
export const Connection = Schema.Struct({
  direction: Schema.Literals(["in", "out"]),
  of: Schema.NullOr(Holder),
  peer: Peer,
  port: Schema.Int,
  open: Count,
  lastSeen: Schema.String,
});

export type Connection = typeof Connection.Type;

/**
 * What a machine talked to since `since`, at most a day before the last look, `at`. Those open now
 * come first, then the newest. `cut` says some were left out, for the space they take. `unread`
 * names what the last look could not read, as any string: `machine`, the machine's own connections,
 * `containers`, those of at least one container, or `docker`, which container is whose.
 */
export const Connections = Schema.Struct({
  since: Schema.String,
  at: Schema.String,
  connections: Schema.Array(Connection),
  cut: Schema.Boolean,
  unread: Schema.Array(Schema.String),
});

export type Connections = typeof Connections.Type;

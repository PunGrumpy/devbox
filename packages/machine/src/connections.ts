import { Option, Predicate, Schema } from "effect";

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
 * `visitors` is how many different addresses came in at port 80 or 443, or from the internet at a
 * container, at the last look that saw any, since a visitor's own address never leaves the machine.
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
 * What a machine talked to since `since`, which is at most a day ago. `at` is its last look. Those
 * open then come first, then the newest. `cut` says some were left out, for the space they take.
 * `unread` names what that look could not read, as any string: `machine`, the machine's own
 * connections, `containers`, those of at least one container, or `docker`, which container is whose.
 */
export const Connections = Schema.Struct({
  since: Schema.String,
  at: Schema.String,
  connections: Schema.Array(Connection),
  cut: Schema.Boolean,
  unread: Schema.Array(Schema.String),
});

export type Connections = typeof Connections.Type;

/** What devboxd answers, with 503, before it has once looked at its connections. */
export const NOT_LOOKED = "devboxd has not looked at its connections yet";

const HolderNumber = Count;

const SentPeer = Schema.Union([
  Schema.String,
  Count,
  Schema.Tuple([HolderNumber]),
]);

/**
 * `Connections` as a machine sends them, in a quarter of the bytes, since an answer has to fit in one
 * frame. Each holder is in `holders` once and named by its place there. A connection is its direction,
 * its holder, its other end, its port, how many are open and how many seconds before `at` it was last
 * seen. An address is a string, visitors a number, and a holder on the same machine its place in a list.
 */
export const SentConnections = Schema.Struct({
  since: Schema.String,
  at: Schema.String,
  cut: Schema.Boolean,
  unread: Schema.Array(Schema.String),
  holders: Schema.Array(Schema.NullOr(Holder)),
  connections: Schema.Array(
    Schema.Tuple([
      Connection.fields.direction,
      HolderNumber,
      SentPeer,
      Schema.Int,
      Count,
      Count,
    ])
  ),
});

export type SentConnections = typeof SentConnections.Type;

const SECOND_MS = 1000;

const keyOf = (holder: Holder | null) =>
  holder === null ? "" : `${holder.kind} ${holder.name}`;

/** `told` as a machine sends it. */
export const packed = ({ connections, ...told }: Connections) => {
  const holders = new Map<string, Holder | null>();
  const numbers = new Map<string, number>();

  const numberOf = (holder: Holder | null) => {
    const key = keyOf(holder);
    const number = numbers.get(key) ?? numbers.size;
    numbers.set(key, number);
    holders.set(key, holder);

    return number;
  };

  const sentPeer = (peer: Peer) => {
    if ("address" in peer) {
      return peer.address;
    }

    return "here" in peer ? ([numberOf(peer.here)] as const) : peer.visitors;
  };

  const at = Date.parse(told.at);

  const sent = connections.map(
    ({ direction, lastSeen, of, open, peer, port }) =>
      [
        direction,
        numberOf(of),
        sentPeer(peer),
        port,
        open,
        Math.max(0, Math.round((at - Date.parse(lastSeen)) / SECOND_MS)),
      ] as const
  );

  return {
    ...told,
    holders: [...holders.values()],
    connections: sent,
  } satisfies SentConnections;
};

const peerIn = (
  sent: typeof SentPeer.Type,
  holders: readonly (Holder | null)[]
) => {
  if (Predicate.isString(sent)) {
    return { address: sent } satisfies Peer;
  }

  if (Predicate.isNumber(sent)) {
    return { visitors: sent } satisfies Peer;
  }

  const here = holders[sent[0]] ?? null;

  return here === null ? null : ({ here } satisfies Peer);
};

/** What `packed` was given, or none where a connection names a holder that is not there. */
export const unpacked = ({
  connections,
  holders,
  ...told
}: SentConnections) => {
  const at = Date.parse(told.at);

  const read = connections.flatMap(
    ([direction, number, sent, port, open, ago]) => {
      const of = holders[number];
      const peer = peerIn(sent, holders);
      const seen = new Date(at - ago * SECOND_MS);

      return of === undefined || peer === null || Number.isNaN(seen.getTime())
        ? []
        : [
            {
              direction,
              of,
              peer,
              port,
              open,
              lastSeen: seen.toISOString(),
            } satisfies Connection,
          ];
    }
  );

  return read.length === connections.length
    ? Option.some({ ...told, connections: read } satisfies Connections)
    : Option.none<Connections>();
};

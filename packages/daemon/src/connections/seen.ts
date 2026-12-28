import type { Holder } from "@devbox/machine/connections.ts";

import { VISITOR_PORTS } from "../deploy/files.ts";
import { keyOf } from "./memory.ts";
import type { Seen } from "./memory.ts";
import { isLoopback, isPublic } from "./sockets.ts";
import type { End } from "./sockets.ts";

const DOCKER_SERVICES: ReadonlySet<string> = new Set([
  "docker.service",
  "snap.docker.dockerd.service",
]);

const SITE_PORTS: ReadonlySet<number> = new Set([
  VISITOR_PORTS.http,
  VISITOR_PORTS.https,
]);

/** Whether `end` is at a port sites are served on, where whoever comes in is a visitor. */
export const isAtSite = ({ port }: End) => SITE_PORTS.has(port);

/** Whether `of` is docker itself, which relays to a container what comes in at the machine. */
export const isDockers = ({ kind, name }: Holder) =>
  kind === "service" && DOCKER_SERVICES.has(name);

/** One end of a connection here, with who holds it and which way it went. */
export interface Held {
  /** The network namespace it is in. */
  readonly namespace: string;
  readonly of: Holder | null;
  readonly local: End;
  readonly remote: End;
  readonly isIn: boolean;
  /** Whether it is at a container, or at docker's relay to one. */
  readonly isContainer: boolean;
}

type Told = Omit<Seen, "open">;

const endKey = (namespace: string, { address, port }: End) =>
  isLoopback(address)
    ? `${namespace} ${address} ${port}`
    : `${address} ${port}`;

const isNamed = (of: Holder | null): of is Holder =>
  of !== null && of.kind !== "process";

const isSame = (a: Holder, b: Holder) => a.kind === b.kind && a.name === b.name;

const isVisitor = ({ isContainer, local, remote }: Held) =>
  isAtSite(local) || (isContainer && isPublic(remote.address));

const between = (caller: Holder | null, of: Holder | null, port: number) => {
  const areTwo = isNamed(caller) && isNamed(of) && !isSame(caller, of);

  return areTwo && !isDockers(caller)
    ? ({
        port,
        direction: "out",
        of: caller,
        peer: { here: of },
      } satisfies Told)
    : null;
};

/**
 * The addresses of this machine and of what devbox runs on it, each with whose container it is, or
 * null where it is not one holder's alone.
 */
export type Own = ReadonlyMap<string, Holder | null>;

interface Ends {
  readonly callers: ReadonlyMap<string, Holder | null>;
  readonly answered: ReadonlySet<string>;
  readonly own: Own;
}

const endsOf = (held: readonly Held[], own: Own) => {
  const callers = new Map<string, Holder | null>();
  const answered = new Set<string>();

  for (const { isIn, local, namespace, of, remote } of held) {
    if (isIn) {
      answered.add(endKey(namespace, remote));
    } else {
      callers.set(endKey(namespace, local), of);
    }
  }

  return {
    answered,
    callers,
    own,
  } satisfies Ends;
};

const isHere = (address: string, own: Own) =>
  isLoopback(address) || own.has(address);

const outOf = (
  { local, namespace, of, remote }: Held,
  { answered, own }: Ends
) => {
  if (answered.has(endKey(namespace, local))) {
    return null;
  }

  return isHere(remote.address, own)
    ? between(of, own.get(remote.address) ?? null, remote.port)
    : ({
        of,
        direction: "out",
        peer: { address: remote.address },
        port: remote.port,
      } satisfies Told);
};

const inOf = (held: Held, { callers, own }: Ends) => {
  const { local, namespace, of, remote } = held;
  const caller = callers.get(endKey(namespace, remote));

  if (caller !== undefined) {
    return between(caller, of, local.port);
  }

  return isHere(remote.address, own)
    ? between(own.get(remote.address) ?? null, of, local.port)
    : ({
        of,
        direction: "in",
        peer: isVisitor(held) ? { visitors: 0 } : { address: remote.address },
        port: local.port,
      } satisfies Told);
};

interface Counted {
  readonly told: Told;
  readonly from: Set<string>;
  open: number;
}

/**
 * One entry for each direction, holder, other end and port among `held`, every connection a look read.
 * A connection with both ends here is told once, as the `out` of the end that connected, and only
 * where it joins two of devbox's or systemd's that are not the same. The relays docker runs between
 * the two ends of one connection tell nothing.
 *
 * Whoever comes in at port 80 or 443 is a visitor, and so is whoever comes in at a container from a
 * public address, at any port, since docker may have moved it. A visitor is counted, whoever holds the
 * socket, and their address goes no further than this. A connection whose other end was not read, but is at an address in `own`, is told
 * as between the two where that address is one holder's, and is otherwise left out.
 */
export const seenIn = (held: readonly Held[], own: Own) => {
  const ends = endsOf(held, own);
  const counts = new Map<string, Counted>();

  for (const each of held) {
    const told = each.isIn ? inOf(each, ends) : outOf(each, ends);

    if (told !== null) {
      const key = keyOf(told);

      const counted = counts.get(key) ?? {
        told,
        from: new Set<string>(),
        open: 0,
      };

      counted.open += 1;
      counted.from.add(each.remote.address);
      counts.set(key, counted);
    }
  }

  return [...counts.values()].map(
    ({ from, open, told }) =>
      ({
        ...told,
        open,
        peer: "visitors" in told.peer ? { visitors: from.size } : told.peer,
      }) satisfies Seen
  );
};

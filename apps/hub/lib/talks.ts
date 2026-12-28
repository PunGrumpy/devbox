import type { Connection, Connections, Holder } from "@/lib/connections";
import type { Machine } from "@/lib/machines";
import { idOf } from "@/lib/topology";
import type { ThingName } from "@/lib/topology";

/** Where an address stands that no machine on the hub has. */
export type Outside = "internet" | "private";

/**
 * One end of a talk. On a machine of the hub it is whoever may hold it there: none where nobody
 * could tell, and more than one where they share the port. An address and a number of visitors
 * belong to no machine.
 */
export type End =
  | {
      readonly holders: readonly Holder[];
      readonly kind: "machine";
      readonly machine: string;
    }
  | {
      readonly address: string;
      readonly kind: "address";
      readonly where: Outside;
    }
  | { readonly count: number; readonly kind: "visitors" };

/**
 * One end connected to a port of another. It says that the two talked and never that the one needs
 * the other, so it is no `Line` of the graph and `walk` cannot follow it.
 */
export interface Talk {
  /** How long before its machine's last look it was last seen, which is 0 while it is open. */
  readonly agoMs: number;
  readonly from: End;
  /** Stays the same when the machine at the other end tells of it too. */
  readonly id: string;
  /** How many connections were open at the last look. */
  readonly open: number;
  readonly port: number;
  /** The end that listens. */
  readonly to: End;
}

const V4 = /^(?<one>\d{1,3})\.(?<two>\d{1,3})\.\d{1,3}\.\d{1,3}$/u;

// WARNING: these are the addresses packages/daemon/src/connections/sockets.ts holds for not public.
const V4_PRIVATE = [
  { first: 10, from: 0, to: 255 },
  { first: 100, from: 64, to: 127 },
  { first: 127, from: 0, to: 255 },
  { first: 169, from: 254, to: 254 },
  { first: 172, from: 16, to: 31 },
  { first: 192, from: 168, to: 168 },
] as const;

const V6_PRIVATE = /^(?:f[cd][\da-f]{2}|fe[89ab][\da-f]):|^::1$/iu;

/** Whether `address` may be anybody's on the internet, or is one of a private network. */
export const whereIs = (address: string) => {
  const v4 = V4.exec(address)?.groups;

  if (v4 === undefined) {
    return (
      V6_PRIVATE.test(address) ? "private" : "internet"
    ) satisfies Outside;
  }

  const [one, two] = [Number(v4.one), Number(v4.two)];

  const isPrivate = V4_PRIVATE.some(
    ({ first, from, to }) => first === one && from <= two && two <= to
  );

  return (isPrivate ? "private" : "internet") satisfies Outside;
};

/** What names on the map whoever holds an end, or null for the proxy, which the map does not have. */
export const nameOfHolder = (machine: string, { kind, name }: Holder) =>
  kind === "proxy"
    ? null
    : ({
        kind: kind === "process" ? "service" : kind,
        machine,
        name,
      } satisfies ThingName);

/** The things of the map that may hold `end`, by id. */
export const thingsAt = (end: End) =>
  end.kind === "machine"
    ? end.holders.flatMap((holder) => {
        const name = nameOfHolder(end.machine, holder);

        return name === null ? [] : [idOf(name)];
      })
    : [];

const holderKey = ({ kind, name }: Holder) => `${kind} ${name}`;

const endKey = (end: End) => {
  if (end.kind === "machine") {
    return [end.kind, end.machine, ...end.holders.map(holderKey)];
  }

  return end.kind === "address" ? [end.kind, end.address] : [end.kind];
};

const talk = (
  from: End,
  to: End,
  { agoMs, open, port }: Pick<Talk, "agoMs" | "open" | "port">
) =>
  ({
    id: JSON.stringify([endKey(from), endKey(to), port]),
    agoMs,
    from,
    open,
    port,
    to,
  }) satisfies Talk;

/** By the address each machine has on the tailnet, its name. */
export type Tailnet = ReadonlyMap<string, string>;

/** The machines the hub knows by their address on the tailnet, as text that stays while they do. */
export const tailnetText = (machines: readonly Machine[]) =>
  machines
    .flatMap(({ name, tailscale }) =>
      tailscale === null ? [] : [`${tailscale.ip} ${name}`]
    )
    .toSorted()
    .join("\n");

const tailnetIn = (text: string) =>
  new Map(
    text.split("\n").flatMap((line) => {
      const at = line.indexOf(" ");

      return at === -1 ? [] : [[line.slice(0, at), line.slice(at + 1)]];
    })
  ) satisfies Tailnet;

const holds = (machine: string, holder: Holder | null) =>
  ({
    holders: holder === null ? [] : [holder],
    kind: "machine",
    machine,
  }) satisfies End;

const peerEnd = (
  peer: Connection["peer"],
  machine: string,
  tailnet: Tailnet
) => {
  if ("here" in peer) {
    return holds(machine, peer.here);
  }

  if ("visitors" in peer) {
    return { count: peer.visitors, kind: "visitors" } satisfies End;
  }

  const { address } = peer;
  const named = tailnet.get(address);

  return named === undefined
    ? ({ address, kind: "address", where: whereIs(address) } satisfies End)
    : holds(named, null);
};

const toldBy = (
  machine: string,
  { at, connections }: Connections,
  tailnet: Tailnet
) => {
  const last = Date.parse(at);

  return connections.map(({ direction, lastSeen, of, open, peer, port }) => {
    const own = holds(machine, of);
    const other = peerEnd(peer, machine, tailnet);
    const agoMs = open > 0 ? 0 : Math.max(0, last - Date.parse(lastSeen));

    return direction === "out"
      ? talk(own, other, { agoMs, open, port })
      : talk(other, own, { agoMs, open, port });
  });
};

const machineAt = (end: End) => (end.kind === "machine" ? end.machine : null);

const pairKey = ({ from, port, to }: Talk) => {
  const [a, b] = [machineAt(from), machineAt(to)];

  return a === null || b === null || a === b
    ? null
    : JSON.stringify([a, b, port]);
};

const takersIn = (talks: readonly Talk[]) =>
  [
    ...new Map(
      talks.flatMap(({ to }) =>
        to.kind === "machine"
          ? to.holders.map((holder) => [holderKey(holder), holder] as const)
          : []
      )
    ),
  ]
    .toSorted(([a], [b]) => (a < b ? -1 : 1))
    .map(([, holder]) => holder);

interface Sides {
  readonly ins: readonly Talk[];
  readonly outs: readonly Talk[];
}

const once = ({ ins, outs }: Sides) => {
  if (ins.length === 0 || outs.length === 0) {
    return [...outs, ...ins];
  }

  const holders = takersIn(ins);
  const inOpen = ins.reduce((sum, { open }) => sum + open, 0);
  const inAgo = Math.min(...ins.map(({ agoMs }) => agoMs));

  return outs.map((out) => {
    const { agoMs, open, to } = out;

    const seen =
      outs.length === 1
        ? { agoMs: Math.min(agoMs, inAgo), open: Math.max(open, inOpen) }
        : { agoMs, open };

    return {
      ...out,
      ...seen,
      to: to.kind === "machine" ? { ...to, holders } : to,
    } satisfies Talk;
  });
};

/**
 * All that `told` says, each talk once. Where the machines at both ends tell of a port, the one that
 * connected says who did, and the one that listens says who took it. Which of several took which is
 * not known, so then each of them stands at that end.
 */
export const talksOf = (
  told: ReadonlyMap<string, Connections>,
  tailnetSaid: string
) => {
  const tailnet = tailnetIn(tailnetSaid);
  const pairs = new Map<string, { ins: Talk[]; outs: Talk[] }>();
  const talks: Talk[] = [];

  for (const [machine, said] of told) {
    for (const each of toldBy(machine, said, tailnet)) {
      const key = pairKey(each);

      if (key === null) {
        talks.push(each);
      } else {
        const pair = pairs.get(key) ?? { ins: [], outs: [] };

        (machineAt(each.from) === machine ? pair.outs : pair.ins).push(each);
        pairs.set(key, pair);
      }
    }
  }

  const all = [...talks, ...[...pairs.values()].flatMap(once)];

  return [...new Map(all.map((each) => [each.id, each])).values()];
};

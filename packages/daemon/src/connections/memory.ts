import { packed } from "@devbox/machine/connections.ts";
import type {
  Connection,
  Connections,
  Holder,
  Peer,
} from "@devbox/machine/connections.ts";
import type { Moment } from "@devbox/machine/signed.ts";

import { inFrame, MAX_LOG_BYTES } from "../fit.ts";

/** How long devboxd remembers a connection it no longer sees. */
export const REMEMBERED_MS = 24 * 60 * 60_000;

/** The most connections devboxd remembers, which is more than an answer has room for. */
export const MOST_REMEMBERED = 500;

/** The connections of one holder with one other end at one port, as a look saw them. */
export type Seen = Omit<Connection, "lastSeen">;

/** What one look found. */
export interface Look {
  readonly seen: readonly Seen[];
  /** Whether there were more sockets than one look reads. */
  readonly cut: boolean;
  readonly unread: readonly string[];
}

interface Entry extends Seen {
  readonly key: string;
  readonly firstAt: number;
  readonly lastAt: number;
}

/**
 * What devboxd remembers of its looks, from the first at `since` to the last at `at`, in ms of the
 * clock nobody sets. `cutAt` is when a look last read only a part.
 */
export interface Memory {
  readonly since: number;
  readonly at: number;
  readonly cutAt: number | null;
  readonly unread: readonly string[];
  readonly entries: readonly Entry[];
}

const holderKey = (of: Holder | null) =>
  of === null ? "" : `${of.kind} ${of.name}`;

const peerKey = (peer: Peer) => {
  if ("address" in peer) {
    return peer.address;
  }

  return "here" in peer ? `here ${holderKey(peer.here)}` : "visitors";
};

/** What tells one entry from another: all but how many there are and when. */
export const keyOf = ({
  direction,
  of,
  peer,
  port,
}: Pick<Seen, "direction" | "of" | "peer" | "port">) =>
  JSON.stringify([direction, holderKey(of), peerKey(peer), port]);

const isRecent = (now: number) => (at: number) => now - at <= REMEMBERED_MS;

const inOrder = (entries: readonly Entry[]) => {
  const taken = new Map<string, number>();

  return entries
    .toSorted(
      (a, b) =>
        Number(b.open > 0) - Number(a.open > 0) ||
        b.lastAt - a.lastAt ||
        Number("here" in b.peer) - Number("here" in a.peer) ||
        a.firstAt - b.firstAt
    )
    .map((entry) => {
      const holder = `${entry.open > 0} ${entry.lastAt} ${holderKey(entry.of)}`;
      const turn = taken.get(holder) ?? 0;
      taken.set(holder, turn + 1);

      return { entry, turn };
    })
    .toSorted(
      (a, b) =>
        Number(b.entry.open > 0) - Number(a.entry.open > 0) ||
        b.entry.lastAt - a.entry.lastAt ||
        a.turn - b.turn
    )
    .map(({ entry }) => entry);
};

/**
 * `memory`, null before the first look, with what a look at `now` found. Over `MOST_REMEMBERED` it
 * keeps those open now, then the newest. Of those as new as each other, each holder has its first kept
 * before any has its second, and its links inside the machine come first, so one that opens thousands
 * hides neither another's nor those.
 */
export const remembering = (
  memory: Memory | null,
  { cut, seen, unread }: Look,
  now: number
) => {
  const isKept = isRecent(now);
  const before = new Map(memory?.entries.map((entry) => [entry.key, entry]));
  const entries = new Map<string, Entry>();

  for (const [key, entry] of before) {
    if (isKept(entry.lastAt)) {
      entries.set(key, { ...entry, open: 0 });
    }
  }

  for (const each of seen) {
    const key = keyOf(each);

    entries.set(key, {
      ...each,
      key,
      firstAt: before.get(key)?.firstAt ?? now,
      lastAt: now,
    });
  }

  const ordered = inOrder([...entries.values()]);

  return {
    unread,
    since: memory?.since ?? now,
    at: now,
    cutAt: cut ? now : (memory?.cutAt ?? null),
    entries: ordered.slice(0, MOST_REMEMBERED),
  } satisfies Memory;
};

const fits = (told: Connections) =>
  inFrame(JSON.stringify(packed(told))) <= MAX_LOG_BYTES;

const cutTo = (told: Connections, most: number) =>
  ({
    ...told,
    cut: told.cut || most < told.connections.length,
    connections: told.connections.slice(0, most),
  }) satisfies Connections;

const fittedIn = (told: Connections) => {
  let fitting = 0;
  let over = told.connections.length + 1;

  while (over - fitting > 1) {
    const middle = Math.floor((fitting + over) / 2);

    if (fits(cutTo(told, middle))) {
      fitting = middle;
    } else {
      over = middle;
    }
  }

  return cutTo(told, fitting);
};

/**
 * What `memory` holds of the last day at `now`, as much of it as one answer has room for. Every time
 * is how long ago it was on the clock nobody sets, counted back from the one people do, so no step of
 * that clock makes a connection older or newer than it is.
 */
export const toldOf = (memory: Memory, now: Moment) => {
  const isKept = isRecent(now.steady);

  const isoOf = (steady: number) =>
    new Date(now.wall - (now.steady - steady)).toISOString();

  const kept = memory.entries.filter(({ lastAt }) => isKept(lastAt));
  const wasCut = memory.cutAt !== null && isKept(memory.cutAt);

  return fittedIn({
    since: isoOf(Math.max(memory.since, now.steady - REMEMBERED_MS)),
    at: isoOf(memory.at),
    cut: wasCut || kept.length === MOST_REMEMBERED,
    unread: memory.unread,
    connections: kept.map(
      ({ direction, lastAt, of, open, peer, port }) =>
        ({
          direction,
          of,
          peer,
          port,
          open,
          lastSeen: isoOf(lastAt),
        }) satisfies Connection
    ),
  });
};

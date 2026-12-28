import { TELLS_SINCE } from "@/lib/connections";
import type { Connections, Holder, Untold } from "@/lib/connections";
import { countText, listed } from "@/lib/count";
import { countWords, withheldSentence } from "@/lib/host";
import { span } from "@/lib/machines";
import { thingsAt } from "@/lib/talks";
import type { End, Outside, Talk } from "@/lib/talks";

const collator = new Intl.Collator("en", { numeric: true });

/** What the page calls whoever holds an end. A process has the name it gave itself. */
export const holderText = ({ kind, name }: Holder) => {
  if (kind === "proxy") {
    return "devbox's proxy";
  }

  return kind === "service" ? name.replace(/\.service$/u, "") : name;
};

export const OUTSIDE_LABEL = {
  internet: "Internet",
  private: "Private network",
} satisfies Record<Outside, string>;

/** One talk as the thing or the machine it is about sees it. */
export interface TalkRow {
  readonly agoMs: number;
  readonly id: string;
  readonly open: number;
  readonly other: End;
  /** Who it is on this side, where it is about a whole machine. */
  readonly own: readonly Holder[];
  readonly port: number;
  /** `out` where this side connected, `in` where the other did, `within` where both are on it. */
  readonly way: "in" | "out" | "within";
}

const isOwn = (end: End, machine: string, id: string | null) =>
  end.kind === "machine" &&
  end.machine === machine &&
  (id === null || thingsAt(end).includes(id));

const holdersOf = (end: End) => (end.kind === "machine" ? end.holders : []);

const nameOfEnd = (end: End) => {
  if (end.kind === "machine") {
    return end.machine;
  }

  return end.kind === "address" ? end.address : "";
};

const wayOf = (isFrom: boolean, isTo: boolean) => {
  if (isFrom && isTo) {
    return "within" as const;
  }

  return isFrom ? ("out" as const) : ("in" as const);
};

/**
 * Every talk of `machine`, or of the one thing `id` on it, by the other end's name and then by port.
 * The order goes by nothing that a later answer changes, so what is there stays where it is.
 */
export const rowsOf = (
  talks: readonly Talk[],
  machine: string,
  id: string | null
) =>
  talks
    .flatMap((talk) => {
      const isFrom = isOwn(talk.from, machine, id);
      const isTo = isOwn(talk.to, machine, id);

      return isFrom || isTo
        ? [
            {
              agoMs: talk.agoMs,
              id: talk.id,
              open: talk.open,
              other: isFrom ? talk.to : talk.from,
              own: holdersOf(isFrom ? talk.from : talk.to),
              port: talk.port,
              way: wayOf(isFrom, isTo),
            } satisfies TalkRow,
          ]
        : [];
    })
    .toSorted(
      (a, b) =>
        collator.compare(nameOfEnd(a.other), nameOfEnd(b.other)) ||
        a.port - b.port ||
        collator.compare(a.id, b.id)
    );

const KINDS = ["machine", "itself", "private", "internet", "visitors"] as const;

/** All that one machine has to do with one other end, or with one kind of address. */
export interface TalkGroup {
  /** How many addresses it is, where it is of those. */
  readonly addresses: number | null;
  readonly isOpen: boolean;
  readonly key: string;
  readonly kind: (typeof KINDS)[number];
  readonly label: string;
  readonly rows: readonly TalkRow[];
}

const groupKey = (machine: string, { other, port, way }: TalkRow) => {
  if (other.kind === "address") {
    return other.where;
  }

  if (other.kind === "visitors") {
    return `visitors ${port}`;
  }

  return way === "within" || other.machine === machine
    ? "itself"
    : `machine ${other.machine}`;
};

const visitorsText = (rows: readonly TalkRow[]) => {
  const [first] = rows;

  return rows.length === 1 && first?.other.kind === "visitors"
    ? countWords(first.other.count, "visitor")
    : "Visitors";
};

const addressesIn = (rows: readonly TalkRow[]) =>
  new Set(
    rows.flatMap(({ other }) =>
      other.kind === "address" ? [other.address] : []
    )
  ).size;

const groupOf = (key: string, rows: readonly TalkRow[]) => {
  const kind = KINDS.find((each) => key.startsWith(each)) ?? "machine";

  const label = {
    internet: OUTSIDE_LABEL.internet,
    itself: "Itself",
    machine: key.slice("machine ".length),
    private: OUTSIDE_LABEL.private,
    visitors: visitorsText(rows),
  }[kind];

  return {
    addresses: kind in OUTSIDE_LABEL ? addressesIn(rows) : null,
    isOpen: rows.some(({ open }) => open > 0),
    key,
    kind,
    label,
    rows,
  } satisfies TalkGroup;
};

/** What `rows` are with, in one order: machines by name, `machine` itself, and then the outside. */
export const groupsOf = (machine: string, rows: readonly TalkRow[]) =>
  [...Map.groupBy(rows, (row) => groupKey(machine, row))]
    .map(([key, own]) => groupOf(key, own))
    .toSorted(
      (a, b) =>
        KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) ||
        collator.compare(a.label, b.label)
    );

/** The ports of `rows` that go one way, each once, from the lowest. */
export const portsOf = (rows: readonly TalkRow[], isIn: boolean) =>
  [
    ...new Set(
      rows.flatMap(({ port, way }) => ((way === "in") === isIn ? [port] : []))
    ),
  ].toSorted((a, b) => a - b);

const HOUR_MS = 60 * 60 * 1000;
const NEAR_A_DAY_MS = 23 * HOUR_MS;

const UNREAD = new Map([
  ["containers", "the connections of some containers"],
  ["docker", "which container is whose"],
  ["machine", "its own connections"],
]);

/** What `name` could not tell, or null, so that what is missing is not taken for none. */
export const gapsOf = (
  name: string,
  {
    at,
    cut,
    since,
    unread,
  }: Pick<Connections, "at" | "cut" | "since" | "unread">
) => {
  const lookedMs = Date.parse(at) - Date.parse(since);

  const parts = new Set(
    unread.map((part) => UNREAD.get(part) ?? "all of them")
  );

  const gaps = [
    ...(lookedMs < NEAR_A_DAY_MS
      ? [`began to look ${span(lookedMs)} ago and knows of none before`]
      : []),
    ...(cut ? ["left some out for the space they take"] : []),
    ...(parts.size === 0 ? [] : [`could not read ${listed([...parts])}`]),
  ];

  return gaps.length === 0 ? null : `${name} ${listed(gaps)}.`;
};

/** What the map says of `name` where it told of no connection. */
export const noneText = (
  name: string,
  { at, since, unread }: Pick<Connections, "at" | "since" | "unread">
) => {
  if (unread.includes("machine")) {
    return "It could not read its connections.";
  }

  const lookedMs = Date.parse(at) - Date.parse(since);

  return lookedMs < NEAR_A_DAY_MS
    ? `${name} has seen none since it began to look ${span(lookedMs)} ago.`
    : `${name} has seen none in the last day.`;
};

/** What a person reads who may not see what a machine talks to. */
export const OWNERS_ONLY = "An owner of this hub also sees what talks to what.";

const BRIEF = {
  "no-daemon": "It runs no devboxd as root.",
  "not-allowed": "It does not let the hub ask.",
  offline: "It is offline.",
  role: OWNERS_ONLY,
  silent: "It does not trust this hub yet.",
  untrusted: "It does not trust this hub's key.",
} satisfies Record<Exclude<Untold["why"], "too-old">, string>;

/** `untold` in a few words, for one line on the map after what stands there. */
export const untoldBrief = (untold: Untold) =>
  untold.why === "too-old"
    ? `It needs devboxd ${TELLS_SINCE} and runs ${untold.version}.`
    : BRIEF[untold.why];

/** Why the hub does not ask `name` what it talks to, and what root there does about an old devboxd. */
export const untoldSentence = (name: string, untold: Untold) =>
  untold.why === "too-old"
    ? `To tell what it talks to, ${name} needs devboxd ${TELLS_SINCE} or newer, and it runs ${untold.version}. Root on ${name} updates it with daemon.sh, and then allows connections with devboxd enroll.`
    : withheldSentence(name, untold);

/** When a talk was last seen, in the words that stand at its end. */
export const seenText = ({ agoMs, open }: Pick<Talk, "agoMs" | "open">) =>
  open > 0 ? `${countText(open)} open` : `${span(agoMs)} ago`;

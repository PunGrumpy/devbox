import type { Connections, Holder } from "@/lib/connections";
import type { Untold } from "@/lib/connections-untold";
import { countText, listed } from "@/lib/count";
import { withheldSentence } from "@/lib/host";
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

const OUTSIDE_LABEL = {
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

const OUTSIDES = ["private", "internet"] as const satisfies readonly Outside[];

/** The talks of one machine with every address of one kind. */
export interface TalkGroup {
  /** How many addresses it is. */
  readonly addresses: number;
  readonly label: string;
  readonly rows: readonly TalkRow[];
}

const addressesIn = (rows: readonly TalkRow[]) =>
  new Set(
    rows.flatMap(({ other }) =>
      other.kind === "address" ? [other.address] : []
    )
  ).size;

/** The talks of `rows` that are with an address, by its kind. */
export const groupsOf = (rows: readonly TalkRow[]) =>
  OUTSIDES.flatMap((outside) => {
    const own = rows.filter(
      ({ other }) => other.kind === "address" && other.where === outside
    );

    return own.length === 0
      ? []
      : [
          {
            addresses: addressesIn(own),
            label: OUTSIDE_LABEL[outside],
            rows: own,
          } satisfies TalkGroup,
        ];
  });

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

/** Why the hub does not ask `name` what it talks to, and what root there does about an old devboxd. */
export const untoldSentence = (name: string, untold: Untold) =>
  untold.why === "too-old"
    ? `devboxd ${untold.version} on ${name} cannot tell what it talks to, and a newer one can. Root on ${name} updates it, and then lets this hub ask.`
    : withheldSentence(name, untold);

/** When a talk was last seen, in the words that stand at its end. */
export const seenText = ({ agoMs, open }: Pick<Talk, "agoMs" | "open">) =>
  open > 0 ? `${countText(open)} open` : `${span(agoMs)} ago`;

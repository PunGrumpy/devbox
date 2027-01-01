import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { notesOf } from "@/lib/setups-folder";
import type { Note } from "@/lib/setups-folder";
import { skillOf, repoOf, skillRefOf } from "@/lib/skills";

import {
  accountOf,
  isSameThing,
  standingsOf,
  THING_KINDS,
} from "../../../packages/machine/src/setup";
import type {
  Answer,
  MachineHere,
  MachineStandings,
  Setup,
  SetupWait,
  Stand,
  Thing,
  ThingId,
  ThingKind,
} from "../../../packages/machine/src/setup";

/** The kinds of things a setup holds, in the order its page shows them. */
export const SHOWN_KINDS = [
  "account",
  "skill",
  "agent",
  "app",
  "tool",
] as const satisfies readonly ThingKind[];

/** What the page calls all things of a kind. */
export const KIND_TITLE = {
  account: "Agent accounts",
  agent: "Agents",
  app: "Apps",
  skill: "Skills",
  tool: "Tools",
} satisfies Record<ThingKind, string>;

const KIND_WORD = {
  account: "account",
  agent: "agent",
  app: "app",
  skill: "skill",
  tool: "tool",
} satisfies Record<ThingKind, string>;

const RECIPE: ReadonlyMap<string, string> = new Map(
  [...AGENTS, ...APPS, ...TOOLS].map(({ id, name }) => [id, name])
);

const lastOf = (repo: string) => repo.split("/")[1] ?? repo;

/**
 * What the page calls a thing. The hub's names of agents, apps and tools are its own, so those have
 * the ones the rest of the page uses, and a skill has its own name without its repo.
 */
export const calledOf = ({ id, kind, name }: Thing) => {
  if (kind === "account") {
    return name;
  }

  const ref = kind === "skill" ? skillRefOf(id) : null;

  return ref === null
    ? (RECIPE.get(id) ?? name)
    : (skillOf(ref) ?? lastOf(repoOf(ref)));
};

/** The whole repo of a skill, or null for what has none. */
export const repoIn = ({ id, kind }: ThingId) =>
  kind === "skill" ? (id.split("@")[0] ?? id) : null;

/** Whether a skill's ref stands for every skill of its repo. */
export const isWholeRepo = ({ id, kind }: ThingId) =>
  kind === "skill" && !id.includes("@");

/** What a skill's row says under its name: its whole repo, and that it is every skill of it. */
export const repoWords = (thing: ThingId) => {
  const repo = repoIn(thing);

  return repo !== null && isWholeRepo(thing) ? `${repo}, every skill` : repo;
};

/** What names a thing among others, whatever the case of its letters. */
export const thingKey = ({ id, kind }: ThingId) =>
  `${kind}/${id.toLowerCase()}`;

/** `names` as a sentence has them where they may be many: the names of one or two, and else how many. */
export const placeWords = (names: readonly string[]) =>
  names.length > 2 ? `${names.length} machines` : names.join(" and ");

const ROOM = 20;

/** `name` with its middle left out where it is long, since the ends tell two machines apart. */
export const shortName = (name: string) =>
  name.length > ROOM
    ? `${name.slice(0, 9).replace(/-$/u, "")}…${name.slice(-4)}`
    : name;

/** `placeWords` for one line of a row: a long name is short, and two that do not fit are a count. */
export const rowPlaces = (names: readonly string[]) => {
  const words = placeWords(names);

  if (words.length <= ROOM) {
    return words;
  }

  return names.length === 1
    ? names.map(shortName).join("")
    : `${names.length} machines`;
};

/** `things` by kind, in words: `11 accounts, 6 skills and 1 agent`. */
export const kindWords = (things: readonly ThingId[]) => {
  const words = SHOWN_KINDS.flatMap((kind) => {
    const count = things.filter((thing) => thing.kind === kind).length;

    return count === 0
      ? []
      : [`${count} ${KIND_WORD[kind]}${count === 1 ? "" : "s"}`];
  });

  return words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`;
};

/** Whether the hub gives nothing more of what somebody pressed for, before somebody presses again. */
export const standsStill = ({ state }: Pick<SetupWait, "state">) =>
  state === "stopped" || state === "needs-restart" || state === "no-owner";

/** How a thing stands on one machine that shares the setup. */
export interface Place {
  readonly machine: string;
  /** What it has of it that the others have not, where it is there. */
  readonly note?: Note | undefined;
  /** Null where the machine does not say. */
  readonly stand: Stand | null;
}

/** A thing of a setup, on every machine that shares it. */
export interface ThingRow {
  readonly key: string;
  readonly places: readonly Place[];
  readonly thing: Thing;
}

/** Something a machine has that the setup does not hold. */
export interface FoundRow {
  readonly key: string;
  readonly machine: string;
  readonly thing: Thing;
  /** Whether it was in the setup once. */
  readonly wasIn: boolean;
}

/** A setup as its page shows it, by one answer of `GET /api/machines`. */
export interface SetupView {
  /** What stays on some machines alone, by the word of a person. */
  readonly alone: readonly ThingRow[];
  readonly found: readonly FoundRow[];
  /** The list of the setup. */
  readonly rows: readonly ThingRow[];
  readonly standings: readonly MachineStandings[];
}

/** The list of a setup, without what was taken out of it. */
export const thingsIn = ({ things }: Pick<Setup, "things">) =>
  things.filter(({ state }) => state === "in");

const byKind = (a: { thing: ThingId }, b: { thing: ThingId }) =>
  THING_KINDS.indexOf(a.thing.kind) - THING_KINDS.indexOf(b.thing.kind);

const SIGNED_IN = { answer: "has", as: null, isOff: false } satisfies Stand;

const nobodySaw = () => false;

/**
 * The setup as its page shows it. `isSeen` says that this page saw somebody sign in to an account
 * that its machine has yet to report, by the machine and the account's id there.
 */
export const viewOf = (
  setup: Setup,
  machines: readonly MachineHere[],
  isSeen: (machine: string, account: string) => boolean = nobodySaw
) => {
  const standings = standingsOf(setup, machines).map(
    ({ machine, standings: all }) => ({
      machine,
      standings: all.map((each) =>
        each.stand?.answer === "sign-in" &&
        isSeen(machine, accountOf(each.thing.id).id)
          ? { ...each, stand: SIGNED_IN }
          : each
      ),
    })
  ) satisfies readonly MachineStandings[];

  const rows = new Map<string, ThingRow>();
  const alone = new Map<string, ThingRow>();
  const listed = new Set(thingsIn(setup).map(thingKey));

  for (const { machine, standings: all } of standings) {
    for (const { stand, thing } of all) {
      const key = thingKey(thing);
      const into = listed.has(key) ? rows : alone;

      if (stand?.answer !== "found") {
        const before = into.get(key);

        into.set(key, {
          key,
          places: [...(before?.places ?? []), { machine, stand }],
          thing: before?.thing ?? thing,
        });
      }
    }
  }

  const byName = new Map(
    machines.map((each) => [each.name.toLowerCase(), each])
  );

  const withNotes = (row: ThingRow) => {
    const notes = notesOf(row.thing, row.places, byName);

    return notes.size === 0
      ? row
      : {
          ...row,
          places: row.places.map((place) => ({
            ...place,
            note: notes.get(place.machine),
          })),
        };
  };

  return {
    alone: [...alone.values()]
      .filter(({ places }) =>
        places.some(({ stand }) => stand?.answer === "only-here")
      )
      .toSorted(byKind),
    found: standings.flatMap(({ machine, standings: all }) =>
      all.flatMap(({ stand, thing }) =>
        stand?.answer === "found"
          ? [
              {
                machine,
                thing,
                key: `${machine.toLowerCase()} ${thingKey(thing)}`,
                wasIn: stand.wasIn,
              },
            ]
          : []
      )
    ),
    rows: [...rows.values()].map(withNotes),
    standings,
  } satisfies SetupView;
};

/** What `machine` has of the things of the list that the others have not. */
export const notesOn = ({ rows }: Pick<SetupView, "rows">, machine: string) =>
  rows.flatMap(({ places, thing }) =>
    places.flatMap((place) =>
      place.machine === machine && place.note !== undefined
        ? [{ note: place.note, thing }]
        : []
    )
  );

type OddKind =
  | Exclude<Answer, "cannot" | "found" | "has">
  | Extract<Stand, { answer: "cannot" }>["why"];

const oddOf = (stand: Stand | null) => {
  if (stand === null || stand.answer === "has" || stand.answer === "found") {
    return null;
  }

  return stand.answer === "cannot" ? stand.why : stand.answer;
};

const ODD_WORDS = {
  "another-account": (on, called) =>
    `${rowPlaces(on)} ${on.length > 2 ? "have" : "has"} another ${called}`,
  "another-skill": (on, called) =>
    `${rowPlaces(on)} ${on.length > 2 ? "have" : "has"} another ${called}`,
  missing: (on) => `missing on ${rowPlaces(on)}`,
  "no-mac-build": (on) => `no Mac build for ${rowPlaces(on)}`,
  "no-t3": (on) => `no T3 Code on ${rowPlaces(on)}`,
  "old-devbox": (on) => `needs a newer devbox on ${rowPlaces(on)}`,
  "not-here": (on) => `not on ${rowPlaces(on)}`,
  "on-its-way": (on) => `on its way to ${rowPlaces(on)}`,
  "only-here": (on) =>
    on.length === 1
      ? `${rowPlaces(on)} keeps its own`
      : `${rowPlaces(on)} keep their own`,
  "sign-in": (on) => `sign in on ${rowPlaces(on)}`,
  waits: (on) => `waits for ${rowPlaces(on)}`,
} satisfies Record<OddKind, (on: readonly string[], called: string) => string>;

/** The machines where a thing of the list is not there and ready, by why. */
export const oddPlaces = ({ places }: Pick<ThingRow, "places">) => {
  const odd = new Map<OddKind, string[]>();

  for (const { machine, stand } of places) {
    const kind = oddOf(stand);

    if (kind !== null) {
      odd.set(kind, [...(odd.get(kind) ?? []), machine]);
    }
  }

  return odd;
};

const notedOn = ({ places }: Pick<ThingRow, "places">, kind: Note["kind"]) =>
  places.flatMap(({ machine, note }) => (note?.kind === kind ? [machine] : []));

/** Whether a machine has the thing otherwise than the others: with another text, or less of a repo. */
export const isNoted = ({ note }: Place) => note !== undefined;

/** Whether the row says something other than that every machine has the thing, and the same one. */
export const isOdd = (row: Pick<ThingRow, "places">) =>
  oddPlaces(row).size > 0 || row.places.some(isNoted);

const noteWords = (row: ThingRow) => {
  const fewer = notedOn(row, "fewer");
  const other = notedOn(row, "text");

  if (fewer.length > 0) {
    return `fewer skills on ${rowPlaces(fewer)}`;
  }

  return other.length === 0 ? null : `text differs on ${rowPlaces(other)}`;
};

/** What a row says of the machines where its thing is not there and ready, or null where there are none. */
export const oddWords = (row: ThingRow) => {
  const odd = [...oddPlaces(row)];
  const [first] = odd;

  if (first === undefined) {
    return noteWords(row);
  }

  if (odd.length > 1) {
    return `differs on ${rowPlaces(odd.flatMap(([, on]) => on))}`;
  }

  const [kind, on] = first;

  return ODD_WORDS[kind](on, calledOf(row.thing));
};

/** Why some machines can never have a thing as they are now, or null where each of them can. */
export const cannotWords = (row: ThingRow) => {
  const odd = oddPlaces(row);

  const words = (
    ["another-skill", "no-mac-build", "no-t3", "old-devbox"] as const
  ).flatMap((why) => {
    const on = odd.get(why);

    return on === undefined ? [] : [ODD_WORDS[why](on, calledOf(row.thing))];
  });

  return words.length === 0 ? null : words.join(", ");
};

const PLACE_WORDS = {
  "another-account": "has another one",
  "another-skill": "has another one",
  missing: "missing",
  "no-mac-build": "no Mac build",
  "no-t3": "no T3 Code",
  "old-devbox": "older devbox",
  "not-here": "left out",
  "on-its-way": "on its way",
  "only-here": "keeps its own",
  "sign-in": "not signed in",
  waits: "waits",
} satisfies Record<OddKind, string>;

/** How a thing stands on one machine in a word or two, or null where it is there and ready. */
export const placeWord = ({ note, stand }: Place) => {
  if (stand === null) {
    return "does not say";
  }

  if (stand.answer === "has") {
    if (note !== undefined) {
      return note.kind === "text"
        ? "its text differs"
        : `${note.has} of ${note.of} skills`;
    }

    return stand.isOff ? "turned off there" : null;
  }

  const kind = oddOf(stand);

  return kind === null ? null : PLACE_WORDS[kind];
};

/** Whether the machine has the thing, signed in or not. */
export const isThere = ({ stand }: Place) => {
  if (stand?.answer === "only-here" || stand?.answer === "not-here") {
    return stand.isThere === true;
  }

  return stand?.answer === "has" || stand?.answer === "sign-in";
};

/** The account of a machine that `thing` stands for there, by the id it has in the setup. */
export const accountIn = <Account extends { readonly id: string }>(
  accounts: readonly Account[] | undefined,
  { id }: ThingId
) =>
  accounts?.find(
    (account) => account.id.toLowerCase() === accountOf(id).id.toLowerCase()
  );

const WORDS = /\s+/u;

/** Whether what a person looks for is in a thing's name, its repo or its id. */
export const holdsWords = (thing: Thing, query: string) => {
  const text = [calledOf(thing), thing.name, thing.id].join(" ").toLowerCase();

  return query
    .toLowerCase()
    .split(WORDS)
    .every((word) => text.includes(word));
};

/** The setup a machine shares, or null when it is in none. */
export const setupOf = (setups: readonly Setup[], machine: string) =>
  setups.find(({ machines }) =>
    machines.some(({ name }) => name.toLowerCase() === machine.toLowerCase())
  ) ?? null;

/** The setups some machine shares, among every one that keeps files alone. */
export const sharedIn = (setups: readonly Setup[]) =>
  setups.filter(({ machines }) => machines.length > 0);

/** Whether `things` name a thing already, for asking it of many. */
export const naming = (things: readonly ThingId[]) => {
  const keys = new Set(things.map(thingKey));

  return (thing: ThingId) => keys.has(thingKey(thing));
};

/** `naming` for one thing alone. */
export const namesIt = (things: readonly ThingId[], thing: ThingId) =>
  things.some((each) => isSameThing(each, thing));

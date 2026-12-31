import { holdsIt, keysOf, skillThing } from "@/lib/add-fleet";
import type { Fleet, FleetThing, Holds, LooseSkill } from "@/lib/add-fleet";
import { appOf } from "@/lib/agents";
import { countText, listed } from "@/lib/count";
import type { MiseTools } from "@/lib/mise-tools";
import { isOther, whyNotOther } from "@/lib/other-tools";
import type { OthersPlace, WhyNotOther } from "@/lib/other-tools";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { calledOf, repoWords, thingKey } from "@/lib/setups-view";
import { installsWords, typedRef } from "@/lib/skill-found";
import type { FoundSkill } from "@/lib/skill-search";
import { skillOf, skillRefOf } from "@/lib/skills";
import { ranked, ranker } from "@/lib/word-rank";

import { accountOf } from "../../../packages/machine/src/setup";
import type { Thing, ThingKind } from "../../../packages/machine/src/setup";

/** The place that gets what a person picks. */
export interface Place {
  readonly holds: Holds;
  /** What a person can add to it, in the order Add shows them. */
  readonly kinds: readonly ThingKind[];
  /** What a sentence calls it. */
  readonly name: string;
  readonly others: OthersPlace;
}

/** A row to tick. */
export interface Offer {
  readonly about: string | null;
  /** The other skill of its name that is there or picked, which it cannot stand beside. */
  readonly clash: string | null;
  /** Where it is, or how many installed it. */
  readonly end: string | null;
  readonly key: string;
  readonly kind: "offer";
  /** Why the place takes no such tool now, so that the row takes no tick, or null. */
  readonly off: WhyNotOther;
  readonly thing: Thing;
}

/** A row that says what cannot be added, and why. */
export interface Stays {
  readonly about: string;
  readonly key: string;
  readonly kind: "stays";
  readonly name: string;
}

/** What a person can have more rows of. `mise` is the group of the tools mise knows. */
export type Opens = ThingKind | "mise";

/** The button that shows the rest of a kind. */
export interface More {
  readonly key: string;
  readonly kind: "more";
  readonly of: Opens;
  readonly words: string;
}

type Told = Offer | Stays;

/** What stands in the list of Add. */
export type Row = More | Told;

export interface OfferGroup {
  readonly count: string;
  readonly key: Exclude<Opens, "account"> | "fleet";
  readonly rows: readonly Row[];
}

const LISTS = { agent: AGENTS, app: APPS, tool: TOOLS } as const;

const OWN_KINDS = ["agent", "app", "tool"] as const;

const CATALOGUE = OWN_KINDS.flatMap((kind) =>
  LISTS[kind].map(({ id, name, why }) => ({
    why,
    thing: { about: null, id, kind, name } satisfies Thing,
  }))
);

const WHY = new Map(CATALOGUE.map(({ thing, why }) => [thingKey(thing), why]));

const ONE = {
  account: "account",
  agent: "agent",
  app: "app",
  skill: "skill",
  tool: "tool",
} satisfies Record<ThingKind, string>;

const many = (count: number, kind: ThingKind) =>
  `${countText(count)} ${ONE[kind]}${count === 1 ? "" : "s"}`;

const FIRST = {
  account: 3,
  agent: 3,
  app: 3,
  skill: 8,
  tool: 3,
} satisfies Record<ThingKind, number>;

const FEW_STAY = 2;

const NAMES = new Map<string, string>(AGENTS.map(({ id, name }) => [id, name]));

const accountWords = (id: string) => {
  const { driver } = accountOf(id);

  return `${NAMES.get(appOf(driver)) ?? driver} account`;
};

const aboutOf = (thing: Thing, mise: MiseTools | null) => {
  if (thing.kind === "account") {
    return accountWords(thing.id);
  }

  if (isOther(thing)) {
    return mise?.aboutOf(thing.id) ?? null;
  }

  return repoWords(thing) ?? WHY.get(thingKey(thing)) ?? null;
};

const finder = (query: string, mise: MiseTools | null) => {
  const rank = ranker(query);

  return {
    rankOf: (thing: Thing) =>
      rank({
        about: aboutOf(thing, mise),
        names: [
          calledOf(thing),
          thing.id,
          ...(isOther(thing) ? (mise?.namesOf(thing.id) ?? []) : []),
        ],
      }),
    isNamed: (name: string) => rank({ about: null, names: [name] }) !== null,
  };
};

type Finder = ReturnType<typeof finder>;

const onWords = (on: readonly string[]) => {
  const [first = ""] = on;

  return on.length < 3
    ? `on ${listed(on)}`
    : `on ${first} and ${countText(on.length - 1)} more`;
};

const nameIn = (thing: Thing) => {
  const ref = thing.kind === "skill" ? skillRefOf(thing.id) : null;

  return ref === null ? null : skillOf(ref);
};

const clashOf = (
  { holds, name: place }: Place,
  picked: readonly Thing[],
  thing: Thing
) => {
  const name = nameIn(thing);

  if (name === null) {
    return null;
  }

  const repo = holds.named.get(name);
  const only = "Only one of them can be there.";

  if (repo !== undefined && !holdsIt(holds.keys, thing)) {
    return repo === null
      ? `${place} has a ${name} already, and no repo is known for it. ${only}`
      : `${place} has another ${name}, from ${repo}. ${only}`;
  }

  const other = picked.find(
    (each) => nameIn(each) === name && thingKey(each) !== thingKey(thing)
  );

  return other === undefined
    ? null
    : `You picked another ${name}, from ${repoWords(other) ?? ""}. ${only}`;
};

const looseRows = (loose: readonly LooseSkill[], isRest: boolean) => {
  const [one] = loose;

  if (one === undefined) {
    return [];
  }

  if (loose.length > FEW_STAY) {
    const on = [...new Set(loose.flatMap((each) => each.on))];

    return [
      {
        about: `They stay ${on.length > 2 ? "where they are" : onWords(on)}, since devbox knows no repo to add them from.`,
        key: "stays",
        kind: "stays",
        name: `${countText(loose.length)} ${isRest ? "more skills" : "skills"}`,
      } satisfies Stays,
    ];
  }

  return loose.map(
    ({ hasSource, name, on }) =>
      ({
        about: `It stays ${onWords(on)}, since ${hasSource ? "devbox cannot add it from its source" : "no repo is known for it"}.`,
        key: `stays ${name}`,
        kind: "stays",
        name,
      }) satisfies Stays
  );
};

const CATALOGUE_AT = new Map(
  CATALOGUE.map(({ thing }, at) => [thingKey(thing), at])
);

const placeAt = ({ thing }: FleetThing) =>
  CATALOGUE_AT.get(thingKey(thing)) ?? CATALOGUE.length;

const byPlaces = (a: FleetThing, b: FleetThing) =>
  placeAt(a) - placeAt(b) ||
  b.on.length - a.on.length ||
  calledOf(a.thing).localeCompare(calledOf(b.thing), "en", { numeric: true });

const inOrder = (kind: ThingKind, things: readonly FleetThing[]) =>
  things.filter(({ thing }) => thing.kind === kind).toSorted(byPlaces);

interface Asked {
  readonly fleet: Fleet;
  /** What skills.sh has for the words, where it has answered them. */
  readonly found: readonly FoundSkill[];
  /** Whether every agent, app and tool shows before anything is typed. */
  readonly isAll: boolean;
  /** The tools mise knows, or null while the list of them is not here. */
  readonly mise: MiseTools | null;
  /** What a person asked for the rest of. */
  readonly opened: ReadonlySet<Opens>;
  readonly picked: readonly Thing[];
  readonly place: Place;
  readonly query: string;
}

const placed = (kinds: readonly ThingKind[], { keys }: Holds) => {
  const taken = new Set(kinds);

  return (thing: Thing) => taken.has(thing.kind) && !holdsIt(keys, thing);
};

const looseIn = (
  { loose, things }: Fleet,
  { holds, kinds }: Place,
  { isNamed }: Finder
) => {
  const names = new Set([
    ...holds.named.keys(),
    ...things.flatMap(({ thing }) => nameIn(thing) ?? []),
  ]);

  return kinds.includes("skill")
    ? loose.filter(({ name }) => !names.has(name) && isNamed(name))
    : [];
};

const kindRows = (
  kind: ThingKind,
  all: readonly FleetThing[],
  isOpen: boolean,
  offer: (thing: Thing, end: string | null) => Offer
) => {
  const isShort = !isOpen && all.length > FIRST[kind] + 1;

  const rows = (isShort ? all.slice(0, FIRST[kind]) : all).map(
    ({ on, thing }) => offer(thing, onWords(on))
  );

  const more = {
    key: `more ${kind}`,
    kind: "more",
    of: kind,
    words: `Show all ${many(all.length, kind)}`,
  } satisfies More;

  return isShort ? [...rows, more] : rows;
};

const answersOf = (query: string, found: readonly FoundSkill[]) => {
  const typed = typedRef(query);

  const ends = new Map(
    found.map(({ installs, ref }) => [
      thingKey(skillThing(ref)),
      installsWords(installs),
    ])
  );

  const things = new Map(
    [...(typed === null ? [] : [typed]), ...found.map(({ ref }) => ref)]
      .toReversed()
      .map((ref) => [thingKey(skillThing(ref)), skillThing(ref)])
  );

  return { ends, things: [...things.values()].toReversed() };
};

const FIRST_OF_MISE = 8;
const MOST_OF_MISE = 50;

const miseRows = (offers: readonly Offer[], isOpen: boolean) => {
  const { length } = offers;
  const isShort = !isOpen && length > FIRST_OF_MISE + 1;
  const most = isShort ? FIRST_OF_MISE : MOST_OF_MISE;
  const rows = offers.slice(0, most);

  if (isShort) {
    const all =
      length > MOST_OF_MISE ? null : `Show all ${many(length, "tool")}`;

    return [
      ...rows,
      {
        key: "more mise",
        kind: "more",
        of: "mise",
        words: all ?? `Show ${MOST_OF_MISE} of ${many(length, "tool")}`,
      } satisfies More,
    ];
  }

  return length > most
    ? [
        ...rows,
        {
          about: "Type more of a name to find the one you want.",
          key: "stays mise",
          kind: "stays",
          name: `${countText(length - most)} more tools`,
        } satisfies Stays,
      ]
    : rows;
};

const pluginRows = (id: string | null) =>
  id === null
    ? []
    : [
        {
          about: "mise installs it only with a plugin, and devbox runs none.",
          key: `stays ${id}`,
          kind: "stays",
          name: id,
        } satisfies Stays,
      ];

const countOf = (
  kinds: readonly ThingKind[],
  theirs: readonly FleetThing[],
  loose: readonly LooseSkill[]
) =>
  listed(
    kinds.flatMap((kind) => {
      const own = theirs.filter(({ thing }) => thing.kind === kind).length;
      const count = own + (kind === "skill" ? loose.length : 0);

      return count === 0 ? [] : [many(count, kind)];
    })
  );

/**
 * What Add shows for the words typed: what your machines have and the place lacks, then what devbox
 * installs, then the tools mise knows, then what skills.sh has, which comes last so that its answer
 * moves no row. Nothing that the place holds is among them, and a tool that it does not take yet is
 * there without a tick. `already` names what it holds of what was typed, and `alreadyFound`
 * what it holds of the answer.
 */
export const offersOf = ({
  fleet,
  found,
  isAll,
  mise,
  opened,
  picked,
  place,
  query,
}: Asked) => {
  const { holds, kinds } = place;
  const isTyped = query.trim() !== "";
  const taken = new Set(kinds);
  const find = finder(query, mise);
  const isMissing = placed(kinds, holds);

  const chosen = keysOf(picked);
  const matches = (thing: Thing) => find.rankOf(thing) !== null;

  const offer = (thing: Thing, end: string | null) =>
    ({
      end,
      thing,
      about: aboutOf(thing, mise),
      clash: clashOf(place, picked, thing),
      key: thingKey(thing),
      kind: "offer",
      off: holdsIt(chosen, thing)
        ? null
        : whyNotOther(place.others, picked, thing),
    }) satisfies Offer;

  const theirs = fleet.things.filter(
    ({ thing }) => isMissing(thing) && matches(thing)
  );

  const loose = looseIn(fleet, place, find);
  const shown = keysOf(theirs.map(({ thing }) => thing));

  const isNew = (thing: Thing) =>
    isMissing(thing) && !shown.has(thingKey(thing));

  const best = <Item>(
    kind: ThingKind,
    items: readonly Item[],
    thingOf: (item: Item) => Thing
  ) =>
    isTyped && kind === "tool"
      ? ranked(items, (item) => find.rankOf(thingOf(item)))
      : items;

  const fleetRows = kinds.flatMap<Row>((kind) => {
    const all = best(kind, inOrder(kind, theirs), ({ thing }) => thing);
    const rows = kindRows(kind, all, opened.has(kind), offer);

    return kind === "skill"
      ? [...rows, ...looseRows(loose, all.length > 0)]
      : rows;
  });

  const ours = (kind: (typeof OWN_KINDS)[number]) =>
    best(
      kind,
      CATALOGUE.flatMap(({ thing }) =>
        thing.kind === kind && isNew(thing) && matches(thing) ? [thing] : []
      ),
      (thing) => thing
    ).map((thing) => offer(thing, null));

  const isAsked = isTyped && taken.has("tool");
  const known = isAsked ? (mise?.find(query) ?? []) : [];

  const fromMise = known.flatMap((thing) =>
    isNew(thing) ? [offer(thing, null)] : []
  );

  const answers = answersOf(query, found);

  const places = new Map(
    fleet.things.map(({ on, thing }) => [thingKey(thing), onWords(on)])
  );

  const already = isTyped
    ? holds.things.filter((thing) => taken.has(thing.kind) && matches(thing))
    : [];

  const said = keysOf(already);

  const groups: readonly OfferGroup[] = [
    { count: countOf(kinds, theirs, loose), key: "fleet", rows: fleetRows },
    ...(isTyped || isAll ? OWN_KINDS : []).map((kind) => {
      const rows = ours(kind);

      return { count: countText(rows.length), key: kind, rows };
    }),
    {
      count: countText(fromMise.length),
      key: "mise",
      rows: [
        ...miseRows(fromMise, opened.has("mise")),
        ...pluginRows(isAsked ? (mise?.pluginFor(query) ?? null) : null),
      ],
    },
    {
      count: "",
      key: "skill",
      rows: answers.things.flatMap((thing) => {
        const key = thingKey(thing);
        const end = places.get(key) ?? answers.ends.get(key) ?? null;

        return isNew(thing) ? [offer(thing, end)] : [];
      }),
    },
  ];

  return {
    already,
    alreadyFound: answers.things.filter(
      (thing) => holdsIt(holds.keys, thing) && !said.has(thingKey(thing))
    ),
    groups: groups.filter(({ rows }) => rows.length > 0),
  };
};

/** Why rows of `groups` take no tick, or null where each takes one. */
export const offIn = (groups: readonly OfferGroup[]) => {
  for (const { rows } of groups) {
    for (const row of rows) {
      if (row.kind === "offer" && row.off !== null) {
        return row.off;
      }
    }
  }

  return null;
};

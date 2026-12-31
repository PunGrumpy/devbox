import { isIn } from "../clean/folder.ts";

/** A name in a folder of skills. */
export interface Standing {
  /** Where it stands, by the real path of the folder it is in. */
  readonly at: string;
  /** The real path of the folder of skills it is in. */
  readonly dir: string;
  /** The Claude home that folder is of, by its real path, or null for the one that all agents share. */
  readonly home: string | null;
  readonly isLink: boolean;
  /** The folder it ends at, or null where that is gone. */
  readonly folder: string | null;
  /** The accounts that see it. */
  readonly accounts: readonly string[];
}

/** What goes when one skill is taken off, and what stays. */
export interface Plan {
  readonly folders: readonly string[];
  readonly links: readonly {
    readonly at: string;
    readonly home: string | null;
  }[];
  /** The accounts that still see a skill of its name after that. */
  readonly keptBy: readonly string[];
  /** The account whose own folder it is taken out of, or null where it is shared. */
  readonly ownOf: string | null;
}

const once = (all: readonly Standing[]) => {
  const byPlace = Map.groupBy(all, ({ at }) => at);

  return [...byPlace.values()].flatMap(([first, ...more]) =>
    first === undefined
      ? []
      : [
          {
            ...first,
            accounts: [first, ...more].flatMap(({ accounts }) => accounts),
          } satisfies Standing,
        ]
  );
};

const accountsOf = (some: readonly Standing[]) =>
  [...new Set(some.flatMap(({ accounts }) => accounts))].toSorted();

/** Every skill at the same place once, with the accounts that see it there. */
export const standingOnce = once;

/**
 * What goes with the skill that stands at `places`. It is taken out of the folders `shared` says every
 * account may read, or, where it is in none of them, out of that of one account. Every link in `all` that
 * ends at a folder that goes, or in it, goes too, and so does each one beside a link that goes that ends at the same place.
 * A folder a link leads to stays, and so does one of the same name that another account has of its own.
 */
export const planOf = (
  places: readonly Standing[],
  all: readonly Standing[],
  shared: readonly string[]
) => {
  const live = places.filter(({ folder }) => folder !== null);
  const dead = places.filter(({ folder }) => folder === null);
  const forAll = live.filter(({ dir }) => shared.includes(dir));

  const [own] = live.toSorted((a, b) => {
    const [one = "", two = ""] = [a.accounts[0], b.accounts[0]];

    return one < two ? -1 : Number(one > two);
  });

  const taken =
    forAll.length > 0 ? forAll : live.filter(({ dir }) => dir === own?.dir);

  const folders = taken.filter(({ isLink }) => !isLink).map(({ at }) => at);
  const ends = new Set(taken.map(({ folder }) => folder));

  const links = [
    ...all.filter(
      ({ folder, isLink }) =>
        isLink &&
        folder !== null &&
        (ends.has(folder) || folders.some((dir) => isIn(folder, dir)))
    ),
    ...dead,
  ];

  const goes = new Set([...folders, ...links.map(({ at }) => at)]);

  return {
    folders: folders.toSorted(),
    links: links
      .map(({ at, home }) => ({ at, home }))
      .toSorted((a, b) => (a.at < b.at ? -1 : 1)),
    keptBy: accountsOf(live.filter(({ at }) => !goes.has(at))),
    ownOf: forAll.length > 0 ? null : (accountsOf(taken)[0] ?? null),
  } satisfies Plan;
};

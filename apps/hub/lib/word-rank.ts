/** What a word a person types is looked for in. The names count before the sentence. */
export interface Findable {
  readonly about: string | null;
  /** Its first name, then every other one, such as the commands it brings. */
  readonly names: readonly string[];
}

const foundAs = (text: string) => text.normalize("NFKC").toLowerCase();

const NOT_THERE = Infinity;

const rankIn = (word: string, first: string, names: readonly string[]) => {
  if (first === word) {
    return 0;
  }

  if (names.includes(word)) {
    return 1;
  }

  if (first.startsWith(word)) {
    return 2;
  }

  return names.some((name) => name.startsWith(word)) ? 3 : 4;
};

const rankOf = (
  word: string,
  first: string,
  names: readonly string[],
  about: string
) => {
  if (names.some((name) => name.includes(word))) {
    return rankIn(word, first, names);
  }

  return about.includes(word) ? 5 : NOT_THERE;
};

/**
 * How well a thing answers `query`, the best first from 0, or null where one of its words is nowhere
 * in it. A whole name is better than the start of one, that is better than a part, and a word that
 * only the sentence has comes last.
 */
export const ranker = (query: string) => {
  const words = foundAs(query)
    .split(/\s+/u)
    .filter((word) => word !== "");

  return ({ about, names }: Findable) => {
    const [first = "", ...others] = names.map(foundAs);
    const text = foundAs(about ?? "");
    let rank = 0;

    for (const word of words) {
      rank += rankOf(word, first, [first, ...others], text);
    }

    return rank === NOT_THERE ? null : rank;
  };
};

/** What of `items` answers a query, the best first, and those that answer it as well in their order. */
export const ranked = <Item>(
  items: readonly Item[],
  rank: (item: Item) => number | null
) =>
  items
    .flatMap((item) => {
      const at = rank(item);

      return at === null ? [] : [{ at, item }];
    })
    .toSorted((a, b) => a.at - b.at)
    .map(({ item }) => item);

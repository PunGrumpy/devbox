/** Numbers a seed gives, the same ones each time. */
export interface Random {
  /** A whole number from 0 up to and without `below`. */
  readonly int: (below: number) => number;
  readonly pick: <T>(from: readonly [T, ...T[]]) => T;
  readonly chance: (of: number) => boolean;
}

/** Mulberry32, so seeds one apart give sequences that share nothing. */
export const seeded = (seed: number) => {
  let state = Math.trunc(seed);

  const next = () => {
    state = (state + 0x6d_2b_79_f5) % 0x1_00_00_00_00;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed);

    return ((mixed ^ (mixed >>> 14)) >>> 0) / 0x1_00_00_00_00;
  };

  const int = (below: number) => Math.floor(next() * below);

  return {
    int,
    pick: (from) => {
      const [picked = from[0]] = from.slice(int(from.length));

      return picked;
    },
    chance: (of) => next() < of,
  } satisfies Random;
};

/**
 * A promise devbox makes, and how to look for events that break it. `steps` makes a whole sequence
 * from a seed before anything runs, as plain data, so a sequence runs again from its JSON and any
 * part of it runs alone. `broken` plays the steps on a machine of their own and says how the promise
 * broke, in words that hold nothing that differs between two runs, or gives null when it held. A
 * step that cannot happen where it stands, such as the answer to a request that was never sent, does
 * nothing.
 */
export interface Search<Step> {
  readonly steps: (random: Random) => readonly Step[];
  readonly broken: (steps: readonly Step[]) => Promise<string | null>;
}

/** A sequence that breaks a promise, as short as leaving steps out makes it. */
export interface Found<Step> {
  readonly seed: number;
  readonly why: string;
  readonly steps: readonly Step[];
}

type Broken<Step> = Search<Step>["broken"];

/** The fewest of `steps` that still break the promise the same way, found by leaving some out. */
export const shrink: <Step>(
  broken: Broken<Step>,
  steps: readonly Step[],
  why: string
) => Promise<readonly Step[]> = async <Step>(
  broken: Broken<Step>,
  steps: readonly Step[],
  why: string
) => {
  const without: (
    kept: readonly Step[],
    size: number,
    at: number
  ) => Promise<readonly Step[]> = async (kept, size, at) => {
    if (at >= kept.length) {
      return size > 1 ? await without(kept, Math.floor(size / 2), 0) : kept;
    }

    const fewer = kept.toSpliced(at, size);

    return (await broken(fewer)) === why
      ? await without(fewer, size, at)
      : await without(kept, size, at + size);
  };

  const once = await without(steps, Math.ceil(steps.length / 2), 0);

  return once.length < steps.length ? await shrink(broken, once, why) : once;
};

/** Why the first of `steps` that breaks something did, playing each after the one before it ends. */
export const firstBroken: <Step>(
  steps: readonly Step[],
  play: (step: Step) => Promise<string | null>
) => Promise<string | null> = async (steps, play) => {
  const [step, ...rest] = steps;

  if (step === undefined) {
    return null;
  }

  return (await play(step)) ?? (await firstBroken(rest, play));
};

/** What the seed `seed` finds, or null when the promise held. */
export const tryOut = async <Step>(search: Search<Step>, seed: number) => {
  const steps = search.steps(seeded(seed));
  const why = await search.broken(steps);

  return why === null
    ? null
    : ({
        seed,
        why,
        steps: await shrink(search.broken, steps, why),
      } satisfies Found<Step>);
};

/** What one seed of a search finds, or null when its promise held. */
export type Look = (seed: number) => Promise<Found<unknown> | null>;

/** What looks through one search, whatever its steps are. */
export const searching =
  <Step>(search: Search<Step>) =>
  async (seed: number) =>
    await tryOut(search, seed);

/** The first `count` seeds. */
export const seedsFrom = (count: number) =>
  Array.from({ length: count }, (_, i) => i + 1);

/** What `seeds` find, without those that found nothing. */
export const foundBy = async <Step>(
  search: Search<Step>,
  seeds: readonly number[]
) => {
  const found = await Promise.all(
    seeds.map(async (seed) => await tryOut(search, seed))
  );

  return found.filter((each) => each !== null);
};

import { parseArgs } from "node:util";

import { tryOut } from "./search.ts";
import type { Found, Search } from "./search.ts";

const MINUTE_MS = 60_000;

/** What one seed of a search finds, or null when its promise held. */
export type Look = (seed: number) => Promise<Found<unknown> | null>;

/** What looks through one search, whatever its steps are. */
export const searching =
  <Step>(search: Search<Step>) =>
  async (seed: number) =>
    await tryOut(search, seed);

/**
 * Runs the search the command line names, and prints each way it broke with the first sequence that
 * broke it so. Gives the exit code: 0 when the promise held, 1 when it did not, 2 for no such search.
 */
export const runSearch = async (searches: ReadonlyMap<string, Look>) => {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      from: { type: "string", default: "1" },
      seeds: { type: "string", default: "10000" },
      minutes: { type: "string", default: "30" },
    },
  });

  const [name = ""] = positionals;
  const look = searches.get(name);

  if (look === undefined) {
    console.error(
      `usage: bun run search <${[...searches.keys()].join("|")}> [--seeds 10000] [--from 1] [--minutes 30]`
    );

    return 2;
  }

  const from = Number(values.from);
  const seeds = Number(values.seeds);
  const started = performance.now();
  const budgetMs = Number(values.minutes) * MINUTE_MS;
  const ways = new Map<string, number>();

  const tryFrom: (seed: number) => Promise<number> = async (seed) => {
    if (seed === from + seeds || performance.now() - started > budgetMs) {
      return seed - from;
    }

    const found = await look(seed);

    if (found !== null) {
      const times = (ways.get(found.why) ?? 0) + 1;
      ways.set(found.why, times);

      if (times === 1) {
        console.log(JSON.stringify(found));
      }
    }

    return await tryFrom(seed + 1);
  };

  const tried = await tryFrom(from);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);

  for (const [why, times] of ways) {
    console.log(`${times} times: ${why}`);
  }

  const result =
    ways.size === 0 ? "no counterexample" : `ways it broke: ${ways.size},`;

  console.log(
    `${name}: ${result} in ${tried} sequences from seed ${from}, ${seconds} s`
  );

  return ways.size === 0 ? 0 : 1;
};

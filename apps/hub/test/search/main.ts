import { parseArgs } from "node:util";

import { tryOut } from "../../../../packages/cli/test/search/search";
import type {
  Found,
  Search,
} from "../../../../packages/cli/test/search/search";
import { addMachine } from "./add-machine";
import { command } from "./command";
import { log } from "./log";
import { setup } from "./setup";
import { store } from "./store";
import { views } from "./views";

const MINUTE_MS = 60_000;

const searching =
  <Step>(search: Search<Step>) =>
  async (seed: number) =>
    await tryOut(search, seed);

const SEARCHES = new Map<
  string,
  (seed: number) => Promise<Found<unknown> | null>
>([
  ["add-machine", searching(addMachine)],
  ["store", searching(store)],
  ["setup", searching(setup)],
  ["log", searching(log)],
  ["command", searching(command)],
  ["views", searching(views)],
]);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    from: { default: "1", type: "string" },
    minutes: { default: "30", type: "string" },
    seeds: { default: "10000", type: "string" },
  },
});

const [name = ""] = positionals;
const look = SEARCHES.get(name);

if (look === undefined) {
  console.error(
    `usage: bun run search <${[...SEARCHES.keys()].join("|")}> [--seeds 10000] [--from 1] [--minutes 30]`
  );
  process.exit(2);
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

process.exit(ways.size === 0 ? 0 : 1);

import { parseArgs } from "node:util";

import { actions } from "./actions.ts";
import { auth } from "./auth.ts";
import { backup } from "./backup.ts";
import { cloudflareLogin } from "./cloudflare-login.ts";
import { cloudflare } from "./cloudflare.ts";
import { daemon } from "./daemon.ts";
import { fields } from "./fields.ts";
import { history } from "./history.ts";
import { hub } from "./hub.ts";
import { proxy } from "./proxy.ts";
import { migrate } from "./migrate.ts";
import { redaction } from "./redaction.ts";
import { runs } from "./runs.ts";
import { tryOut } from "./search.ts";
import type { Found, Search } from "./search.ts";
import { settingUp } from "./setting-up.ts";
import { signed } from "./signed.ts";
import { up } from "./up.ts";
import { worker } from "./worker.ts";
import { workspace } from "./workspace.ts";

const MINUTE_MS = 60_000;

const searching =
  <Step>(search: Search<Step>) =>
  async (seed: number) =>
    await tryOut(search, seed);

const SEARCHES = new Map<
  string,
  (seed: number) => Promise<Found<unknown> | null>
>([
  ["signed", searching(signed)],
  ["runs", searching(runs)],
  ["daemon", searching(daemon)],
  ["up", searching(up)],
  ["fields", searching(fields)],
  ["redaction", searching(redaction)],
  ["backup", searching(backup)],
  ["cloudflare", searching(cloudflare)],
  ["cloudflare-login", searching(cloudflareLogin)],
  ["auth", searching(auth)],
  ["history", searching(history)],
  ["hub", searching(hub)],
  ["worker", searching(worker)],
  ["actions", searching(actions)],
  ["workspace", searching(workspace)],
  ["proxy", searching(proxy)],
  ["setting-up", searching(settingUp)],
  ["migrate", searching(migrate)],
]);

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: "string", default: "1" },
    seeds: { type: "string", default: "10000" },
    minutes: { type: "string", default: "30" },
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

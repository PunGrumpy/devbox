import path from "node:path";

import { skillsFile } from "@devbox/machine/skills.ts";

import { dataOf, recordUp, write } from "./files.ts";
import { makeMachine } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { signedInCache, T3_AT, writeT3 } from "./t3.ts";

interface Crowd {
  readonly accounts: number;
  readonly threads?: number;
  readonly skills?: number;
  readonly runs?: number;
}

const minutesAgo = (minutes: number) =>
  new Date(Date.parse(T3_AT) - minutes * 60_000).toISOString();

const range = (count: number) => Array.from({ length: count }, (_, i) => i);

const addRun = (m: FakeMachine, n: number) => {
  const id = `20261228T08000${n}000Z-00000${n}`;
  const run = path.join(dataOf(m), ".devbox-logs", "runs", id);
  const lines = range(20).map((i) => `${n}-${i} It installs one more tool\n`);

  write(
    `${run}.json`,
    JSON.stringify({ startedAt: `2026-12-28T08:00:0${n}Z`, what: "apply" })
  );
  write(`${run}.log`, lines.join(""));
  write(
    `${run}.exit`,
    JSON.stringify({ code: 0, endedAt: `2026-12-28T08:01:0${n}Z` })
  );
};

/** A machine with so many signed-in accounts, threads, chosen skills and runs, as T3 Code and devbox leave them. */
export const crowdedMachine = ({
  accounts,
  runs = 0,
  skills = 0,
  threads = 20,
}: Crowd) => {
  const m = makeMachine();
  const ids = range(accounts).map((i) => `claudeAgent_team-${i}`);

  writeT3(path.join(m.home, ".t3"), {
    caches: Object.fromEntries([
      ["claudeAgent", { ...signedInCache("claudeAgent"), enabled: false }],
      ...ids.map((id) => [id, signedInCache("claudeAgent")] as const),
    ]),
    settings: {
      providerInstances: Object.fromEntries(
        ids.map((id, i) => [
          id,
          {
            accentColor: "#2563eb",
            config: { homePath: `~/.agent-accounts/${id}` },
            displayName: `Team ${i}`,
            driver: "claudeAgent",
          },
        ])
      ),
    },
    threads: range(threads).map((i) => ({
      id: `0f1e2d3c-4b5a-6978-8796-${String(i).padStart(12, "0")}`,
      payload: {
        modelSelection: { instanceId: ids[i % accounts] ?? "", model: "opus" },
      },
      runs: i % 2 === 0 ? [{ status: "running" }] : [],
      title: `Show every coding agent on one page, part ${i}`,
      updatedAt: minutesAgo(i),
    })),
  });

  recordUp(m);
  write(
    skillsFile(dataOf(m)),
    JSON.stringify({
      skills: range(skills).map(
        (i) => `example-corp/agent-skills@some-skill-${i}`
      ),
    })
  );

  for (const n of range(runs)) {
    addRun(m, n);
  }

  return m;
};

import { describe, expect, test } from "bun:test";

import { reportHere } from "@devbox/daemon/report.ts";
import { fitT3 } from "@devbox/daemon/t3-reader.ts";
import type { T3Said } from "@devbox/daemon/t3-reader.ts";
import { Report } from "@devbox/machine/fleet.ts";
import type { Account, T3Thread } from "@devbox/machine/vitals.ts";
import { keepable, storedBytes, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { agentLine } from "@devbox/machine/workspace.ts";
import { Effect, Option, Schema } from "effect";

import { cleanReader } from "../src/clean/reader.ts";
import { newSkillsReader } from "../src/machine/skills-here.ts";
import { seeded } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import { crowdedMachine } from "./support/crowd.ts";
import { fullStorage } from "./support/full-storage.ts";
import { runWith } from "./support/run.ts";
import { halfLineOf, optionsFor } from "./support/t3.ts";

const reportFrom = async (
  asked: Parameters<typeof crowdedMachine>[0],
  options: Partial<ReturnType<typeof optionsFor>> = {}
) => {
  const m = crowdedMachine(asked);

  const { value } = await runWith(
    m,
    reportHere(
      { ...optionsFor(m), ...options, kind: "mac", trusts: () => [] },
      null
    )
  );

  expect(keepable(value)).toBe(true);
  const report = Schema.decodeUnknownSync(Report)(value);

  return {
    accounts: report.accounts ?? [],
    copying: report.copying,
    lines: report.runs?.flatMap(({ tail }) => tail) ?? [],
    skills: report.chosen?.skillRefs?.length,
    storage: report.storage,
    threads: report.t3Work?.threads ?? [],
  };
};

describe("the report of a machine with many accounts and no devboxd", () => {
  test("keeps its threads with 22 accounts, and every account with the limit it is closest to", async () => {
    const { accounts, copying, threads } = await reportFrom({ accounts: 22 });

    expect(threads.length).toBeGreaterThanOrEqual(12);
    expect(accounts).toHaveLength(22);
    expect(copying?.unlisted).toBe(0);
    expect(accounts.map(({ limits }) => limits[0]?.label)).toEqual(
      accounts.map(() => "Weekly")
    );
  });

  test("is the same as ever with 11 accounts", async () => {
    const { accounts, copying, threads } = await reportFrom({ accounts: 11 });

    expect(threads).toHaveLength(20);
    expect(accounts.map(({ limits }) => limits.length)).toEqual(
      accounts.map(() => 2)
    );
    expect(copying).toEqual({ off: [], signsIn: true, unlisted: 0 });
  });

  test("names every account, and some threads, before it takes the last lines of the runs", async () => {
    const crowd = { accounts: 22, runs: 5 };
    const { accounts, lines, threads } = await reportFrom(crowd);

    expect(accounts).toHaveLength(22);
    expect(threads.length).toBeGreaterThanOrEqual(3);
    expect(lines.length).toBeGreaterThan(20);
  });

  test("keeps its threads beside all that it can say of its storage", async () => {
    const storage = fullStorage("a-long-name-that-says-what-it-is");

    const { accounts, threads, ...rest } = await reportFrom(
      { accounts: 22 },
      {
        cleanReader: {
          ...cleanReader,
          now: () => Effect.succeed(Option.some({ storage, isCut: false })),
        },
      }
    );

    expect(rest.storage?.goes).toEqual(storage.goes);
    expect(accounts).toHaveLength(22);
    expect(threads.length).toBeGreaterThanOrEqual(10);
  });

  test("names the ones past 32 in short", async () => {
    const { accounts, copying, threads } = await reportFrom({ accounts: 40 });

    expect(threads.length).toBeGreaterThan(5);
    expect(accounts).toHaveLength(32);
    expect(copying?.unlisted).toBe(8);
    expect(copying?.rest).toHaveLength(8);
    expect(copying?.rest?.[0]).toEqual({
      id: "claudeAgent_team-32",
      driver: "claudeAgent",
      name: "Team 32",
      signedIn: true,
    });
  });

  test("is sent with 60 accounts and 80 skills, and so is the half of one that has devboxd, which names all 60", async () => {
    const crowd = { accounts: 60, skills: 80 };
    const { accounts, copying, skills, threads } = await reportFrom(crowd);

    expect(skills).toBe(80);
    expect(threads.length).toBeGreaterThan(0);
    expect(accounts.length + (copying?.unlisted ?? 0)).toBe(60);

    const line = await halfLineOf(crowdedMachine(crowd));
    expect(agentLine(line).kind).toBe("half");

    const { workspace } = Schema.decodeUnknownSync(WorkspaceFrame)(line);
    expect(workspace.t3Work?.threads).toHaveLength(20);
    expect(workspace.accounts).toHaveLength(32);
    expect(workspace.copying?.rest).toHaveLength(28);
  });
});

const wordOf = (random: Random, most: number) =>
  random.pick(["a", "é", "ก", "🚚"]).repeat(1 + random.int(most));

const listOf = <T>(random: Random, most: number, make: (i: number) => T) =>
  Array.from({ length: random.int(most + 1) }, (_, i) => make(i));

const accountFrom = (random: Random, id: string) =>
  ({
    id,
    checkedAt: random.pick([null, "2026-12-28T09:00:00.000Z"]),
    driver: "claudeAgent",
    limits: listOf(random, 4, () => ({
      label: wordOf(random, 12),
      resetsAt: null,
      usedPercent: random.int(101),
    })),
    name: wordOf(random, 30),
    plan: random.pick([null, "Max"]),
    signedIn: random.pick([null, true, false]),
  }) satisfies Account;

const threadFrom = (random: Random, i: number) =>
  ({
    id: `thread-${i}`,
    account: null,
    model: null,
    parent: null,
    project: null,
    pullRequest: null,
    status: "idle",
    title: wordOf(random, 60),
    updatedAt: "2026-12-28T09:00:00.000Z",
  }) satisfies T3Thread;

const saidFrom = (random: Random) => {
  const accounts = listOf(random, 32, (i) => accountFrom(random, `on-${i}`));

  const rest = listOf(random, accounts.length === 32 ? 20 : 0, (i) => ({
    id: `rest-${i}`,
    driver: "claudeAgent",
    name: wordOf(random, 30),
    signedIn: true,
  }));

  const threads = listOf(random, 50, (i) => threadFrom(random, i));

  return {
    accounts,
    copying: { rest, off: [], unlisted: rest.length + random.int(3) },
    t3Work: { threads, counts: { idle: threads.length } },
  } satisfies T3Said;
};

const sizeOfAll = (items: readonly Schema.Json[]) =>
  items.reduce<number>(
    (sum, item) => sum + storedBytes(JSON.stringify(item)),
    0
  );

test("whatever a machine has, what is sent of it fits, comes in order, counts what it leaves out, and has room for threads", () => {
  for (let seed = 1; seed <= 400; seed += 1) {
    const random = seeded(seed);
    const said = saidFrom(random);
    const most = random.int(24) * 1024;
    const { accounts, copying, t3Work } = fitT3(said, most, storedBytes);
    const [kept = [], rest = []] = [accounts, copying.rest];
    const threads = t3Work?.threads ?? [];

    expect(sizeOfAll([...kept, ...rest, ...threads])).toBeLessThanOrEqual(most);

    expect(kept.map(({ id }) => id)).toEqual(
      said.accounts.slice(0, kept.length).map(({ id }) => id)
    );
    expect([...rest]).toEqual(said.copying.rest.slice(0, rest.length));
    expect([...threads]).toEqual(said.t3Work.threads.slice(0, threads.length));

    expect(kept.length + copying.unlisted).toBe(
      said.accounts.length + said.copying.unlisted
    );
    expect(rest.length === 0 || kept.length === said.accounts.length).toBe(
      true
    );

    for (const [i, { limits }] of kept.entries()) {
      const all = said.accounts[i]?.limits ?? [];
      const fullest = Math.max(...all.map(({ usedPercent }) => usedPercent));

      expect(
        limits.length === 0 ||
          limits.length === all.length ||
          (limits.length === 1 && limits[0]?.usedPercent === fullest)
      ).toBe(true);
    }

    const [first] = said.t3Work.threads;

    const isStarved =
      threads.length === 0 &&
      first !== undefined &&
      sizeOfAll([first]) <= most / 4;

    expect(isStarved).toBe(false);

    const everything = [
      ...said.accounts,
      ...said.copying.rest,
      ...said.t3Work.threads,
    ];

    const sent = [...kept, ...rest, ...threads];
    const hasRoom = sizeOfAll(everything) <= most;

    expect(hasRoom ? sent : everything).toEqual(everything);
  }
});

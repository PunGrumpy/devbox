import { beforeAll, describe, expect, test } from "bun:test";
import { appendFileSync, existsSync } from "node:fs";
import path from "node:path";

import { Effect } from "effect";

import { savedSummary } from "../src/clean/look.ts";
import { placesHere } from "../src/clean/places.ts";
import type { Killing } from "./support/clean-killed.ts";
import {
  addTree,
  asideIn,
  canLook,
  cleanCli,
  endSleep,
  git,
  inHome,
  lockedIn,
  makeHome,
  makeRepo,
  putCaches,
  recordIn,
  recordOf,
  sleepIn,
  tidyRepo,
} from "./support/clean.ts";
import { write } from "./support/files.ts";

const LINES = [
  "started",
  "worktrees moving",
  "worktrees clearing",
  "worktrees cleared",
  "bun moving",
  "bun cleared",
  "npm clearing",
  "npm cleared",
  "ended",
];

interface Kill extends Pick<Killing, "at" | "done"> {
  readonly line: string;
  readonly isThere: boolean;
}

const KILLED: readonly Kill[] = [
  ...LINES.map((line, i) => ({
    line,
    at: i + 1,
    done: "nothing" as const,
    isThere: i < 3,
  })),
  { line: "worktrees moving", at: 2, done: "locked", isThere: true },
  { line: "worktrees moving", at: 2, done: "moved", isThere: true },
  { line: "worktrees clearing", at: 3, done: "unlocked", isThere: true },
  { line: "worktrees clearing", at: 3, done: "forgotten", isThere: false },
  { line: "worktrees clearing", at: 3, done: "half-deleted", isThere: false },
  { line: "bun moving", at: 5, done: "package-moved", isThere: false },
];

const statusOf = (tree: string) =>
  existsSync(tree) ? git(tree, "status", "--porcelain") : "";

const SCRIPT = path.join(import.meta.dir, "support", "clean-killed.ts");

const killed = async ({ at, done }: Pick<Killing, "at" | "done">) => {
  const own = makeHome();
  const repo = makeRepo(own, "app");
  const tree = addTree(repo, "done");
  write(path.join(tree, "node_modules", "p", "i.js"), "1");
  const { bun = "" } = putCaches(own, ["bun", "npm"]).dirs;
  const { base, env, home, t3 } = own;
  const { main } = repo;

  const killing = {
    at,
    base,
    bun,
    done,
    env,
    home,
    main,
    t3,
    tree,
  } satisfies Killing;

  const child = Bun.spawn([process.execPath, SCRIPT, JSON.stringify(killing)], {
    stderr: "pipe",
  });

  const said = await new Response(child.stderr).text();
  await child.exited;
  const isKilled = child.signalCode === "SIGKILL";

  return { bun, isKilled, main, own, repo, said, tree };
};

const killAt = async (kill: Pick<Killing, "at" | "done">) => {
  const { bun, isKilled, main, own, repo, said, tree } = await killed(kill);

  const written = recordIn(own).map(({ kind = "", step }) =>
    `${kind} ${step}`.trim()
  );

  if (kill.done !== "unlocked") {
    tidyRepo(main);
  }

  const next = await cleanCli(own, ["--list"]);
  const after = await cleanCli(own, ["--list"]);
  const summary = await inHome(own, Effect.map(placesHere, savedSummary));

  return {
    after,
    isKilled,
    next,
    said,
    summary,
    tree,
    written,
    aside: [...asideIn(repo.trees), ...asideIn(bun)],
    isKnown: git(main, "worktree", "list").includes(tree),
    locked: lockedIn(repo),
    status: statusOf(tree),
  };
};

describe.skipIf(!canLook)("a clear that is killed", () => {
  let ends: Awaited<ReturnType<typeof killAt>>[] = [];

  beforeAll(async () => {
    ends = await Promise.all(KILLED.map(killAt));
  }, 60_000);

  test.each(
    KILLED.map(
      ({ at, done, isThere, line }, i) => [line, done, isThere, at, i] as const
    )
  )(
    "after the line '%s', with %s done of the next step: the worktree is there: %p",
    (_, __, isThere, at, i) => {
      const end = ends[i];

      expect(end?.said).toBe("");
      expect(end?.isKilled).toBe(true);
      expect(end?.written).toEqual(LINES.slice(0, at));
      expect(end?.aside).toEqual([]);
      expect(end?.isKnown).toBe(isThere);
      expect(end?.locked).toEqual([]);
      expect(existsSync(path.join(end?.tree ?? "", "a.txt"))).toBe(isThere);
      expect(end?.status).toBe("");
      expect(end?.summary).toMatchObject({
        state: "ready",
        last: { run: "a-run" },
      });
      expect(end?.next).toMatchObject({ code: 0, out: "" });
      expect(end?.after.err).not.toContain("was stopped");
    }
  );

  test("tells the person what became of it", () => {
    const [, moving, clearing] = ends;
    expect(moving?.next.err).toContain("done is back in its place");
    expect(clearing?.next.err).toContain("done is back in its place");
    const forgotten = KILLED.findIndex(({ done }) => done === "forgotten");
    expect(ends[forgotten]?.next.err).toContain("done is cleared now");
  });
});

describe.skipIf(!canLook)("what a clear that was killed left", () => {
  let unlocked: Awaited<ReturnType<typeof killed>>;
  let forgotten: typeof unlocked;
  let cut: typeof unlocked;

  beforeAll(async () => {
    [unlocked, forgotten, cut] = await Promise.all([
      killed({ at: 3, done: "unlocked" }),
      killed({ at: 3, done: "forgotten" }),
      killed({ at: 2, done: "moved" }),
    ]);
  }, 30_000);

  test("is cleared where Git forgot it by itself before it was told to", async () => {
    const { main, own, repo, tree } = unlocked;
    tidyRepo(main);
    const { err } = await cleanCli(own, ["--list"]);

    expect(err).toContain("done is cleared now");
    expect(existsSync(tree)).toBe(false);
    expect(asideIn(repo.trees)).toEqual([]);
  });

  test("waits while a program is at work in it, however long the record grew", async () => {
    const { own, repo } = forgotten;
    const at = new Date().toISOString();
    const step = JSON.stringify({ at, free: null, run: "b", step: "ended" });
    appendFileSync(recordOf(own), `${step}\n`.repeat(1500));

    const [aside = ""] = asideIn(repo.trees);
    sleepIn(own, path.join(repo.trees, aside));
    const held = await cleanCli(own, ["--yes", "--keep", "worktrees"]);
    expect(held.err).toContain("could not be put back or cleared");
    expect(asideIn(repo.trees)).toEqual([aside]);
    expect(recordIn(own).length).toBeLessThan(1100);

    endSleep();
    const free = await cleanCli(own, ["--list"]);
    expect(free.err).toContain("done is cleared now");
    expect(asideIn(repo.trees)).toEqual([]);
  });

  test("is written down on a line of its own where a loss of power cut the last one", async () => {
    const { own } = cut;
    appendFileSync(recordOf(own), '{"step":"mov');
    await cleanCli(own, ["--list"]);

    expect(recordIn(own).map(({ step }) => step)).toEqual([
      "started",
      "moving",
      "stayed",
    ]);
  });
});

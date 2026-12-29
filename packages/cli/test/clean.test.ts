import { beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";

import { lockFile } from "@devbox/machine/lock.ts";
import { Storage } from "@devbox/machine/storage.ts";
import { Effect, Schema } from "effect";

import {
  addTree,
  age,
  canLook,
  cleanCli,
  commit,
  compiledCli,
  filesIn,
  land,
  makeHome,
  makeRepo,
  putCaches,
  putProgram,
} from "./support/clean.ts";
import type { CleanHome } from "./support/clean.ts";
import { write } from "./support/files.ts";
import { makeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { devbox } from "./support/run.ts";
import { writeT3 } from "./support/t3.ts";

const homeWithWork = () => {
  const of = makeHome();
  const repo = makeRepo(of, "web");
  const done = addTree(repo, "fix/login");
  commit(done, { "one.txt": "1" });
  commit(done, { "two.txt": "2" });
  land(repo, "squash", "fix/login");
  age(done);
  write(path.join(done, "node_modules", "big.js"), "x".repeat(3_050_000));

  const own = addTree(repo, "feat/own");
  commit(own, { "w.txt": "w" });
  age(own);
  write(path.join(addTree(repo, "feat/env"), ".env"), "K=1");

  writeT3(of.t3, {
    threads: [
      {
        id: "t1",
        title: "Fix the login page",
        archived: true,
        payload: {
          worktreePath: done,
          pullRequests: [{ linkedAt: "2026-12-01T00:00:00Z", number: 41 }],
        },
      },
    ],
  });

  const { dirs } = putCaches(of, ["npm", "go"]);
  write(path.join(of.home, ".cache", "unknown", "a"), "x".repeat(2_000_000));
  mkdirSync(path.join(of.base, "var", "lib", "docker"), { recursive: true });

  return {
    done,
    of,
    own,
    npm: path.join(dirs.npm ?? "", "_cacache", "content-v2"),
  };
};

const rowsOf = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim().replaceAll(/ {2,}/gu, " | "))
    .filter((line) => line !== "");

const outside = (of: CleanHome) =>
  filesIn(of).filter((line) => !line.includes(".devbox-logs"));

const INSTALL = "The next install downloads what it needs";

const LOOKED = [
  "Goes",
  "3.1 MB | 1 finished worktree | Every commit is in the default branch, and nothing else is in them",
  `16.4 KB | Package caches | ${INSTALL}`,
  "16.4 KB | Go's builds | The next build makes them again",
  "Stays",
  "2 worktrees | 1 holds files Git ignores, 1 holds work that is not in the default branch",
  "2 MB | Folders in ~/.cache | devbox does not know who made them",
];

const NAMED = [
  "3.1 MB | web fix/login | squashed, #41, Fix the login page",
  "16.4 KB | npm's cache",
  "web feat/own | Its work is not in the default branch",
  "web feat/env | It has files of its own that Git ignores, such as an .env",
  "2 MB | ~/.cache/unknown",
];

const missing = (rows: readonly string[], text: string) => {
  const there = rowsOf(text);

  return rows.filter((row) => !there.includes(row));
};

describe.skipIf(!canLook)("devbox clean, before a yes", () => {
  let at: ReturnType<typeof homeWithWork>;
  let before: string[] = [];

  beforeAll(() => {
    at = homeWithWork();
    mkdirSync(path.join(at.of.home, ".devbox-logs"));
    before = outside(at.of);
  });

  test("shows what goes and what stays, asks, and takes Enter for a no", async () => {
    const { code, err } = await cleanCli(at.of, [], [""]);

    expect(missing(LOOKED, err)).toEqual([]);
    expect(err).toMatch(
      /^3\.1 MB can come back \d+% of [\d.]+ [GT]B is in use$/mu
    );
    expect(err).toContain("Docker");
    expect(err).toContain("? Clear 3.1 MB? (y/N) no");
    expect(code).toBe(1);
    expect(outside(at.of)).toEqual(before);
  });

  test("stops with 2 where nobody can answer, after it showed the list", async () => {
    const { code, err } = await cleanCli(at.of, []);

    expect(missing(LOOKED, err)).toEqual([]);
    expect(err).toContain(
      "Error: there is no terminal to ask on, so nothing was cleared"
    );
    expect(err).toContain("add --yes");
    expect(code).toBe(2);
    expect(outside(at.of)).toEqual(before);
  });

  test("names each thing with --list, and asks nothing", async () => {
    const { code, err } = await cleanCli(at.of, ["--list"], []);
    expect(missing(NAMED, err)).toEqual([]);
    expect(code).toBe(0);
    expect(outside(at.of)).toEqual(before);
  });

  test.each([
    [["--keep", "worktrees"], ["Clear 32.8 KB?"], "finished worktree"],
    [["--keep", "caches"], ["Clear 3.1 MB?"], "Package caches"],
    [["--keep", "npm", "--keep", "go"], ["Clear 3.1 MB?"], "Package caches"],
    [["--keep", "npm,worktrees"], ["Clear 16.4 KB?"], "finished worktree"],
  ])("leaves a kind out with %p", async (args, [question = ""], left) => {
    const { err } = await cleanCli(at.of, args, ["n"]);
    expect(err).toContain(question);
    expect(err).not.toContain(left);
  });

  test("knows only its own kinds", async () => {
    const { code, err } = await cleanCli(at.of, ["--keep", "ruby", "--yes"]);
    expect(err).toContain('there is no kind "ruby" to keep');
    expect(code).toBe(2);
    expect(outside(at.of)).toEqual(before);
  });

  test("prints JSON for a program, asks nothing, and clears nothing without --yes", async () => {
    const { code, err, out } = await cleanCli(at.of, ["--json"], []);

    const said = readJson(
      Schema.Struct({
        ...Storage.fields,
        lines: Schema.Array(
          Schema.Struct({ kind: Schema.String, name: Schema.String })
        ),
      }),
      out
    );

    expect(said.lines).toEqual([
      { kind: "worktrees", name: "fix/login" },
      { kind: "npm", name: "npm" },
      { kind: "go", name: "go" },
    ]);
    expect(said.goes.map(({ kind }) => kind)).toEqual([
      "worktrees",
      "npm",
      "go",
    ]);
    expect(out).not.toContain(at.of.base);
    expect(err).toContain("--json asks nothing");
    expect(code).toBe(2);
    expect(outside(at.of)).toEqual(before);
  });

  test("waits for another one that is at work", async () => {
    const lock = await Effect.runPromise(
      lockFile(path.join(at.of.home, ".devbox-logs", "clean", "lock"))
    );

    const { code, err } = await cleanCli(at.of, ["--yes"]);
    lock.close();
    expect(err).toContain("devbox clean is at work on this machine already");
    expect(code).toBe(1);
    expect(outside(at.of)).toEqual(before);
  });
});

describe.skipIf(!canLook)("devbox clean, compiled", () => {
  let ran: ReturnType<typeof compiledCli>;

  beforeAll(() => {
    ran = compiledCli(homeWithWork().of, ["--list"]);
  }, 30_000);

  test("reads the sizes as well", () => {
    expect(ran.code).toBe(0);
    expect(missing(NAMED, ran.err)).toEqual([]);
  });
});

describe.skipIf(!canLook)("devbox clean, after a yes", () => {
  test("clears what was shown, says how it went, and has nothing left to clear", async () => {
    const { done, npm, of, own } = homeWithWork();
    const { code, err } = await cleanCli(of, [], ["y"]);

    const rows = rowsOf(err);
    expect(rows.slice(-4, -1)).toEqual([
      "✓ 1 finished worktree",
      "✓ Package caches",
      "✓ Go's builds",
    ]);
    expect(rows.at(-1)).toMatch(/^3\.1 MB came back\. \d+% is in use now$/u);
    expect(code).toBe(0);
    expect(existsSync(done) || existsSync(npm)).toBe(false);
    expect(existsSync(own)).toBe(true);

    const again = await cleanCli(of, [], []);
    expect(again.err).toContain("Nothing to clear.");
    expect(again.code).toBe(0);
  });

  test("clears without a question with --yes, and keeps what --keep names", async () => {
    const { done, npm, of } = homeWithWork();
    const { code } = await cleanCli(of, ["--yes", "--keep", "worktrees"]);

    expect(code).toBe(0);
    expect(existsSync(npm)).toBe(false);
    expect(existsSync(done)).toBe(true);
  });

  test("names what stayed, with the reason", async () => {
    const { of } = homeWithWork();
    putProgram(
      of,
      "npm",
      `[ "$1" = config ] && echo ${path.join(of.home, ".npm")}`
    );
    const { code, err } = await cleanCli(of, ["--yes"]);

    expect(rowsOf(err).slice(-5, -1)).toEqual([
      "✓ 1 finished worktree",
      "! npm's cache stayed",
      "devbox could not tell whether it is safe to clear",
      "✓ Go's builds",
    ]);
    expect(err).not.toContain("✓ Package caches");
    expect(code).toBe(0);
  });

  test("tells a program how it went with --yes --json", async () => {
    const { of } = homeWithWork();
    const { code, out } = await cleanCli(of, ["--yes", "--json"]);
    const { goes, last, state } = readJson(Storage, out);

    expect(goes).toEqual([]);
    expect(state).toBe("ready");
    expect(last?.went.map(({ count, kind }) => [kind, count])).toEqual([
      ["worktrees", 1],
      ["npm", 1],
      ["go", 1],
    ]);
    expect(code).toBe(0);
  });
});

test("devbox clean on a Mac says that it cannot look there yet", async () => {
  const machine = makeMachine({ platform: "darwin" });

  const { code, err } = await devbox(
    { HOME: machine.home },
    ["clean", "--yes"],
    { machine }
  );

  expect(err).toBe("Error: devbox cannot look at a Mac yet\n");
  expect(code).toBe(1);
});

test.each([[{}], [{ HOME: "/home/someone" }]])(
  "a test that gives %p for a home fails, and never sees the real one",
  async (env: Record<string, string>) => {
    const [ran] = await Promise.allSettled([devbox(env, ["clean", "--yes"])]);
    expect(ran.status).toBe("rejected");
  }
);

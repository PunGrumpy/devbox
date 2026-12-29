import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  linkSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import path from "node:path";

import type { Reason } from "@devbox/machine/storage.ts";
import { constVoid } from "effect/Function";

import { ClearRefused } from "../src/clean/clear.ts";
import {
  addTree,
  age,
  asideIn,
  canLook,
  cleanCli,
  clearIn,
  commit,
  endSleep,
  git,
  lockedIn,
  lookIn,
  makeHome,
  makeRepo,
  recordIn,
  sh,
  sleepIn,
  tidyRepo,
} from "./support/clean.ts";
import type { CleanHome } from "./support/clean.ts";
import { write } from "./support/files.ts";

const homeWith = (...names: readonly string[]) => {
  const own = makeHome();
  const repo = makeRepo(own, "app");

  const treeOf = (name: string) => path.join(repo.trees, name, "tree");

  for (const name of names) {
    addTree(repo, name, { at: treeOf(name) });
    write(path.join(treeOf(name), "node_modules", "p", "i.js"), "1");
  }

  return { own, repo, treeOf };
};

const makeVictim = (dir: string) => {
  write(path.join(dir, "keep"), "x");
  write(path.join(dir, "sub", "keep"), "x");
};

const isVictimWhole = (dir: string) =>
  ["keep", path.join("sub", "keep")].every(
    (name) => readFileSync(path.join(dir, name), "utf-8") === "x"
  );

const statusOf = (tree: string) => git(tree, "status", "--porcelain");

const isRepoAt = (tree: string) => existsSync(path.join(tree, "a.txt"));

interface Place {
  readonly of: CleanHome;
  readonly tree: string;
  readonly victim: string;
}

interface Attack {
  readonly name: string;
  readonly comes: "after the look" | "clearing" | "moving";
  readonly does: (at: Place) => void;
  readonly why: Reason | null;
  readonly leaves: (at: Place) => void;
}

const isGone = ({ tree, victim }: Place) => {
  expect(existsSync(tree)).toBe(false);
  expect(isVictimWhole(victim)).toBe(true);
};

const isAsItWas = ({ tree, victim }: Place) => {
  expect(statusOf(tree)).toBe("");
  expect(isVictimWhole(victim)).toBe(true);
};

const holds =
  (name: string, text: string) =>
  ({ tree }: Place) => {
    expect(readFileSync(path.join(tree, name), "utf-8")).toBe(text);
    expect(isRepoAt(tree)).toBe(true);
  };

const ATTACKS: readonly Attack[] = [
  {
    name: "nothing-happens",
    comes: "after the look",
    does: ({ tree }) => {
      age(tree);
    },
    why: null,
    leaves: isGone,
  },
  {
    name: "links-inside",
    comes: "after the look",
    does: ({ tree, victim }) => {
      const inside = path.join(tree, "node_modules");
      symlinkSync(victim, path.join(inside, "folder"));
      symlinkSync(path.join(victim, "keep"), path.join(inside, "file"));
      linkSync(path.join(victim, "keep"), path.join(inside, "same"));
    },
    why: null,
    leaves: isGone,
  },
  {
    name: "sealed-folder-inside",
    comes: "after the look",
    does: ({ tree }) => {
      write(path.join(tree, "node_modules", "sealed", "deep", "a.js"), "1");
      sh("chmod", "-R", "a-w", path.join(tree, "node_modules", "sealed"));
    },
    why: null,
    leaves: isGone,
  },
  {
    name: "unreadable-folder-inside",
    comes: "after the look",
    does: ({ tree }) => {
      const sealed = path.join(tree, "node_modules", "sealed");
      mkdirSync(sealed);
      chmodSync(sealed, 0o000);
    },
    why: "unsure",
    leaves: isAsItWas,
  },
  {
    name: "gone-already",
    comes: "after the look",
    does: ({ tree }) => {
      rmSync(tree, { recursive: true });
    },
    why: "gone",
    leaves: isGone,
  },
  {
    name: "a-commit",
    comes: "after the look",
    does: ({ tree }) => {
      commit(tree, { "n.txt": "n" });
      age(tree);
    },
    why: "unmerged",
    leaves: holds("n.txt", "n"),
  },
  {
    name: "an-edit",
    comes: "after the look",
    does: ({ tree }) => {
      write(path.join(tree, "a.txt"), "mine");
    },
    why: "changed",
    leaves: holds("a.txt", "mine"),
  },
  {
    name: "an-env",
    comes: "after the look",
    does: ({ tree }) => {
      write(path.join(tree, ".env"), "K=1");
    },
    why: "own-files",
    leaves: holds(".env", "K=1"),
  },
  {
    name: "another-branch",
    comes: "after the look",
    does: ({ tree }) => {
      git(tree, "switch", "-q", "-c", "other");
      age(tree);
    },
    why: "changed",
    leaves: isAsItWas,
  },
  {
    name: "used-again",
    comes: "after the look",
    does: ({ tree }) => {
      age(tree, new Date());
    },
    why: "recent",
    leaves: isAsItWas,
  },
  {
    name: "a-folder-of-the-same-kind",
    comes: "after the look",
    does: ({ tree }) => {
      sh("cp", "-a", tree, `${tree}.copy`);
      renameSync(tree, `${tree}.mine`);
      renameSync(`${tree}.copy`, tree);
    },
    why: "replaced",
    leaves: ({ tree }) => {
      expect(isRepoAt(tree) && isRepoAt(`${tree}.mine`)).toBe(true);
    },
  },
  {
    name: "a-process-enters",
    comes: "moving",
    does: ({ of, tree }) => {
      sleepIn(of, path.join(tree, "node_modules", "p"));
    },
    why: "in-use",
    leaves: isAsItWas,
  },
  {
    name: "an-env-is-written",
    comes: "moving",
    does: ({ tree }) => {
      write(path.join(tree, ".env"), "K=1");
    },
    why: "own-files",
    leaves: holds(".env", "K=1"),
  },
  {
    name: "a-file-is-written",
    comes: "moving",
    does: ({ tree }) => {
      write(path.join(tree, "new.ts"), "x");
    },
    why: "changed",
    leaves: ({ tree }) => {
      expect(statusOf(tree)).toBe("?? new.ts");
    },
  },
  {
    name: "a-commit-is-made",
    comes: "moving",
    does: ({ tree }) => {
      git(tree, "commit", "-q", "--allow-empty", "-m", "new");
    },
    why: "changed",
    leaves: ({ tree }) => {
      expect(git(tree, "log", "-1", "--format=%s")).toBe("new");
    },
  },
  {
    name: "a-lock-is-put",
    comes: "moving",
    does: ({ tree }) => {
      git(tree, "worktree", "lock", tree);
    },
    why: "locked",
    leaves: isAsItWas,
  },
  {
    name: "it-becomes-a-link",
    comes: "moving",
    does: ({ tree, victim }) => {
      renameSync(tree, `${tree}.mine`);
      symlinkSync(victim, tree);
    },
    why: "replaced",
    leaves: ({ tree, victim }) => {
      expect(isVictimWhole(victim) && isVictimWhole(tree)).toBe(true);
      expect(isRepoAt(`${tree}.mine`)).toBe(true);
    },
  },
  {
    name: "another-folder-takes-its-place",
    comes: "moving",
    does: ({ tree, victim }) => {
      renameSync(tree, `${tree}.mine`);
      renameSync(victim, tree);
    },
    why: "replaced",
    leaves: ({ tree }) => {
      expect(isVictimWhole(tree)).toBe(true);
      expect(isRepoAt(`${tree}.mine`)).toBe(true);
    },
  },
  {
    name: "the-folder-above-becomes-a-link",
    comes: "moving",
    does: ({ tree, victim }) => {
      const above = path.dirname(tree);
      renameSync(above, `${above}.mine`);
      makeVictim(path.join(victim, "tree"));
      symlinkSync(victim, above);
    },
    why: "unsure",
    leaves: ({ tree, victim }) => {
      const above = `${path.dirname(tree)}.mine`;
      expect(isVictimWhole(victim) && isVictimWhole(tree)).toBe(true);
      expect(isRepoAt(path.join(above, "tree"))).toBe(true);
      expect(asideIn(above)).toEqual([]);
    },
  },
  {
    name: "git-forgets-what-it-does-not-find",
    comes: "clearing",
    does: ({ of }) => {
      tidyRepo(path.join(of.home, "code", "app"));
    },
    why: null,
    leaves: isGone,
  },
  {
    name: "its-old-name-is-taken",
    comes: "clearing",
    does: ({ tree }) => {
      makeVictim(tree);
    },
    why: "unsure",
    leaves: ({ tree }) => {
      expect(isVictimWhole(tree)).toBe(true);
      expect(asideIn(path.dirname(tree))).toHaveLength(1);
    },
  },
];

const othersIn = (refs: string) =>
  refs.split("\n").filter((line) => !line.endsWith("a-commit-is-made"));

describe.skipIf(!canLook)("a worktree that is cleared", () => {
  let of: ReturnType<typeof homeWith>;
  let ran: Awaited<ReturnType<typeof clearIn>>;
  let refs = "";

  const placeOf = (name: string) =>
    ({
      of: of.own,
      tree: of.treeOf(name),
      victim: path.join(of.own.base, "victims", name),
    }) satisfies Place;

  beforeAll(async () => {
    of = homeWith(...ATTACKS.map(({ name }) => name));
    const { list } = await lookIn(of.own);
    const lines = list.lines.map(({ name }) => name);
    expect(lines.toSorted()).toEqual(
      ATTACKS.map(({ name }) => name).toSorted()
    );

    for (const { comes, does, name } of ATTACKS) {
      makeVictim(placeOf(name).victim);

      if (comes === "after the look") {
        does(placeOf(name));
      }
    }

    refs = git(of.repo.main, "for-each-ref");

    of.own.onLine = ({ name, step }) => {
      const attack = ATTACKS.find((each) => each.name === name);

      if (attack?.comes === step) {
        attack.does(placeOf(attack.name));
      }
    };

    ran = await clearIn(of.own, { list: list.list, lines: "worktrees" });
    of.own.onLine = constVoid;
  }, 30_000);

  afterAll(() => {
    sh("chmod", "-R", "u+rwx", of.own.base);
    endSleep();
  });

  test.each(ATTACKS.map(({ comes, name, why }) => [name, comes, why] as const))(
    "%s, %s: %s",
    (name, _, why) => {
      expect(ran.said[name]).toBe(why);
      ATTACKS.find((each) => each.name === name)?.leaves(placeOf(name));
    }
  );

  test("leaves nothing aside but what could not go back", () => {
    const left = ATTACKS.flatMap(({ name }) => {
      const above = path.dirname(placeOf(name).tree);

      return existsSync(above) ? asideIn(above) : [];
    });

    expect(left).toHaveLength(1);
  });

  test("leaves a lock on what could not go back, and on what a person locked", () => {
    expect(lockedIn(of.repo).toSorted()).toEqual([
      "a-lock-is-put",
      "its-old-name-is-taken",
    ]);
  });

  test("does not even move what the second look keeps", () => {
    const moved = recordIn(of.own).flatMap(({ name, step }) =>
      step === "moving" ? [name] : []
    );

    const kept = [
      "gone-already",
      "a-commit",
      "an-edit",
      "an-env",
      "another-branch",
      "used-again",
      "a-folder-of-the-same-kind",
    ];

    expect(moved.filter((name) => kept.includes(name ?? ""))).toEqual([]);
    expect(moved).toHaveLength(ATTACKS.length - kept.length);
  });

  test("sums up what went and what stayed", () => {
    const { last, summary } = ran;
    const { length: went } = ATTACKS.filter(({ why }) => why === null);
    expect(last.went).toEqual([
      { back: last.back, count: went, kind: "worktrees" },
    ]);
    expect(last.back).toBeGreaterThan(0);
    expect(last.stayed).toHaveLength(5);
    expect(last.stayedCount).toBe(ATTACKS.length - went);
    expect(summary).toMatchObject({ last, back: 0, goes: [], state: "ready" });
  });

  test("changes no branch but the ones the attacks did", () => {
    const now = git(of.repo.main, "for-each-ref");
    expect(othersIn(now)).toEqual(othersIn(refs));
  });

  test("comes back with the command in the record", () => {
    const { tree } = placeOf("nothing-happens");

    const moving = recordIn(of.own).find(
      ({ name, step }) => step === "moving" && name === "nothing-happens"
    );

    sh("sh", "-c", moving?.again ?? "");
    expect(statusOf(tree)).toBe("");
    expect(git(tree, "branch", "--show-current")).toBe("nothing-happens");
  });

  test("goes back under its name with the next run, once the name is free", async () => {
    const { tree } = placeOf("its-old-name-is-taken");
    rmSync(tree, { recursive: true });
    tidyRepo(of.repo.main);
    const { code, err } = await cleanCli(of.own, ["--list"]);

    expect(err).toContain("its-old-name-is-taken is back in its place");
    expect(code).toBe(0);
    expect(asideIn(path.dirname(tree))).toEqual([]);
    expect(statusOf(tree)).toBe("");
    expect(lockedIn(of.repo)).toEqual(["a-lock-is-put"]);
  });
});

const MADE_UP = [
  ["nothing", ""],
  ["a kind twice", "worktrees,worktrees"],
  ["a line twice", "1,1"],
  ["a line of a kind that is named", "worktrees,1"],
  ["a line that is not there", "3"],
  ["a kind of which nothing goes", "npm"],
  ["a kind nobody knows", "docker"],
  ["a kind that only stays", "sessions"],
  ["a word for all", "*"],
  ["line zero", "0"],
  ["a line below zero", "-1"],
  ["a line written long", "01"],
  ["a line as a fraction", "1.0"],
  ["a line as a power", "1e0"],
  ["a line past the largest", "1000"],
  ["a space", "1, 2"],
  ["an end that is open", "1,"],
  ["a line break", "1\n"],
  ["a path", "/etc"],
  ["a path that climbs", "../../victim"],
  ["a command", "1;true"],
  [
    "more than a list can hold",
    Array.from({ length: 5000 }, () => "1").join(","),
  ],
] as const;

describe.skipIf(!canLook)("a request that is made up", () => {
  let of: ReturnType<typeof homeWith>;
  let list = "";

  beforeAll(async () => {
    of = homeWith("one", "two");
    list = await newList();
  });

  const newList = async () => {
    const looked = await lookIn(of.own);

    return looked.list.list;
  };

  const refusal = async (asked: { list: string; lines: string }) => {
    const [refused] = await Promise.allSettled([clearIn(of.own, asked)]);

    expect(refused?.status === "rejected" && refused.reason).toBeInstanceOf(
      ClearRefused
    );

    expect(existsSync(of.treeOf("one")) && existsSync(of.treeOf("two"))).toBe(
      true
    );
  };

  test.each(MADE_UP)("is refused whole: %s", async (_, lines) => {
    await refusal({ list, lines });
  });

  test.each([
    ["none", ""],
    ["one that is not a name", "newest"],
    ["one of zeros", "0".repeat(24)],
  ])("is refused for the name of a list: %s", async (_, name) => {
    await refusal({ list: name, lines: "1" });
  });

  test("is refused for a list that is not the newest", async () => {
    const old = list;
    list = await newList();
    await refusal({ list: old, lines: "1" });
  });
});

describe.skipIf(!canLook)("two clears at once", () => {
  test("do not meet: one goes on, and one is refused", async () => {
    const { own, treeOf } = homeWith("done");
    const { list } = await lookIn(own);
    const asked = { list: list.list, lines: "1" };

    const both = await Promise.allSettled([
      clearIn(own, asked),
      clearIn(own, asked),
    ]);

    expect(both.map(({ status }) => status).toSorted()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(existsSync(treeOf("done"))).toBe(false);
  });
});

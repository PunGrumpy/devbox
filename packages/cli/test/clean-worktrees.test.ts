import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  appendFileSync,
  chmodSync,
  mkdirSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import type { Merged, Reason } from "@devbox/machine/storage.ts";
import { constVoid } from "effect/Function";

import {
  addTree,
  age,
  canLook,
  clearIn,
  commit,
  filesIn,
  git,
  land,
  linesOf,
  lookIn,
  makeHome,
  makeRepo,
  sh,
  putCaches,
} from "./support/clean.ts";
import type { Repo } from "./support/clean.ts";
import { write } from "./support/files.ts";
import type { FakeThread } from "./support/t3.ts";
import { writeT3 } from "./support/t3.ts";

const of = makeHome();

const running: Bun.Subprocess[] = [];

const threads: FakeThread[] = [];

interface Case<Is> {
  readonly name: string;
  readonly make: (repo: Repo, tree: string) => void;
  readonly is: Is;
  readonly branch?: boolean;
  readonly isYoung?: boolean;
}

const run = (tree: string, ...argv: readonly string[]) => {
  running.push(Bun.spawn([...argv], { cwd: tree, stdout: "ignore" }));
};

const withThread = (tree: string, thread: Omit<FakeThread, "id">) => {
  threads.push({
    id: `thread-${threads.length}`,
    ...thread,
    payload: { worktreePath: tree, ...thread.payload },
  });
};

const FINISHED: readonly Case<Merged>[] = [
  { name: "nothing-done", is: "no-commits", make: constVoid },
  {
    name: "merged",
    is: "ancestor",
    make: (repo, tree) => {
      commit(tree, { "merged.txt": "m" });
      land(repo, "merge", "merged");
    },
  },
  {
    name: "squashed",
    is: "squashed",
    make: (repo, tree) => {
      commit(tree, { "s1.txt": "1" });
      commit(tree, { "s2.txt": "2" });
      land(repo, "squash", "squashed");
    },
  },
  {
    name: "rebased",
    is: "rebased",
    make: (repo, tree) => {
      commit(tree, { "r1.txt": "1" });
      commit(tree, { "r2.txt": "2" });
      commit(repo.main, { "between.txt": "b" });
      land(repo, "rebase", "rebased");
    },
  },
  {
    name: "synced-then-squashed",
    is: "squashed",
    make: (repo, tree) => {
      commit(tree, { "y1.txt": "1" });
      commit(repo.main, { "other.txt": "o" });
      git(repo.main, "push", "-q");
      git(tree, "fetch", "-q");
      git(tree, "merge", "-q", "--no-edit", "origin/main");
      commit(tree, { "y2.txt": "2" });
      land(repo, "squash", "synced-then-squashed");
    },
  },
  {
    name: "squashed-beside-other-changes",
    is: "same",
    make: (repo, tree) => {
      commit(tree, { "a.txt": linesOf(60, { 30: "mine" }) });
      commit(repo.main, { "a.txt": linesOf(60, { 28: "theirs" }) });
      commit(repo.main, { "a.txt": linesOf(60, { 28: "theirs", 30: "mine" }) });
      git(repo.main, "push", "-q");
    },
  },
  {
    name: "squashed-and-reverted",
    is: "squashed",
    make: (repo, tree) => {
      commit(tree, { "v1.txt": "v" });
      commit(tree, { "v2.txt": "v" });
      land(repo, "squash", "squashed-and-reverted");
      git(repo.main, "revert", "--no-edit", "HEAD");
      git(repo.main, "push", "-q");
    },
  },
  { name: "on-no-branch", is: "no-commits", branch: false, make: constVoid },
  {
    name: "built",
    is: "no-commits",
    make: (_, tree) => {
      write(path.join(tree, "node_modules", "x", ".env"), "a package's own");
      write(path.join(tree, "dist", "a.js"), "1");
    },
  },
  {
    name: "same-env",
    is: "no-commits",
    make: (repo, tree) => {
      write(path.join(repo.main, ".env.same"), "KEY=1");
      write(path.join(tree, ".env.same"), "KEY=1");
      write(path.join(tree, "dist", ".env.example"), "KEY=");
    },
  },
  {
    name: "settled-thread",
    is: "no-commits",
    make: (_, tree) => {
      withThread(tree, { payload: { settledOverride: "settled" } });
      withThread(tree, { archived: true });
      withThread(tree, { deleted: true });
    },
  },
];

const STAYS: readonly Case<readonly Reason[]>[] = [
  {
    name: "own-work",
    is: ["unmerged"],
    make: (_, tree) => {
      commit(tree, { "o.txt": "o" });
    },
  },
  {
    name: "one-more-commit",
    is: ["unmerged"],
    make: (repo, tree) => {
      commit(tree, { "q1.txt": "q" });
      land(repo, "squash", "one-more-commit");
      commit(tree, { "q2.txt": "q" });
    },
  },
  {
    name: "own-lines-in-a-file-that-changed",
    is: ["unmerged"],
    make: (repo, tree) => {
      commit(tree, { "a.txt": linesOf(60, { 50: "mine" }) });
      commit(repo.main, {
        "a.txt": linesOf(60, { 5: "theirs", 28: "theirs", 30: "mine" }),
      });
      git(repo.main, "push", "-q");
    },
  },
  {
    name: "own-mode-on-a-file-that-changed",
    is: ["unmerged"],
    make: (repo, tree) => {
      const lines = { 5: "theirs", 28: "theirs", 30: "mine", 40: "both" };
      chmodSync(path.join(tree, "a.txt"), 0o755);
      commit(tree, { "a.txt": linesOf(60, lines) });
      commit(repo.main, { "a.txt": linesOf(60, { ...lines, 55: "theirs" }) });
      git(repo.main, "push", "-q");
    },
  },
  {
    name: "work-in-a-merge",
    is: ["unmerged"],
    make: (repo, tree) => {
      commit(tree, { "m1.txt": "1" });
      const one = git(tree, "rev-parse", "HEAD");
      commit(repo.main, { "before.txt": "b" });
      git(tree, "merge", "-q", "--no-commit", "--no-ff", "main");
      commit(tree, { "m2.txt": "only in the merge" });
      git(repo.main, "cherry-pick", one);
      git(repo.main, "push", "-q");
    },
  },
  {
    name: "cancels-out",
    is: ["unmerged", "unbranched"],
    branch: false,
    make: (_, tree) => {
      commit(tree, { "c.txt": "work" });
      git(tree, "rm", "-q", "c.txt");
      git(tree, "commit", "-qm", "undo");
    },
  },
  {
    name: "squashed-from-no-branch",
    is: ["unbranched"],
    branch: false,
    make: (repo, tree) => {
      commit(tree, { "d1.txt": "1" });
      commit(tree, { "d2.txt": "2" });
      land(repo, "squash", git(tree, "rev-parse", "HEAD"));
    },
  },
  {
    name: "left-a-commit-behind",
    is: ["unbranched"],
    make: (_, tree) => {
      git(tree, "switch", "-q", "--detach");
      commit(tree, { "t.txt": "work" });
      git(tree, "switch", "-q", "left-a-commit-behind");
    },
  },
  {
    name: "left-a-commit-nobody-can-read",
    is: ["unsure"],
    make: (repo, tree) => {
      git(tree, "switch", "-q", "--detach");
      commit(tree, { "u.txt": "work" });
      const lost = git(tree, "rev-parse", "HEAD");
      git(tree, "switch", "-q", "left-a-commit-nobody-can-read");

      const [folder, file] = [lost.slice(0, 2), lost.slice(2)];
      const object = path.join(repo.main, ".git", "objects", folder, file);
      sh("chmod", "u+w", object);
      writeFileSync(object, "junk");
    },
  },
  {
    name: "edited",
    is: ["changed"],
    make: (_, tree) => {
      appendFileSync(path.join(tree, "a.txt"), "x");
    },
  },
  {
    name: "new-file",
    is: ["changed"],
    make: (_, tree) => {
      write(path.join(tree, "n.txt"), "x");
    },
  },
  {
    name: "staged",
    is: ["changed"],
    make: (_, tree) => {
      write(path.join(tree, "n.txt"), "x");
      git(tree, "add", "n.txt");
    },
  },
  ...["--assume-unchanged", "--skip-worktree"].map((flag) => ({
    name: `hidden${flag}`,
    is: ["changed"] as const,
    make: (_: Repo, tree: string) => {
      git(tree, "update-index", flag, "a.txt");
      appendFileSync(path.join(tree, "a.txt"), "x");
    },
  })),
  {
    name: "stashed",
    is: ["stashed"],
    make: (_, tree) => {
      appendFileSync(path.join(tree, "a.txt"), "x");
      git(tree, "stash", "push", "-q");
    },
  },
  {
    name: "own-env",
    is: ["own-files"],
    make: (_, tree) => {
      write(path.join(tree, ".env.local"), "KEY=1");
    },
  },
  {
    name: "other-env",
    is: ["own-files"],
    make: (repo, tree) => {
      write(path.join(repo.main, ".env.other"), "KEY=1");
      write(path.join(tree, ".env.other"), "KEY=2");
    },
  },
  {
    name: "database-in-dist",
    is: ["own-files"],
    make: (_, tree) => {
      write(path.join(tree, "dist", "state", "app.sqlite"), "x");
    },
  },
  {
    name: "unknown-folder",
    is: ["own-files"],
    make: (_, tree) => {
      write(path.join(tree, "data", "x"), "x");
    },
  },
  {
    name: "repo-in-dist",
    is: ["own-files"],
    make: (_, tree) => {
      git(tree, "init", "-q", path.join("dist", "inner"));
      write(path.join(tree, "dist", "inner", "x"), "x");
    },
  },
  {
    name: "sealed-in-dist",
    is: ["unsure"],
    make: (_, tree) => {
      mkdirSync(path.join(tree, "dist", "sealed"), { recursive: true });
      write(path.join(tree, "dist", "a.js"), "1");
      chmodSync(path.join(tree, "dist", "sealed"), 0o000);
    },
  },
  {
    name: "process-in-it",
    is: ["in-use"],
    make: (_, tree) => {
      run(tree, "sleep", "60");
    },
  },
  {
    name: "file-open",
    is: ["in-use"],
    make: (repo, tree) => {
      run(repo.main, "tail", "-f", path.join(tree, "a.txt"));
    },
  },
  {
    name: "open-thread",
    is: ["thread-open"],
    make: (_, tree) => {
      withThread(tree, { archived: true });
      withThread(tree, {});
    },
  },
  {
    name: "settled-and-running",
    is: ["thread-open"],
    make: (_, tree) => {
      withThread(tree, {
        payload: { settledOverride: "settled" },
        runs: [{ status: "running" }],
      });
    },
  },
  { name: "young", is: ["recent"], isYoung: true, make: constVoid },
  {
    name: "locked",
    is: ["locked"],
    make: (repo, tree) => {
      git(repo.main, "worktree", "lock", tree);
    },
  },
  {
    name: "rebasing",
    is: ["mid-merge"],
    make: (_, tree) => {
      const gitdir = git(tree, "rev-parse", "--absolute-git-dir");
      mkdirSync(path.join(gitdir, "rebase-merge"));
    },
  },
  {
    name: "with-submodule",
    is: ["submodules"],
    make: (repo, tree) => {
      git(tree, "submodule", "--quiet", "add", repo.remote, "sub");
      git(tree, "commit", "-qm", "sub");
      land(repo, "merge", "with-submodule");
    },
  },
  {
    name: "index-unreadable",
    is: ["unsure"],
    make: (_, tree) => {
      const gitdir = git(tree, "rev-parse", "--absolute-git-dir");
      writeFileSync(path.join(gitdir, "index"), "junk");
    },
  },
];

const EVERY = [...FINISHED, ...STAYS];

const lone = (
  name: string,
  is: readonly Reason[],
  make: (repo: Repo, tree: string) => void
) => ({ name, is, make });

const OF_THEIR_OWN = [
  lone("hides-new-files", ["changed"], ({ main }, tree) => {
    git(main, "config", "status.showUntrackedFiles", "no");
    write(path.join(tree, "n.txt"), "x");
  }),
  lone("merged-and-not-pushed", ["unmerged"], ({ main }, tree) => {
    commit(tree, { "l.txt": "l" });
    git(main, "merge", "-q", "--no-ff", "-m", "m", "merged-and-not-pushed");
  }),
  lone("remote-rewritten", ["unmerged"], ({ main }, tree) => {
    commit(tree, { "w.txt": "w" });
    git(main, "merge", "-q", "--no-ff", "-m", "m", "remote-rewritten");
    git(main, "push", "-q");
    git(main, "push", "-q", "--force", "origin", "main~1:main");
  }),
  lone("remote-gone", ["unsure"], ({ remote }) => {
    renameSync(remote, `${remote}.gone`);
  }),
  lone("no-remote", ["no-default-branch"], ({ main }) => {
    git(main, "remote", "remove", "origin");
  }),
  lone("folder-gone", ["gone"], (_, tree) => {
    rmSync(tree, { recursive: true });
  }),
  lone("folder-is-a-link", ["misplaced"], (_, tree) => {
    renameSync(tree, `${tree}.real`);
    symlinkSync(`${tree}.real`, tree);
  }),
  lone("reached-through-a-link", ["misplaced"], ({ trees }) => {
    renameSync(trees, `${trees}.real`);
    symlinkSync(`${trees}.real`, trees);
  }),
  lone("another-repo-stands-there", ["misplaced"], ({ main, trees }, tree) => {
    const other = path.join(trees, "other");
    git(main, "clone", "-q", main, `${main}-2`);
    git(`${main}-2`, "worktree", "add", "-q", "-b", "x", other);
    rmSync(tree, { recursive: true });
    renameSync(other, tree);
    age(tree);
  }),
] as const;

let found: Awaited<ReturnType<typeof lookIn>>;

const wayOf = (name: string) =>
  found.list.lines.find((line) => line.name === name)?.merged ?? null;

const whyOf = (name: string) =>
  found.stays.find((stay) => stay.name === name)?.why ?? null;

describe.skipIf(!canLook)("which worktrees are finished", () => {
  beforeAll(async () => {
    rmSync(path.join(of.base, "proc"), { recursive: true });
    symlinkSync("/proc", path.join(of.base, "proc"));
    const repo = makeRepo(of, "app");

    for (const { branch, isYoung = false, make, name } of EVERY) {
      const tree = addTree(repo, name, { branch });
      make(repo, tree);

      age(tree, isYoung ? new Date() : undefined);
    }

    for (const { make, name } of OF_THEIR_OWN) {
      const own = makeRepo(of, name);
      const tree = addTree(own, name);
      make(own, tree);

      if (name.startsWith("merged") || name === "remote-rewritten") {
        age(tree);
      }
    }

    writeT3(of.t3, { threads });
    found = await lookIn(of);
  }, 30_000);

  afterAll(() => {
    sh("chmod", "-R", "u+rwx", of.base);

    for (const each of running) {
      each.kill();
    }
  });

  test.each(FINISHED.map(({ is, name }) => [name, is] as const))(
    "%s goes: %s",
    (name, is) => {
      expect(wayOf(name)).toBe(is);
    }
  );

  test.each(
    [...STAYS, ...OF_THEIR_OWN].map(({ is, name }) => [name, is] as const)
  )("%s stays: %p", (name, is) => {
    expect(whyOf(name)).toEqual(is);
  });
});

const homeWith = (...names: readonly string[]) => {
  const own = makeHome();
  const repo = makeRepo(own, "app");

  return { own, repo, trees: names.map((name) => addTree(repo, name)) };
};

const staysIn = ({ stays }: Awaited<ReturnType<typeof lookIn>>) =>
  stays
    .filter(({ kind }) => kind === "worktrees")
    .map(({ count, name, why }) => ({ count, name, why }));

describe.skipIf(!canLook)("what cannot be read", () => {
  test("a database of T3 Code that cannot be read keeps every worktree", async () => {
    const { own } = homeWith("one", "two");
    write(path.join(own.t3, "userdata", "statev2.sqlite"), "junk");
    const looked = await lookIn(own);

    expect(looked.list.lines).toEqual([]);

    expect(staysIn(looked)).toEqual([
      { count: 1, name: "one", why: ["unsure"] },
      { count: 1, name: "two", why: ["unsure"] },
    ]);
  });

  test("a database of T3 Code that is gone keeps the worktrees T3 Code made", async () => {
    const { own, repo } = homeWith("mine");
    addTree(repo, "theirs", {
      at: path.join(own.t3, "worktrees", "app", "theirs"),
    });
    const looked = await lookIn(own);

    expect(looked.list.lines.map(({ name }) => name)).toEqual(["mine"]);

    expect(staysIn(looked)).toEqual([
      { count: 1, name: "theirs", why: ["unsure"] },
    ]);
  });

  test("a repo whose worktrees Git cannot list keeps them all, by their number", async () => {
    const { own, repo } = homeWith("one", "two");
    writeFileSync(path.join(repo.main, ".git", "config"), "[junk");

    expect(staysIn(await lookIn(own))).toEqual([
      { count: 2, name: "app", why: ["unsure"] },
    ]);
  });

  test("a table of processes that cannot be read keeps every worktree", async () => {
    const { own } = homeWith("one");
    rmSync(path.join(own.base, "proc"), { recursive: true });

    expect(staysIn(await lookIn(own))).toEqual([
      { count: 1, name: "one", why: ["unsure"] },
    ]);
  });
});

test.skipIf(!canLook)("a worktree of another user stays", async () => {
  const { own } = homeWith("one");
  own.uid = (process.getuid?.() ?? 0) + 1;

  expect(staysIn(await lookIn(own))).toEqual([
    { count: 1, name: "one", why: ["not-yours"] },
  ]);
});

const PROGRAMS = [
  "core.fsmonitor",
  "core.pager",
  "core.editor",
  "core.sshCommand",
  "diff.external",
  "filter.evil.clean",
  "filter.evil.smudge",
  "filter.evil.process",
  "gpg.program",
  "remote.origin.uploadpack",
];

const HOOKS = [
  "post-checkout",
  "post-index-change",
  "pre-auto-gc",
  "reference-transaction",
];

describe.skipIf(!canLook)("looking", () => {
  test("changes no file and runs no program that a repo names, nor does clearing", async () => {
    const { own, repo, trees } = homeWith("done", "edited", "own-work", "both");
    const [done = "", edited = "", work = "", both = ""] = trees;
    commit(both, { "a.txt": linesOf(60, { 30: "mine" }) });
    commit(repo.main, { "a.txt": linesOf(60, { 28: "theirs" }) });
    commit(repo.main, { "a.txt": linesOf(60, { 28: "theirs", 30: "mine" }) });
    git(repo.main, "push", "-q");
    commit(work, { "w.txt": "w" });
    appendFileSync(path.join(edited, "a.txt"), "x");
    appendFileSync(path.join(repo.main, "new.txt"), "x");

    const other = path.join(own.base, "other");
    git(own.base, "clone", "-q", repo.remote, other);
    commit(other, { "later.txt": "w" });
    git(other, "push", "-q");

    const mark = path.join(own.base, "ran");

    for (const name of PROGRAMS) {
      git(repo.main, "config", name, `touch ${mark}-${name}; cat`);
    }

    const hooks = path.join(own.base, "hooks");
    git(repo.main, "config", "core.hooksPath", hooks);
    git(repo.main, "config", "log.showSignature", "true");

    for (const hook of HOOKS) {
      write(path.join(hooks, hook), `#!/bin/sh\ntouch ${mark}-${hook}\n`);
      chmodSync(path.join(hooks, hook), 0o755);
    }

    write(
      path.join(repo.main, ".git", "info", "attributes"),
      "* filter=evil diff=evil\n"
    );

    utimesSync(path.join(done, "a.txt"), 1, 1);
    writeT3(own.t3);
    putCaches(own);
    age(both);

    mkdirSync(path.join(own.home, ".devbox-logs"));
    const before = filesIn(own);
    const looked = await lookIn(own);
    const after = filesIn(own);

    expect(after).toEqual(before);
    expect(
      looked.list.lines
        .filter(({ kind }) => kind === "worktrees")
        .map(({ merged, name }) => [name, merged])
    ).toEqual([
      ["both", "same"],
      ["done", "no-commits"],
    ]);

    const { list } = looked.list;
    const { said } = await clearIn(own, { list, lines: "worktrees" });
    expect(said).toEqual({ both: null, done: null });

    expect(
      readdirSync(own.base).filter((name) => name.startsWith("ran"))
    ).toEqual([]);
  });
});

import { mkdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";

import { Schema } from "effect";
import { constVoid } from "effect/Function";

import { clearIn, git, lookIn } from "./clean.ts";
import type { CleanHome } from "./clean.ts";
import { readJson } from "./json.ts";

const Killing = Schema.Struct({
  at: Schema.Number,
  done: Schema.Literals([
    "nothing",
    "moved",
    "forgotten",
    "half-deleted",
    "package-moved",
  ]),
  base: Schema.String,
  home: Schema.String,
  t3: Schema.String,
  env: Schema.Record(Schema.String, Schema.String),
  main: Schema.String,
  tree: Schema.String,
  bun: Schema.String,
});

/**
 * A run to kill as it goes on: right after the line `at` of its record, with so much of the next step
 * `done`. The script this file is takes one as JSON.
 */
export type Killing = typeof Killing.Type;

const run = async ({ at, bun, done, env, main, tree, ...home }: Killing) => {
  const of: CleanHome = {
    ...home,
    env: { ...env },
    onLine: constVoid,
    processes: [{ pid: 1, argv: ["/sbin/init"] }],
  };

  const { list } = await lookIn(of);
  let written = 0;
  let aside = "";

  const moved = () => path.join(path.dirname(tree), aside);

  const next = {
    nothing: constVoid,
    moved: () => {
      renameSync(tree, moved());
    },
    forgotten: () => {
      git(main, "worktree", "remove", tree);
    },
    "half-deleted": () => {
      git(main, "worktree", "remove", tree);
      rmSync(path.join(moved(), "a.txt"));
    },
    "package-moved": () => {
      const [name] = list.lines.flatMap(({ target }) =>
        target.is === "packages" ? target.names : []
      );

      mkdirSync(path.join(bun, aside));
      renameSync(path.join(bun, name ?? ""), path.join(bun, aside, "package"));
    },
  } satisfies Record<Killing["done"], () => void>;

  of.onLine = (line) => {
    written += 1;
    aside = line.aside ?? aside;

    if (written === at) {
      next[done]();
      process.kill(process.pid, "SIGKILL");
    }
  };

  await clearIn(of, {
    list: list.list,
    lines: list.lines.map(({ line }) => line).join(","),
  });
};

if (import.meta.main) {
  await run(readJson(Killing, process.argv[2] ?? ""));
}

import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Reason } from "@devbox/machine/storage.ts";
import { Effect } from "effect";

import { itself, orNull } from "./folder.ts";
import { git, linesOf, mainOf, partsOf } from "./git.ts";
import type { Tree } from "./repos.ts";

const MADE_AGAIN = new Set([
  ".DS_Store",
  ".cache",
  ".eslintcache",
  ".gradle",
  ".mypy_cache",
  ".next",
  ".nuxt",
  ".nyc_output",
  ".output",
  ".parcel-cache",
  ".pytest_cache",
  ".ruff_cache",
  ".svelte-kit",
  ".swc",
  ".terraform",
  ".tox",
  ".turbo",
  ".venv",
  ".vite",
  "__pycache__",
  "build",
  "coverage",
  "dist",
  "next-env.d.ts",
  "node_modules",
  "out",
  "playwright-report",
  "storybook-static",
  "target",
  "test-results",
  "venv",
]);

const MADE_AGAIN_ENDING = /\.(?:tsbuildinfo|pyc|log)$/u;

const INSTALLED = new Set(["node_modules", "site-packages"]);

const DEAR = new Set([
  ".dev.vars",
  ".env",
  ".git",
  ".netrc",
  ".npmrc",
  "credentials",
  "credentials.json",
]);

const DEAR_START = /^(?:\.env\.|\.dev\.vars\.|id_(?:rsa|ed25519|ecdsa))/u;

const DEAR_ENDING =
  /\.(?:sqlite3?|db|dump|sql|pem|key|p12|pfx|kdbx|tfstate|bak)$/u;

const EXAMPLE = /\.(?:example|sample|template|defaults?)$/u;

const isMadeAgain = (file: string) =>
  file.split("/").some((part) => MADE_AGAIN.has(part)) ||
  MADE_AGAIN_ENDING.test(file);

const isDear = (named: string) => {
  const name = named.toLowerCase();

  return (
    DEAR.has(name) ||
    (!EXAMPLE.test(name) && (DEAR_START.test(name) || DEAR_ENDING.test(name)))
  );
};

const LARGEST_COMPARED = 5_000_000;

const sizeOf = (file: string) => {
  const stat = itself(file);

  return stat?.isFile() === true && stat.size <= LARGEST_COMPARED
    ? stat.size
    : null;
};

const hasTwin = (file: string, twin: string | null) => {
  if (itself(file)?.isSymbolicLink() === true) {
    return true;
  }

  const size = sizeOf(file);

  if (twin === null || size === null || sizeOf(twin) !== size) {
    return false;
  }

  return orNull(() => readFileSync(file).equals(readFileSync(twin))) === true;
};

type OfItsOwn = Extract<Reason, "own-files" | "unsure"> | null;

const ofItsOwn = (dir: string, ignored: string, main: string | null) => {
  const built = isMadeAgain(ignored);
  const left = [ignored];

  while (left.length > 0) {
    const file = left.pop() ?? ignored;
    const name = path.basename(file);
    const at = path.join(dir, file);

    if (itself(at)?.isDirectory() === true && !(built && name === ".git")) {
      const inner =
        built && INSTALLED.has(name) ? [] : orNull(() => readdirSync(at));

      if (inner === null) {
        return "unsure" satisfies OfItsOwn;
      }

      left.push(...inner.map((each) => `${file}/${each}`));
    } else if (
      (!built || isDear(name)) &&
      !hasTwin(at, main === null ? null : path.join(main, file))
    ) {
      return "own-files" satisfies OfItsOwn;
    }
  }

  return null;
};

const PROGRAMS = String.raw`^filter\..*\.(clean|smudge|process|required)$`;

const noFilters = (common: string) =>
  Effect.map(
    git([
      `--git-dir=${common}`,
      "config",
      "--name-only",
      "-z",
      "--get-regexp",
      PROGRAMS,
    ]),
    ({ stdout }) => partsOf(stdout).flatMap((name) => ["-c", `${name}=`])
  );

const STASHED_ON = /\b[Oo]n (?<branch>[^:]+):/u;

const hasStash = (stashes: string, branch: string) =>
  linesOf(stashes).some(
    (line) => STASHED_ON.exec(line)?.groups?.branch === branch
  );

const HIDDEN = /^(?:[a-z]|S) /u;

const SUBMODULE = /^\S 160000 /u;

const inFolder = (dir: string, entry: string) =>
  path.join(dir, entry.slice(entry.indexOf("\t") + 1));

const isHidden = (dir: string, entry: string) =>
  HIDDEN.test(entry) && itself(inFolder(dir, entry)) !== null;

const isFilled = (dir: string) =>
  (orNull(() => readdirSync(dir)) ?? []).length > 0;

const isFilledModule = (dir: string, entry: string) =>
  SUBMODULE.test(entry) && isFilled(inFolder(dir, entry));

/**
 * Why what is in a worktree keeps it: a change, a stash, a submodule, or an ignored file that no build
 * makes again and that the project's own folder has no copy of. `dir` is where its folder stands now.
 * While it is being cleared its repo has another place in mind, so Git is told both.
 */
export const contentsOf = (
  tree: Tree & { readonly gitdir: string },
  dir: string
) =>
  Effect.gen(function* () {
    const off = yield* noFilters(tree.common);

    const inIt = (args: readonly string[]) =>
      git([...off, ...args], {
        cwd: dir,
        env: { GIT_DIR: tree.gitdir, GIT_WORK_TREE: dir },
      });

    const [status, tracked, ignored, stashes] = yield* Effect.all(
      [
        inIt([
          "status",
          "--porcelain=v2",
          "-z",
          "--untracked-files=all",
          "--ignore-submodules=dirty",
          "--no-renames",
        ]),
        inIt(["ls-files", "-v", "--stage", "-z"]),
        inIt([
          "ls-files",
          "--others",
          "--ignored",
          "--exclude-standard",
          "--directory",
          "-z",
        ]),
        git([`--git-dir=${tree.common}`, "stash", "list", "--format=%gs"]),
      ],
      { concurrency: "unbounded" }
    );

    const why = new Set<Reason>();
    const asked = [status, tracked, ignored, stashes];

    if (asked.some(({ code, stderr }) => code !== 0 || stderr.trim() !== "")) {
      why.add("unsure");
    }

    const entries = partsOf(tracked.stdout);

    if (status.stdout !== "" || entries.some((entry) => isHidden(dir, entry))) {
      why.add("changed");
    }

    if (tree.branch !== null && hasStash(stashes.stdout, tree.branch)) {
      why.add("stashed");
    }

    if (
      isFilled(path.join(tree.gitdir, "modules")) ||
      entries.some((entry) => isFilledModule(dir, entry))
    ) {
      why.add("submodules");
    }

    for (const each of partsOf(ignored.stdout)) {
      const own = ofItsOwn(dir, each.replace(/\/$/u, ""), mainOf(tree.common));

      if (own !== null) {
        why.add(own);
      }
    }

    return why;
  });

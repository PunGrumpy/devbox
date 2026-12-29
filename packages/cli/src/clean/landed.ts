import path from "node:path";

import type { Reason } from "@devbox/machine/storage.ts";
import { Effect, FileSystem, Option } from "effect";

import { textOf } from "./folder.ts";
import { git, linesOf, mainOf, partsOf } from "./git.ts";
import { runQuietly } from "./quiet.ts";

const REMOTE_MS = 30_000;

const FETCH_MS = 120_000;

/** Where the default branch of a repo is, as its remote gave it just now. */
interface Base {
  readonly sha: string;
  /** A repo of devbox's own that reads the objects of the real one and writes none there. */
  readonly beside: string;
  readonly firstParents: ReadonlySet<string>;
  /** Each commit that a branch, a tag or the past of a branch names in the real repo. */
  readonly held: ReadonlySet<string>;
}

export type Asked =
  | { readonly base: Base; readonly why: null }
  | {
      readonly base: null;
      readonly why: Extract<Reason, "unsure" | "no-default-branch">;
    };

const NOT_THE_USERS = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
};

const besideRan = (beside: string, args: readonly string[], stdin = "") =>
  git([`--git-dir=${beside}`, ...args], { env: NOT_THE_USERS, stdin });

const remoteOf = (common: string) =>
  Effect.map(
    git([`--git-dir=${common}`, "config", "--get", "remote.origin.url"]),
    ({ stdout }) => {
      const url = stdout.trim();

      return url === "" || url.includes(":") || path.isAbsolute(url)
        ? url
        : path.resolve(mainOf(common) ?? common, url);
    }
  );

const THERE = "there";

const reaching = (url: string) =>
  Effect.map(
    git(["config", "--global", "--get", "core.sshCommand"]),
    ({ stdout }) => ({
      GIT_CONFIG_COUNT: "1",
      GIT_CONFIG_KEY_0: `remote.${THERE}.url`,
      GIT_CONFIG_VALUE_0: url,
      GIT_SSH_COMMAND: `${stdout.trim() || "ssh"} -o BatchMode=yes -o ConnectTimeout=10`,
    })
  );

const madeBeside = (common: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const dir = yield* fs.makeTempDirectoryScoped();

    const { stdout } = yield* git([
      `--git-dir=${common}`,
      "rev-parse",
      "--show-object-format",
    ]);

    yield* besideRan(dir, [
      "init",
      "--quiet",
      "--bare",
      "--template=",
      `--object-format=${stdout.trim()}`,
    ]);

    yield* fs.makeDirectory(path.join(dir, "objects", "info"), {
      recursive: true,
    });

    yield* fs.writeFileString(
      path.join(dir, "objects", "info", "alternates"),
      `${path.join(common, "objects")}\n`
    );

    return dir;
  });

const heldIn = (common: string) =>
  Effect.map(
    Effect.all([
      git([`--git-dir=${common}`, "for-each-ref", "--format=%(objectname)"]),
      git([
        `--git-dir=${common}`,
        "log",
        "--walk-reflogs",
        "--format=%H",
        "--branches",
      ]),
    ]),
    (ran) => new Set(ran.flatMap(({ stdout }) => linesOf(stdout)))
  );

const HEAD = /^(?<sha>[0-9a-f]{40,64})\tHEAD$/mu;

const refused = (why: "unsure" | "no-default-branch") =>
  ({ why, base: null }) satisfies Asked;

/**
 * Asks the remote of a repo where its default branch is. The repo's own settings have no say in it,
 * but for the address. Commits the repo lacks come to one beside it, so nothing is written in the
 * real one. They stay in the pack they came in, since unpacking sets the time of each object that the
 * real one has too. The address is not put on the command line, since one can hold a token.
 */
export const askRemote = (common: string) =>
  Effect.gen(function* () {
    const url = yield* remoteOf(common);

    if (url === "") {
      return refused("no-default-branch");
    }

    const env = yield* reaching(url);

    const said = yield* git(["ls-remote", THERE, "HEAD"], {
      env,
      timeoutMs: REMOTE_MS,
    });

    const sha = HEAD.exec(said.stdout)?.groups?.sha;

    if (said.code !== 0 || sha === undefined) {
      return refused(said.code === 0 ? "no-default-branch" : "unsure");
    }

    const beside = yield* madeBeside(common);
    const known = yield* besideRan(beside, ["cat-file", "-e", sha]);

    if (known.code !== 0) {
      yield* git(
        [
          ["-c", "fetch.unpackLimit=1", "-c", "transfer.unpackLimit=1"],
          [`--git-dir=${beside}`, "fetch", "--quiet", "--no-tags"],
          ["--no-auto-maintenance", THERE, sha],
        ].flat(),
        { env, timeoutMs: FETCH_MS }
      );
    }

    const walked = yield* besideRan(beside, [
      "rev-list",
      "--first-parent",
      sha,
    ]);

    return walked.code === 0
      ? ({
          why: null,
          base: {
            beside,
            sha,
            firstParents: new Set(linesOf(walked.stdout)),
            held: yield* heldIn(common),
          },
        } satisfies Asked)
      : refused("unsure");
  }).pipe(Effect.option, Effect.map(Option.getOrElse(() => refused("unsure"))));

const countOf = (beside: string, args: readonly string[], stdin?: string) =>
  Effect.map(
    besideRan(beside, ["rev-list", "--count", ...args], stdin),
    ({ code, stdout }) => (code === 0 ? Number(stdout.trim()) : null)
  );

const isRebased = ({ beside, sha }: Base, head: string) =>
  Effect.gen(function* () {
    const merges = yield* countOf(beside, ["--merges", `${sha}..${head}`]);

    if (merges !== 0) {
      return false;
    }

    const { code, stdout } = yield* besideRan(beside, ["cherry", sha, head]);
    const commits = linesOf(stdout);

    return (
      code === 0 &&
      commits.length > 0 &&
      commits.every((line) => line.startsWith("-"))
    );
  });

const PATCH = [
  "--patch",
  "--no-ext-diff",
  "--no-textconv",
  "--no-renames",
  "--full-index",
  "--binary",
];

const patchIds = (beside: string, args: readonly string[], stdin = "") =>
  Effect.map(
    runQuietly(
      [
        "sh",
        "-c",
        'git "$@" | git patch-id --stable',
        "sh",
        `--git-dir=${beside}`,
        ...args,
      ],
      {
        stdin,
        env: { ...NOT_THE_USERS, GIT_LITERAL_PATHSPECS: "1" },
      }
    ),
    ({ stdout }) => linesOf(stdout).map((line) => line.split(" ", 1)[0])
  );

const isSquashed = (
  { beside, sha }: Base,
  { files, from, head }: { from: string; head: string; files: string[] }
) =>
  Effect.gen(function* () {
    const [mine] = yield* patchIds(beside, ["diff-tree", ...PATCH, from, head]);

    const theirs = yield* patchIds(
      beside,
      [
        "log",
        "--first-parent",
        "-m",
        "--format=commit %H",
        ...PATCH,
        "--stdin",
      ],
      [`${from}..${sha}`, "--", ...files, ""].join("\n")
    );

    return mine !== undefined && theirs.includes(mine);
  });

const RAW =
  /^:(?<before>\d+) (?<after>\d+) (?<was>[0-9a-f]+) (?<is>[0-9a-f]+) /u;

interface Differing {
  readonly before: string;
  readonly after: string;
  readonly was: string;
  readonly is: string;
}

const differing = (beside: string, from: string, to: string) =>
  Effect.map(
    besideRan(beside, [
      "diff-tree",
      "-r",
      "--raw",
      "--no-renames",
      "--no-abbrev",
      "-z",
      from,
      to,
    ]),
    ({ code, stdout }) => {
      const parts = partsOf(stdout);
      const files = new Map<string, Differing>();

      for (const [index, part] of parts.entries()) {
        const found = RAW.exec(part)?.groups;
        const file = parts[index + 1];

        if (found !== undefined && file !== undefined) {
          const { after = "", before = "", is = "", was = "" } = found;
          files.set(file, { after, before, is, was });
        }
      }

      return code === 0 && files.size * 2 === parts.length ? files : null;
    }
  );

// WARNING: `git merge-tree` would say this for all files at once, but it changes the time of objects in the real repo.
const MERGED_IN = `
  own=$(mktemp -d "$GIT_DIR/merge.XXXXXX") && cd "$own" &&
  git cat-file blob "$1" >theirs && git cat-file blob "$2" >was &&
  git cat-file blob "$3" >is &&
  git merge-file --stdout --quiet theirs was is >merged &&
  [ "$(git hash-object --no-filters merged)" = "$1" ]
`;

const isMergedIn = (
  beside: string,
  { other, own }: { readonly other: Differing; readonly own: Differing }
) =>
  Effect.map(
    runQuietly(["sh", "-c", MERGED_IN, "sh", other.is, own.was, own.is], {
      env: { ...NOT_THE_USERS, GIT_DIR: beside },
    }),
    ({ code }) => code === 0
  );

const isSame = (
  { beside, sha }: Base,
  head: string,
  mine: ReadonlyMap<string, Differing>
) =>
  Effect.gen(function* () {
    const theirs = yield* differing(beside, head, sha);

    if (theirs === null) {
      return false;
    }

    const both = [...mine].flatMap(([file, own]) => {
      const other = theirs.get(file);

      return other === undefined ? [] : [{ own, other }];
    });

    const isModeThere = both.every(
      ({ other, own }) => own.after === other.after || own.after === own.before
    );

    if (!isModeThere) {
      return false;
    }

    for (const each of both) {
      if (!(yield* isMergedIn(beside, each))) {
        return false;
      }
    }

    return true;
  });

/** How the work of `head` is in the default branch, or why it cannot be said to be there. */
export const landedIn = (base: Base, head: string) =>
  Effect.gen(function* () {
    const { beside, firstParents, sha } = base;
    const own = yield* countOf(beside, [`${sha}..${head}`]);

    if (own === null) {
      return "unsure" as const;
    }

    if (own === 0) {
      return firstParents.has(head)
        ? ("no-commits" as const)
        : ("ancestor" as const);
    }

    if (yield* isRebased(base, head)) {
      return "rebased" as const;
    }

    const shared = yield* besideRan(beside, ["merge-base", sha, head]);
    const from = shared.stdout.trim();

    const changed = yield* differing(beside, from, head);

    if (changed === null || changed.size === 0) {
      return "unmerged" as const;
    }

    const files = [...changed.keys()];

    if (yield* isSquashed(base, { files, from, head })) {
      return "squashed" as const;
    }

    return (yield* isSame(base, head, changed))
      ? ("same" as const)
      : ("unmerged" as const);
  });

/**
 * Whether a commit that a worktree was at is on no branch and not in the default branch, so that it
 * goes with the worktree, or null when that cannot be told.
 */
export const isAlone = (
  { beside, firstParents, held, sha }: Base,
  gitdir: string,
  head: string
) =>
  Effect.gen(function* () {
    const past = linesOf(textOf(path.join(gitdir, "logs", "HEAD")) ?? "")
      .flatMap((line) => line.split(" ", 2))
      .filter((each) => !/^0+$/u.test(each));

    const loose = [...new Set([head, ...past])].filter(
      (each) => !held.has(each) && !firstParents.has(each)
    );

    if (loose.length === 0) {
      return false;
    }

    const lost = yield* countOf(
      beside,
      ["--ignore-missing", "--stdin"],
      [...loose, ...[...held, sha].map((each) => `^${each}`), ""].join("\n")
    );

    return lost === null ? null : lost > 0;
  });

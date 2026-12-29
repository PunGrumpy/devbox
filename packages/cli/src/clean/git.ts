import { devNull } from "node:os";
import path from "node:path";

import { Locations } from "@devbox/machine/locations.ts";
import { Effect } from "effect";

import { realOf, textOf } from "./folder.ts";
import { runQuietly } from "./quiet.ts";

const GIT_MS = 60_000;

const LOOKING_ONLY = [
  ["core.fsmonitor", "false"],
  ["core.hooksPath", devNull],
  ["core.untrackedCache", "false"],
  ["core.quotePath", "false"],
  ["core.fileMode", "true"],
  ["core.ignoreStat", "false"],
  ["core.trustctime", "true"],
  ["core.checkStat", "default"],
  ["diff.external", ""],
  ["diff.ignoreSubmodules", "none"],
  ["status.showUntrackedFiles", "all"],
].flatMap(([name, value]) => ["-c", `${name}=${value}`]);

const GIT_ENV = {
  GIT_OPTIONAL_LOCKS: "0",
  GIT_TERMINAL_PROMPT: "0",
  GIT_NO_LAZY_FETCH: "1",
  GIT_LITERAL_PATHSPECS: "1",
  GIT_ALLOW_PROTOCOL: "file:git:http:https:ssh",
};

interface GitOptions {
  readonly cwd?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly stdin?: string;
  readonly timeoutMs?: number;
}

/**
 * Runs Git so that it changes nothing and runs no program a repo names in its settings, nor obeys one
 * of them that hides a change.
 */
export const git = (
  args: readonly string[],
  { cwd = "/", env = {}, timeoutMs = GIT_MS, ...options }: GitOptions = {}
) =>
  Effect.gen(function* () {
    const { home } = yield* Locations;

    return yield* runQuietly(["git", ...LOOKING_ONLY, ...args], {
      ...options,
      cwd,
      timeoutMs,
      env: { ...GIT_ENV, HOME: home, ...env },
    });
  });

export const linesOf = (text: string) =>
  text.split("\n").filter((line) => line !== "");

export const partsOf = (text: string) =>
  text.split("\0").filter((part) => part !== "");

/** The folder of a worktree's own that a `.git` file names, or null. */
export const gitdirOf = (dir: string) => {
  const named = /^gitdir: (?<gitdir>.+)$/mu.exec(
    textOf(path.join(dir, ".git")) ?? ""
  )?.groups?.gitdir;

  return named === undefined ? null : path.resolve(dir, named);
};

/** The folder of a repo that all its worktrees share, seen from one of them or from the repo itself, or null. */
export const commonOf = (dir: string) => {
  const gitdir = gitdirOf(dir);

  if (gitdir === null) {
    return textOf(path.join(dir, ".git", "HEAD")) === null
      ? null
      : realOf(path.join(dir, ".git"));
  }

  const common = textOf(path.join(gitdir, "commondir"))?.trim();

  return common === undefined ? null : realOf(path.resolve(gitdir, common));
};

/** The project's own folder, or null for a bare repo. */
export const mainOf = (common: string) =>
  path.basename(common) === ".git" ? path.dirname(common) : null;

export const repoName = (common: string) =>
  path.basename(mainOf(common) ?? common, ".git");

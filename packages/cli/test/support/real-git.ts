import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { git } from "./clean.ts";
import { commitOf } from "./projects.ts";
import type { Server } from "./projects.ts";

/** A repo on this disk that git itself reads, and the commit each of its branches is at. */
export interface RealRepo {
  readonly commits: ReadonlyMap<string, string>;
  readonly remote: string;
}

/** Makes a repo in `base` with a commit of its own on each of `branches`. */
export const realRepo = (base: string, branches: readonly string[]) => {
  const work = path.join(base, "work");
  const remote = path.join(base, "web.git");
  mkdirSync(work);
  git(work, "init", "--quiet", "--initial-branch=main");

  const commits = branches.map((branch, i) => {
    writeFileSync(path.join(work, "Dockerfile"), commitOf(String(i)));
    git(work, "add", "Dockerfile");
    git(work, "commit", "--quiet", "--message", `version ${i}`);
    git(work, "branch", "--", branch);

    return [branch, git(work, "rev-parse", "HEAD")] as const;
  });

  git(work, "clone", "--quiet", "--mirror", work, remote);

  return { remote, commits: new Map(commits) } satisfies RealRepo;
};

/** Has the machine run git for real, as devboxd asks for it, and find `repo` at each of `urls`. */
export const withRealGit = (
  { m }: Server,
  { remote }: RealRepo,
  urls: readonly string[]
) => {
  const { respond } = m;

  const settings = [
    ["protocol.file.allow", "always"],
    ["uploadpack.allowAnySHA1InWant", "true"],
    ...urls.map((url) => [`url.${remote}.insteadOf`, url] as const),
  ] as const;

  const given = {
    GIT_CONFIG_COUNT: String(settings.length),
    ...Object.fromEntries(
      settings.map(([key], i) => [`GIT_CONFIG_KEY_${i}`, key] as const)
    ),
    ...Object.fromEntries(
      settings.map(([, value], i) => [`GIT_CONFIG_VALUE_${i}`, value] as const)
    ),
  };

  m.respond = (argv, env = {}) => {
    if (argv[0] !== "git" && argv[5] !== "git") {
      return respond(argv, env);
    }

    const ran = Bun.spawnSync([...argv], {
      cwd: "/",
      env: { ...process.env, ...env, ...given },
    });

    return {
      code: ran.exitCode,
      stderr: ran.stderr.toString(),
      stdout: ran.stdout.toString(),
    };
  };
};

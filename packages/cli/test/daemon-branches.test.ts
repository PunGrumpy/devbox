import { beforeAll, describe, expect, test } from "bun:test";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { headOf, NO_PROMPT } from "@devbox/daemon/deploy/docker.ts";
import { projectAskOf } from "@devbox/machine/project.ts";
import type { ProjectSpec } from "@devbox/machine/project.ts";
import { Effect, Result } from "effect";

import { seeded } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import { makeMachine } from "./support/host.ts";
import { daemon, deployed, serverWith, WEB } from "./support/projects.ts";
import { realRepo, withRealGit } from "./support/real-git.ts";
import type { RealRepo } from "./support/real-git.ts";
import { runWith } from "./support/run.ts";

const PRIVATE_URL = "git@git.example.com:example/web.git";

const REAL = [
  "fix/#1284-login",
  "renovate/@types/node",
  "feature/c++-build",
  "#1284",
  "@me/new",
  "+x",
  "a#b@c+d",
] as const;

const REFUSED = [
  "@",
  "a@{1}",
  "@{-1}",
  "a..b",
  "a.lock",
  "a.lock/b",
  "a/.b",
  "a/",
  "a.",
  "a//b",
  "/a",
  "-a",
  "--upload-pack=id",
  "HEAD",
  "a b",
  "a\nb",
  "+refs/heads/*:refs/heads/*",
  "main\0",
] as const;

const lettersOf = (text: string) =>
  Array.from({ length: text.length }, (_, i) => text.charAt(i));

const SAFE = [
  ...lettersOf("abZ09_####@@@@++++..//--"),
  ".lock",
  "HEAD",
  "refs/heads/",
];

const PIECES = [
  ...SAFE,
  ...lettersOf("{}~^:?*[]\\$`;|&'\"<>()!%= \n\t\0é"),
  "@{",
  "@{-1}",
  "--upload-pack=",
  "$(id)",
];

const nameFrom = (random: Random) => {
  const pieces: readonly [string, ...string[]] = random.chance(0.8)
    ? ["a", ...SAFE]
    : ["a", ...PIECES];

  return Array.from({ length: 1 + random.int(7) }, () =>
    random.pick(pieces)
  ).join("");
};

const NAMES = [
  ...new Set([
    ...REAL,
    ...REFUSED,
    ...Array.from({ length: 1500 }, (_, seed) => nameFrom(seeded(seed))),
  ]),
];

const on = (branch: string, url: string = WEB.source.url) =>
  ({
    ...WEB,
    source: { branch, url, kind: "repo", follow: false },
  }) satisfies ProjectSpec;

const isTaken = (branch: string) =>
  Result.isSuccess(
    projectAskOf({ spec: JSON.stringify(on(branch)), by: "octocat" })
  );

const TAKEN = NAMES.filter(isTaken);

const gitTakes = async (branch: string) =>
  (await Bun.spawn(["git", "check-ref-format", "--branch", branch], {
    cwd: "/",
    stderr: "ignore",
    stdout: "ignore",
  }).exited) === 0;

const refusedByGit = async (names: readonly string[]) => {
  const left = [...names];
  const refused: string[] = [];

  const work: () => Promise<void> = async () => {
    const name = left.pop();

    if (name === undefined) {
      return;
    }

    if (!(await gitTakes(name))) {
      refused.push(name);
    }

    await work();
  };

  await Promise.all(Array.from({ length: 16 }, work));

  return refused;
};

describe("a branch a machine takes", () => {
  test("may have #, @ and + in it", () => {
    expect(REAL.filter((name) => !isTaken(name))).toEqual([]);
  });

  test("is none that git refuses, and none that could be an option", async () => {
    expect(REFUSED.filter(isTaken)).toEqual([]);
    expect(TAKEN.length).toBeGreaterThan(300);
    expect(TAKEN.filter((name) => name.startsWith("-"))).toEqual([]);
    expect(await refusedByGit(TAKEN)).toEqual([]);
  });

  test("reaches git whole, as the one last argument", async () => {
    const m = makeMachine();
    m.respond = () => ({ code: 2, stderr: "", stdout: "" });

    await runWith(
      m,
      Effect.forEach(
        TAKEN,
        (name) => Effect.ignore(headOf(on(name).source, NO_PROMPT)),
        { discard: true }
      )
    );

    expect(m.calls).toEqual(
      TAKEN.map((name) => [
        "git",
        "-c",
        "credential.helper=",
        "ls-remote",
        "--exit-code",
        "--",
        `${WEB.source.url}.git`,
        `refs/heads/${name}`,
      ])
    );
  });
});

describe("a project on a branch with #, @ or + in its name, read by git itself", () => {
  let repo: RealRepo = { commits: new Map(), remote: "" };

  beforeAll(() => {
    repo = realRepo(makeMachine().base, REAL);
  });

  test.each(
    REAL.flatMap((branch) =>
      [`${WEB.source.url}.git`, PRIVATE_URL].map(
        (url) => [branch, url] as const
      )
    )
  )("is built from the commit %s is at, from %s", async (branch, url) => {
    const server = serverWith();
    withRealGit(server, repo, [url]);
    const { value } = await deployed(server, on(branch, url));

    expect(value.source.branch).toBe(branch);
    expect(value.releases[0]).toMatchObject({
      of: repo.commits.get(branch) ?? "the test made no such branch",
      outcome: "deployed",
      why: null,
    });
  });
});

test.each(["HEAD", "a/.b", "a.lock/b"])(
  "a project once set to %s, which git refuses, is still there after an update",
  async (branch) => {
    const server = serverWith();
    const record = path.join(server.state, "projects/web.json");
    await deployed(server);
    writeFileSync(
      record,
      readFileSync(record, "utf-8").replace(
        '"branch":"main"',
        `"branch":${JSON.stringify(branch)}`
      )
    );

    const { value } = await daemon(server, (hub) => hub.project());

    expect(value.source.branch).toBe(branch);
  }
);

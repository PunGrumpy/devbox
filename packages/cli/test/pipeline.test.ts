import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Schema } from "effect";

import { readJson } from "./support/json.ts";

const ROOT = path.join(import.meta.dir, "../../..");
const WORKFLOWS = path.join(ROOT, ".github/workflows");

const Step = Schema.Struct({
  name: Schema.optional(Schema.String),
  run: Schema.optional(Schema.String),
  uses: Schema.optional(Schema.String),
});

const Job = Schema.Struct({
  if: Schema.optional(Schema.String),
  name: Schema.String,
  needs: Schema.optional(Schema.Array(Schema.String)),
  steps: Schema.Array(Step),
  strategy: Schema.optional(
    Schema.Struct({
      matrix: Schema.Struct({
        include: Schema.Array(Schema.Struct({ name: Schema.String })),
      }),
    })
  ),
});

const Workflow = Schema.Struct({ jobs: Schema.Record(Schema.String, Job) });

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf-8");

const jobsOf = (file: string) =>
  Object.values(
    Schema.decodeUnknownSync(Workflow)(
      Bun.YAML.parse(read(`.github/workflows/${file}`))
    ).jobs
  );

const ci = jobsOf("ci.yml");

const commandOf = (job: string, start: string) =>
  ci
    .find(({ name }) => name === job)
    ?.steps.find(({ name }) => name?.startsWith(start) === true)?.run ?? "";

const REQUIRED_ON_MAIN = [
  "Build",
  "CLI / macos-latest",
  "Changeset",
  "Check",
  "Daemon / ubuntu-latest",
  "Deploy / ubuntu-latest",
  "Server / ubuntu-latest",
  "Test",
  "Typecheck",
  "Verify",
  "Worker / ubuntu-latest",
];

describe("the checks a pull request needs", () => {
  test("each have a job, under the name main asks for", () => {
    const names = new Set(
      ci.flatMap(({ name, strategy }) =>
        strategy === undefined
          ? [name]
          : strategy.matrix.include.map((each) => each.name)
      )
    );

    expect(REQUIRED_ON_MAIN.filter((each) => !names.has(each))).toEqual([]);
  });

  test("are never skipped because the job before them failed or said nothing", () => {
    const after = ci.filter(({ needs }) => needs !== undefined);

    expect(after.length).toBeGreaterThan(0);

    for (const job of after) {
      expect(job.if).toMatch(
        /^\$\{\{ !cancelled\(\) && needs\.scope\.outputs\.machine != 'false' \}\}$/u
      );
    }
  });
});

test("every action is held at a commit, which nobody can move as they can a tag", () => {
  const used = readdirSync(WORKFLOWS).flatMap((file) =>
    jobsOf(file).flatMap(({ steps }) => steps.flatMap(({ uses }) => uses ?? []))
  );

  expect(used.length).toBeGreaterThan(0);
  expect(used.filter((each) => !/@[\da-f]{40}$/u.test(each))).toEqual([]);
});

test("CI installs the Bun that each package names", () => {
  const Root = Schema.Struct({ packageManager: Schema.String });

  const Named = Schema.Struct({
    devEngines: Schema.Struct({
      packageManager: Schema.Struct({ version: Schema.String }),
    }),
  });

  const { packageManager } = readJson(Root, read("package.json"));

  for (const each of ["apps/hub", "apps/site", "packages/cli"]) {
    const { devEngines } = readJson(Named, read(`${each}/package.json`));

    expect(`bun@${devEngines.packageManager.version}`).toBe(packageManager);
  }
});

const repo = mkdtempSync(path.join(tmpdir(), "devbox-pipeline-"));

const git = (...args: readonly string[]) => {
  const ran = Bun.spawnSync(
    ["git", "-c", "user.name=t", "-c", "user.email=t@example.com", ...args],
    { cwd: repo }
  );

  if (!ran.success) {
    throw new Error(`git ${args.join(" ")}: ${ran.stderr.toString()}`);
  }
};

const commit = (files: readonly string[]) => {
  for (const file of files) {
    mkdirSync(path.dirname(path.join(repo, file)), { recursive: true });
    writeFileSync(path.join(repo, file), "changed\n");
  }

  git("add", "--all");
  git("commit", "--quiet", "--message", "change");
};

const checkOutMerge = (
  onMain: readonly string[],
  inPullRequest: readonly string[]
) => {
  git("checkout", "--quiet", "--detach", "start");
  commit(inPullRequest);
  git("tag", "--force", "pull-request");
  git("checkout", "--quiet", "--detach", "start");
  commit(onMain);
  git("merge", "--quiet", "--no-ff", "--message", "merge", "pull-request");
};

const bash = (command: string, env: Readonly<Record<string, string>> = {}) =>
  Bun.spawnSync(["bash", "-e", "-c", command], {
    cwd: repo,
    env: { ...process.env, ...env },
  });

const outputs = mkdtempSync(path.join(tmpdir(), "devbox-pipeline-output-"));

const scopeOf = (...files: readonly string[]) => {
  checkOutMerge(["packages/cli/src/on-main.ts"], files);

  const output = path.join(outputs, "output");
  writeFileSync(output, "");

  const ran = bash(commandOf("Scope", "See"), { GITHUB_OUTPUT: output });

  return ran.success ? readFileSync(output, "utf-8") : ran.stderr.toString();
};

const PAGE = "apps/hub/app/page.tsx";

const NOT_ON_A_MACHINE = [
  PAGE,
  "apps/site/app/page.tsx",
  "docs/hub.md",
  "README.md",
  ".changeset/quiet-owls-sing.md",
];

const ON_A_MACHINE = [
  ".github/workflows/ci.yml",
  "bun.lock",
  "bunfig.toml",
  "daemon.sh",
  "install.sh",
  "package.json",
  "packages/cli/instructions/AGENTS.md",
  "packages/cli/src/hub/worker.ts",
  "packages/daemon/src/main.ts",
  "packages/machine/src/host.ts",
  "scripts/instabox-setup.sh",
  "wrangler.jsonc",
];

const scopes = new Map<string, string>();
const besidePage = new Map<string, string>();
let changeset: ReturnType<typeof bash>;

beforeAll(() => {
  git("init", "--quiet");
  commit(["LICENSE"]);
  git("tag", "start");

  for (const file of [...NOT_ON_A_MACHINE, ...ON_A_MACHINE]) {
    scopes.set(file, scopeOf(file));
  }

  for (const file of ON_A_MACHINE) {
    besidePage.set(file, scopeOf(PAGE, file));
  }

  checkOutMerge(
    [".changeset/quiet-owls-sing.md"],
    ["packages/daemon/src/main.ts"]
  );
  changeset = bash(
    commandOf("Changeset", "Check").replace(
      "packages/daemon/src/release.ts",
      `'${path.join(ROOT, "packages/daemon/src/release.ts")}'`
    )
  );
}, 60_000);

afterAll(() => {
  rmSync(repo, { force: true, recursive: true });
  rmSync(outputs, { force: true, recursive: true });
});

describe("the jobs that install and drive a machine", () => {
  test.each(NOT_ON_A_MACHINE)("are skipped for %s", (file) => {
    expect(scopes.get(file)).toBe("machine=false\n");
  });

  test.each(ON_A_MACHINE)(
    "run for %s, also beside a change to the page",
    (file) => {
      expect(scopes.get(file)).toBe("");
      expect(besidePage.get(file)).toBe("");
    }
  );
});

test("a changeset main got since does not count as the pull request's own", () => {
  expect(changeset.stderr.toString()).toContain("adds no changeset");
  expect(changeset.exitCode).toBe(1);
});

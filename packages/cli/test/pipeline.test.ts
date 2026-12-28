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
  run: Schema.optional(Schema.String),
  uses: Schema.optional(Schema.String),
});

const Job = Schema.Struct({
  if: Schema.optional(Schema.String),
  name: Schema.optional(Schema.String),
  needs: Schema.optional(Schema.Array(Schema.String)),
  "runs-on": Schema.String,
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
  Object.entries(
    Schema.decodeUnknownSync(Workflow)(
      Bun.YAML.parse(read(`.github/workflows/${file}`))
    ).jobs
  ).flatMap(([id, job]) =>
    (job.strategy?.matrix.include ?? [{ name: job.name ?? id }]).map(
      ({ name }) => ({ ...job, id, name })
    )
  );

const ci = jobsOf("ci.yml");

const commandWith = (jobs: typeof ci, part: string) =>
  jobs
    .flatMap(({ steps }) => steps)
    .find(({ run }) => run?.includes(part) === true)?.run ??
  `echo 'no step has ${part}' >&2; exit 99`;

const partsOf = (condition = "") =>
  condition
    .replace(/^\$\{\{(?<inside>.*)\}\}$/u, "$<inside>")
    .split("&&")
    .map((each) => each.trim())
    .filter((each) => each !== "")
    .toSorted();

const UNLESS_SCOPE_SAID_NO = [
  "!cancelled()",
  "needs.scope.outputs.machine != 'false'",
];

const REQUIRED_ON_MAIN = {
  Build: [],
  "CLI / macos-latest": UNLESS_SCOPE_SAID_NO,
  Changeset: ["github.event_name == 'pull_request'"],
  Check: [],
  "Daemon / ubuntu-latest": UNLESS_SCOPE_SAID_NO,
  "Deploy / ubuntu-latest": UNLESS_SCOPE_SAID_NO,
  "Server / ubuntu-latest": UNLESS_SCOPE_SAID_NO,
  Test: [],
  Typecheck: [],
  Verify: [],
  "Worker / ubuntu-latest": [],
} satisfies Record<string, readonly string[]>;

describe("a check main requires, which counts as passed when it is skipped", () => {
  test.each(Object.entries(REQUIRED_ON_MAIN))(
    "%s has a job, and nothing else skips it",
    (required, conditions) => {
      const jobs = ci.filter(({ name }) => name === required);

      expect(jobs.map((job) => partsOf(job.if))).toEqual([[...conditions]]);
    }
  );

  test("is narrowed only for a pull request into main", () => {
    const scope = ci.find(({ id }) => id === "scope");

    expect(partsOf(scope?.if)).toEqual(["github.base_ref == 'main'"]);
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

  const ran = bash(commandWith(ci, "machine=false"), { GITHUB_OUTPUT: output });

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
let changesetWithoutBase: ReturnType<typeof bash>;

const checkChangeset = commandWith(ci, "release.ts changeset").replace(
  "packages/daemon/src/release.ts",
  `'${path.join(ROOT, "packages/daemon/src/release.ts")}'`
);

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
  changeset = bash(checkChangeset);
  git("checkout", "--quiet", "--detach", "start");
  changesetWithoutBase = bash(checkChangeset);

  Bun.spawnSync(["bash", "-e", "-c", commandWith(ci, ".engines.bun")], {
    cwd: path.join(ROOT, "packages/cli"),
    env: { ...process.env, GITHUB_OUTPUT: path.join(outputs, "oldest-bun") },
  });
}, 60_000);

afterAll(() => {
  rmSync(repo, { force: true, recursive: true });
  rmSync(outputs, { force: true, recursive: true });
});

test("a job on Linux, which main does not require, runs the CLI on the oldest Bun it promises", () => {
  const Engines = Schema.Struct({
    engines: Schema.Struct({ bun: Schema.String }),
  });

  const { engines } = readJson(Engines, read("packages/cli/package.json"));

  expect(readFileSync(path.join(outputs, "oldest-bun"), "utf-8")).toBe(
    `bun=${engines.bun.replace(">=", "")}\n`
  );

  const job = ci.find(({ id }) => id === "cli-oldest-bun");

  expect(job?.["runs-on"]).toBe("ubuntu-latest");
  expect(Object.keys(REQUIRED_ON_MAIN)).not.toContain(job?.name);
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

test("a changeset check with no base to compare with fails", () => {
  expect(changesetWithoutBase.exitCode).toBe(128);
});

const publish = jobsOf("release.yml").filter(({ steps }) =>
  steps.some(({ run }) => run?.includes("gh release create") === true)
);

const stepWith = (part: string) =>
  publish[0]?.steps.findIndex(({ run }) => run?.includes(part) === true) ?? -1;

describe("the job that publishes a release", () => {
  test("waits for the tests, the build and the arm64 run", () => {
    expect(publish).toHaveLength(1);
    expect(publish[0]?.needs?.toSorted()).toEqual([
      "arm64",
      "build",
      "due",
      "test",
    ]);
  });

  test("runs from main alone, for a release that is due, and not in a dry run", () => {
    expect(partsOf(publish[0]?.if)).toEqual([
      "!inputs.dry_run",
      "github.ref == 'refs/heads/main'",
      "needs.due.outputs.due == 'true'",
    ]);
  });

  test("runs no code of this repo beside a token that can write to it", () => {
    const steps = publish.flatMap((job) => job.steps);

    expect(
      steps.flatMap(({ uses }) => uses ?? []).map((each) => each.split("@")[0])
    ).toEqual(["actions/download-artifact"]);
    expect(steps.filter(({ run }) => /\bbunx?\b/u.test(run ?? ""))).toEqual([]);
  });

  test("checks the binaries and the tags before it publishes", () => {
    expect(stepWith("sha256sum")).toBeGreaterThan(-1);
    expect(stepWith("sha256sum")).toBeLessThan(stepWith("gh release create"));
    expect(stepWith("matching-refs")).toBeGreaterThan(-1);
    expect(stepWith("matching-refs")).toBeLessThan(
      stepWith("gh release create")
    );
  });
});

const sha256 = (text: string) =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex");

const sumsOf = (x64: string) =>
  `${sha256(x64)}  devboxd-linux-x64\n${sha256("arm64")}  devboxd-linux-arm64\n`;

const NOT_ON_LINUX = process.platform !== "linux";

describe.skipIf(NOT_ON_LINUX)("what publish does before it publishes", () => {
  const bin = path.join(outputs, "bin");
  const release = path.join(outputs, "release");
  const ran = new Map<string, number>();

  const checkSums = (x64: string, sums: string, hash: string) => {
    writeFileSync(path.join(release, "devboxd-linux-x64"), x64);
    writeFileSync(path.join(release, "SHA256SUMS"), sums);

    return bash(`cd '${release}'\n${commandWith(publish, "sha256sum")}`, {
      SUMS: hash,
    }).exitCode;
  };

  const checkTags = (gh: string) => {
    writeFileSync(path.join(bin, "gh"), `#!/bin/sh\n${gh}\n`, { mode: 0o755 });

    return bash(commandWith(publish, "matching-refs"), {
      GITHUB_REPOSITORY: "made/up",
      PATH: `${bin}:${process.env.PATH}`,
      TAG: "devboxd-v0.10.0",
    }).exitCode;
  };

  beforeAll(() => {
    mkdirSync(bin, { recursive: true });
    mkdirSync(release, { recursive: true });
    writeFileSync(path.join(release, "devboxd-linux-arm64"), "arm64");

    const built = sumsOf("x64");

    ran.set("as built", checkSums("x64", built, sha256(built)));
    ran.set("binary changed", checkSums("other", built, sha256(built)));
    ran.set(
      "binary and sums changed",
      checkSums("other", sumsOf("other"), sha256(built))
    );
    ran.set("no hash", checkSums("x64", built, ""));
    ran.set("first tag", checkTags("true"));
    ran.set(
      "older tags",
      checkTags("echo devboxd-v0.2.0; echo devboxd-v0.9.1")
    );
    ran.set("same tag", checkTags("echo devboxd-v0.9.1; echo devboxd-v0.10.0"));
    ran.set(
      "newer tag",
      checkTags("echo devboxd-v0.9.1; echo devboxd-v0.11.0")
    );
    ran.set("no answer", checkTags("exit 4"));
  }, 60_000);

  test.each(["as built", "first tag", "older tags"])("passes: %s", (each) => {
    expect(ran.get(each)).toBe(0);
  });

  test.each([
    "binary changed",
    "binary and sums changed",
    "no hash",
    "same tag",
    "newer tag",
    "no answer",
  ])("stops: %s", (each) => {
    expect(ran.get(each)).toBeGreaterThan(0);
  });
});

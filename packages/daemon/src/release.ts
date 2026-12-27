#!/usr/bin/env bun

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

import packageJson from "../package.json" with { type: "json" };

/** What every release tag starts with. */
export const TAG_PREFIX = "devboxd-v";

/** The names daemon.sh downloads, so renaming one breaks every install. */
export const ASSETS = ["devboxd-linux-x64", "devboxd-linux-arm64"] as const;

/** A file a pull request changes, as `git diff --name-status` lists it. */
export interface Change {
  path: string;
  status: "added" | "deleted" | "modified";
}

const change = (file: string, how: Change["status"]) =>
  ({ path: file, status: how }) satisfies Change;

/**
 * The changes in `git diff --name-status` output. A rename is the old path deleted and the new
 * one added, and a copy is the new one added.
 */
export const changesOf = (nameStatus: string) =>
  nameStatus
    .split("\n")
    .filter((line) => line.trim() !== "")
    .flatMap((line) => {
      const [status = "", from = "", to = from] = line.split("\t");
      const kind = status.at(0);

      if (kind === "R") {
        return [change(from, "deleted"), change(to, "added")];
      }

      if (kind === "A" || kind === "C") {
        return [change(to, "added")];
      }

      return [change(from, kind === "D" ? "deleted" : "modified")];
    });

const BUILT_FROM = /^packages\/(?:daemon|machine)\//u;
const CHANGESET = /^\.changeset\/[^/]+\.md$/u;

const isChangeset = (file: string) =>
  CHANGESET.test(file) && file !== ".changeset/README.md";

/**
 * Whether a pull request with these changes needs a changeset and has none. Anything devboxd is
 * built from needs one, except a changelog. An added changeset, even an empty one, is one. A pull
 * request that deletes changesets is the one that versions devboxd, so it passes.
 */
export const missesChangeset = (changes: readonly Change[]) =>
  changes.some(
    ({ path: file }) =>
      BUILT_FROM.test(file) && path.basename(file) !== "CHANGELOG.md"
  ) &&
  !changes.some(
    ({ path: file, status }) => status !== "modified" && isChangeset(file)
  );

/**
 * The notes for `version` in a changelog Changesets wrote: everything under its `## <version>`
 * heading up to the next `## ` heading. Null when the changelog has no such section.
 */
export const notesFor = (changelog: string, version: string) => {
  const lines = changelog.split("\n");
  const start = lines.findIndex((line) => line.trimEnd() === `## ${version}`);

  if (start === -1) {
    return null;
  }

  const section = lines.slice(start + 1);
  const end = section.findIndex((line) => line.startsWith("## "));

  return section
    .slice(0, end === -1 ? undefined : end)
    .join("\n")
    .trim();
};

const VERSION_IN_TAG = /^\d+\.\d+\.\d+(?:-[\w.]+)?$/u;

const isNewer = (tag: string, version: string) => {
  const out = tag.slice(TAG_PREFIX.length);

  return VERSION_IN_TAG.test(out) && Bun.semver.order(out, version) === 1;
};

/**
 * Whether `version` waits to be released: the changelog has notes for it, and no tag names it or a
 * newer one. Once its tag exists the answer is no, so running a release twice publishes once. A
 * run of an older version that is started again after a newer one is out would make it the latest,
 * which is the one every machine downloads.
 */
export const releaseDue = (
  changelog: string,
  version: string,
  tags: readonly string[]
) => {
  const tag = `${TAG_PREFIX}${version}`;

  if (tags.includes(tag)) {
    return { due: false, reason: `${tag} exists, so ${version} is out.` };
  }

  const newer = tags.find((each) => isNewer(each, version));

  if (newer !== undefined) {
    return {
      due: false,
      reason: `${newer} is out, and ${version} is older.`,
    };
  }

  if (notesFor(changelog, version) === null) {
    return {
      due: false,
      reason: `CHANGELOG.md has no section for ${version}, so no release waits.`,
    };
  }

  return { due: true, reason: `${version} has notes and no ${tag} yet.` };
};

const DAEMON = path.resolve(import.meta.dir, "..");
const VERSION = packageJson.version;
const TAG = `${TAG_PREFIX}${VERSION}`;

const changelog = () => {
  const file = path.join(DAEMON, "CHANGELOG.md");

  return existsSync(file) ? readFileSync(file, "utf-8") : "";
};

const run = async (argv: readonly string[]) => {
  const child = Bun.spawn([...argv], {
    cwd: DAEMON,
    stderr: "inherit",
    stdout: "pipe",
  });

  const [stdout, code] = await Promise.all([
    new Response(child.stdout).text(),
    child.exited,
  ]);

  if (code !== 0) {
    throw new Error(`${argv.join(" ")} failed`);
  }

  return stdout;
};

const output = (lines: Record<string, string>) => {
  const text = Object.entries(lines)
    .map(([key, value]) => `${key}=${value}\n`)
    .join("");

  const { GITHUB_OUTPUT } = process.env;

  if (GITHUB_OUTPUT !== undefined) {
    appendFileSync(GITHUB_OUTPUT, text);
  }

  process.stdout.write(text);
};

const sumLine = async (out: string, asset: string) => {
  const bytes = await Bun.file(path.join(out, asset)).arrayBuffer();

  return `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}  ${asset}\n`;
};

const build = async (out: string) => {
  mkdirSync(out, { recursive: true });
  await Promise.all(
    ASSETS.map(
      async (asset) =>
        await run([
          "bun",
          "build",
          "src/main.ts",
          "--compile",
          "--minify",
          `--target=${asset.replace("devboxd", "bun")}`,
          "--outfile",
          path.join(out, asset),
        ])
    )
  );

  const sums = await Promise.all(
    ASSETS.map(async (asset) => await sumLine(out, asset))
  );

  writeFileSync(path.join(out, "SHA256SUMS"), sums.join(""));
  output({
    sums: new Bun.CryptoHasher("sha256").update(sums.join("")).digest("hex"),
    tag: TAG,
    version: VERSION,
  });
};

const due = async () => {
  const listed = await run(["git", "tag", "--list", `${TAG_PREFIX}*`]);

  const { due: isDue, reason } = releaseDue(
    changelog(),
    VERSION,
    listed.split("\n").filter((tag) => tag !== "")
  );

  output({ reason, due: String(isDue), tag: TAG, version: VERSION });
};

const notes = (version: string) => {
  const found = notesFor(changelog(), version);

  if (found === null) {
    process.stderr.write(`CHANGELOG.md has no section for ${version}\n`);
    process.exit(1);
  }

  process.stdout.write(`${found}\n`);
};

const changeset = async () => {
  if (missesChangeset(changesOf(await Bun.stdin.text()))) {
    process.stderr.write(
      "This pull request changes devboxd and adds no changeset.\n" +
        "Run `bun changeset` to say what changed for a devboxd user, or " +
        "`bun changeset add --empty` when nothing in it reaches one.\n"
    );
    process.exit(1);
  }

  process.stdout.write("This pull request needs no more changesets.\n");
};

if (import.meta.main) {
  const [command, argument] = process.argv.slice(2);

  if (command === "build" && argument !== undefined) {
    await build(path.resolve(argument));
  } else if (command === "due" && argument === undefined) {
    await due();
  } else if (command === "notes" && argument !== undefined) {
    notes(argument);
  } else if (command === "changeset" && argument === undefined) {
    await changeset();
  } else {
    process.stderr.write(
      "usage: release.ts build <out directory> | due | notes <version> | changeset < name-status\n"
    );
    process.exit(2);
  }
}

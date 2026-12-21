#!/usr/bin/env bun

import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** How far a release moves the version. */
export const INCREMENTS = ["patch", "minor", "major"] as const;

export type Increment = (typeof INCREMENTS)[number];

/** What every release tag starts with. */
export const TAG_PREFIX = "devboxd-v";

/** The names daemon.sh downloads, so renaming one breaks every install. */
export const ASSETS = ["devboxd-linux-x64", "devboxd-linux-arm64"] as const;

const RELEASED = /^devboxd-v(?<major>\d+)\.(?<minor>\d+)\.(?<patch>\d+)$/u;

const versionOf = (tag: string) => {
  const groups = RELEASED.exec(tag)?.groups;

  return groups === undefined
    ? null
    : {
        major: Number(groups.major),
        minor: Number(groups.minor),
        patch: Number(groups.patch),
      };
};

const releases = (tags: readonly string[]) =>
  tags
    .flatMap((tag) => {
      const version = versionOf(tag);

      return version === null ? [] : [{ tag, version }];
    })
    .toSorted(
      (a, b) =>
        b.version.major - a.version.major ||
        b.version.minor - a.version.minor ||
        b.version.patch - a.version.patch
    );

/** The newest release among `tags`, or null when none of them is one. */
export const latestTag = (tags: readonly string[]) =>
  releases(tags).at(0)?.tag ?? null;

/** The version one `increment` past the newest release among `tags`. */
export const nextVersion = (tags: readonly string[], increment: Increment) => {
  const { major, minor, patch } = releases(tags).at(0)?.version ?? {
    major: 0,
    minor: 0,
    patch: 0,
  };

  const next = {
    major: [major + 1, 0, 0],
    minor: [major, minor + 1, 0],
    patch: [major, minor, patch + 1],
  }[increment];

  return next.join(".");
};

const isIncrement = (word: string | undefined): word is Increment =>
  INCREMENTS.some((increment) => increment === word);

const run = async (argv: readonly string[], cwd: string) => {
  const child = Bun.spawn([...argv], {
    cwd,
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

const sumLine = async (out: string, asset: string) => {
  const bytes = await Bun.file(path.join(out, asset)).arrayBuffer();

  return `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}  ${asset}\n`;
};

const release = async (increment: Increment, out: string) => {
  const daemon = path.resolve(import.meta.dir, "..");
  const listed = await run(["git", "tag", "--list", `${TAG_PREFIX}*`], daemon);
  const tags = listed.split("\n").filter((tag) => tag !== "");
  const version = nextVersion(tags, increment);

  mkdirSync(out, { recursive: true });
  await Promise.all(
    ASSETS.map(
      async (asset) =>
        await run(
          [
            "bun",
            "build",
            "src/main.ts",
            "--compile",
            "--minify",
            `--target=${asset.replace("devboxd", "bun")}`,
            "--define",
            `globalThis.DEVBOXD_VERSION=${JSON.stringify(version)}`,
            "--outfile",
            path.join(out, asset),
          ],
          daemon
        )
    )
  );

  const sums = await Promise.all(
    ASSETS.map(async (asset) => await sumLine(out, asset))
  );

  writeFileSync(path.join(out, "SHA256SUMS"), sums.join(""));

  const result = `version=${version}\ntag=${TAG_PREFIX}${version}\nprevious=${latestTag(tags) ?? ""}\n`;
  const { GITHUB_OUTPUT } = process.env;

  if (GITHUB_OUTPUT !== undefined) {
    appendFileSync(GITHUB_OUTPUT, result);
  }

  process.stdout.write(result);
};

if (import.meta.main) {
  const [increment, out] = process.argv.slice(2);

  if (!isIncrement(increment) || out === undefined) {
    process.stderr.write(
      `usage: release.ts <${INCREMENTS.join("|")}> <out directory>\n`
    );
    process.exit(2);
  }

  await release(increment, path.resolve(out));
}

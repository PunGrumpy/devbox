import { describe, expect, test } from "bun:test";
import { existsSync, readFileSync, statSync } from "node:fs";
import path from "node:path";

const ROOT = path.join(import.meta.dir, "../../..");

const git = (...args: readonly string[]) =>
  Bun.spawnSync(["git", ...args], { cwd: ROOT }).stdout.toString();

const tracked = git("ls-files", "-z")
  .split("\0")
  .filter((file) => file !== "" && file !== "bun.lock")
  .filter((file) => existsSync(path.join(ROOT, file)))
  .filter((file) => statSync(path.join(ROOT, file)).isFile());

const read = (file: string) => readFileSync(path.join(ROOT, file), "utf-8");

const found = (pattern: RegExp, isMadeUp: (text: string) => boolean) =>
  tracked.flatMap((file) =>
    [...read(file).matchAll(pattern)].flatMap(([text]) =>
      isMadeUp(text) ? [] : [`${file}: ${text}`]
    )
  );

const MADE_UP_TAILNETS = new Set(["tail1234.ts.net", "tail5678.ts.net"]);

const MADE_UP_ADDRESS = /^(?:100\.64\.0\.\d+|10\.0\.0\.1|172\.16\.0\.9)$/u;

describe("no file in this public repo names a real machine or holds a token", () => {
  test("a tailnet is one of the made-up ones", () => {
    expect(
      found(/\btail[\da-f]+\.ts\.net\b/gu, (text) => MADE_UP_TAILNETS.has(text))
    ).toEqual([]);
  });

  test("a private address is one the fixtures share", () => {
    const octets = String.raw`(?:\.\d{1,3})`;

    expect(
      found(
        new RegExp(
          String.raw`\b(?:10${octets}{3}|192\.168${octets}{2}|172\.(?:1[6-9]|2\d|3[01])${octets}{2}|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])${octets}{2})\b`,
          "gu"
        ),
        (text) => MADE_UP_ADDRESS.test(text)
      )
    ).toEqual([]);
  });

  test("a token says it is made up", () => {
    expect(
      found(
        /\b(?:gh[pousr]_|github_pat_|sk-ant-|xox[abp]-|AKIA|tskey-|ibssh_|ibk_)[\w-]{12,}/gu,
        (text) => text.includes("made-up")
      )
    ).toEqual([]);
  });
});

const PRESS_MOTION = [
  /active:(?:[a-z-]+:)*-?\[?(?:scale|translate|rotate|transform)/u,
  /:active[^{}]*\{[^}]*(?:scale|translate|rotate|transform):\s*(?!none)/u,
  /whileTap/u,
];

test("a pressed control on a page never shrinks or moves, so show the press in its fill", () => {
  const moving = tracked.filter(
    (file) =>
      /^apps\/[^/]+\/(?:app|components)\/.*\.(?:css|tsx)$/u.test(file) &&
      PRESS_MOTION.some((motion) => motion.test(read(file)))
  );

  expect(moving).toEqual([]);
});

const MAY_IMPORT = {
  "packages/cli": ["@devbox/daemon", "@devbox/machine"],
  "packages/daemon": ["@devbox/machine"],
  "packages/machine": [],
} satisfies Record<string, readonly string[]>;

describe("packages import one way", () => {
  test.each(Object.entries(MAY_IMPORT))("%s", (from, allowed) => {
    const wrong = tracked
      .filter((file) => file.startsWith(`${from}/`) && file.endsWith(".ts"))
      .flatMap((file) =>
        [
          ...read(file).matchAll(
            /(?:from|import\()\s*"(?<name>@devbox\/[a-z]+)/gu
          ),
        ].flatMap((match) => {
          const name = match.groups?.name ?? "";

          return allowed.some((each) => each === name)
            ? []
            : [`${file}: ${name}`];
        })
      );

    expect(wrong).toEqual([]);
  });
});

const HELD_PATHS = {
  "daemon.sh": "the install command in docs/daemon.md",
  "install.sh": "the install command in the README, and scripts/",
  "packages/cli/instructions/AGENTS.md":
    "CLAUDE.md links in Claude homes an older devbox set up",
  "packages/cli/shell": "the source line in ~/.zshenv, ~/.zprofile, ~/.zshrc",
  "packages/cli/src/cli.ts": "~/.local/bin/devbox and every systemd unit",
  "scripts/instabox-setup.sh": "the setup command in docs/hosted-boxes.md",
  "scripts/upstash-start.sh": "the Init Command in the Upstash Console",
  "wrangler.jsonc": "Workers Builds",
} satisfies Record<string, string>;

test.each(Object.entries(HELD_PATHS))(
  "%s has not moved, since installed machines find it there: %s",
  (held) => {
    expect(existsSync(path.join(ROOT, held))).toBe(true);
  }
);

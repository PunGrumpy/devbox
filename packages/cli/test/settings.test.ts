import { beforeAll, describe, expect, test } from "bun:test";
import { userInfo } from "node:os";

import { browserLibraries } from "@devbox/machine/browser-libraries.ts";
import {
  gitEntries,
  processEnv,
  profileScript,
  settingsFor,
} from "@devbox/machine/settings.ts";

import { makeMachine } from "./support/host.ts";
import { runWith } from "./support/run.ts";

const sourcedProfileClaudeDir = (user: string) =>
  Bun.spawnSync(
    [
      "sh",
      "-c",
      `${profileScript(settingsFor("/it's"), user)}printf %s "$CLAUDE_CONFIG_DIR"`,
    ],
    { env: process.env }
  ).stdout.toString();

describe("one settings list, three sinks", () => {
  const settings = settingsFor("/data");
  let mine: string;
  let someoneElses: string;

  beforeAll(() => {
    mine = sourcedProfileClaudeDir(userInfo().username);
    someoneElses = sourcedProfileClaudeDir("someone-else");
  });

  test("git gets only the gh credential helper, no one's name or signing choice", () => {
    expect(
      gitEntries(settings).map(({ key, values }) => [key, values])
    ).toEqual([
      ["credential.https://github.com.helper", ["", "!gh auth git-credential"]],
    ]);
  });

  test("the process env keeps tool data in --data and prepends its bins to PATH", () => {
    expect(processEnv(settings, "/usr/bin")).toEqual({
      MISE_DATA_DIR: "/data/.local/share/mise",
      RUSTUP_HOME: "/data/.rustup",
      CARGO_HOME: "/data/.cargo",
      CLAUDE_CONFIG_DIR: "/data/.claude",
      PATH: "/data/.local/bin:/data/.local/share/mise/shims:/data/.bun/bin:/data/.cargo/bin:/usr/bin",
    });
  });

  test("the login profile exports the same values, quoted, without git plumbing", () => {
    expect(profileScript(settingsFor("/it's"), "agent")).toBe(
      [
        `if [ "$(id -un)" = 'agent' ]; then`,
        `  export MISE_DATA_DIR='/it'\\''s/.local/share/mise'`,
        `  export RUSTUP_HOME='/it'\\''s/.rustup'`,
        `  export CARGO_HOME='/it'\\''s/.cargo'`,
        `  export CLAUDE_CONFIG_DIR='/it'\\''s/.claude'`,
        `  export PATH='/it'\\''s/.local/bin':'/it'\\''s/.local/share/mise/shims':'/it'\\''s/.bun/bin':'/it'\\''s/.cargo/bin':"$PATH"`,
        "fi",
        "",
      ].join("\n")
    );
    expect(mine).toBe("/it's/.claude");
    expect(someoneElses).toBe("");
  });
});

describe("browser libraries", () => {
  test("on Ubuntu 24.04 it installs the t64 package that replaced libasound2", async () => {
    const m = makeMachine({ binaries: new Set(["apt-get"]) });
    m.respond = (argv) => {
      if (argv[0] === "apt-cache") {
        return {
          code: 0,
          stdout:
            argv[2] === "libasound2t64"
              ? "Candidate: 1.2.11\n"
              : "Candidate: (none)\n",
          stderr: "",
        };
      }

      if (argv[0] === "dpkg") {
        return { code: 1, stdout: "", stderr: "" };
      }

      if (argv[0] === "sudo") {
        return { code: 0, stdout: "", stderr: "" };
      }
    };

    await runWith(m, browserLibraries);
    const install = m.calls.find((c) => c.includes("install"));
    expect(install).toContain("libasound2t64");
    expect(install).not.toContain("libasound2");
    expect(install).toContain("libnss3");
  });

  test("installs the libraries Chrome for Testing links against beyond the preview's", async () => {
    const m = makeMachine({ binaries: new Set(["apt-get"]) });
    m.respond = (argv) => {
      if (argv[0] === "apt-cache") {
        return { code: 0, stdout: "Candidate: (none)\n", stderr: "" };
      }

      if (argv[0] === "dpkg") {
        return { code: 1, stdout: "", stderr: "" };
      }

      if (argv[0] === "sudo") {
        return { code: 0, stdout: "", stderr: "" };
      }
    };

    await runWith(m, browserLibraries);
    const install = m.calls.find((c) => c.includes("install"));
    expect(install).toContain("libcairo2");
    expect(install).toContain("libcups2");
    expect(install).toContain("libpango-1.0-0");
  });
});

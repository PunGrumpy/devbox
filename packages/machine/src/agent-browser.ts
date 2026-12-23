import path from "node:path";

import { Effect, FileSystem, Option } from "effect";

import { AppFailed } from "./apps.ts";
import { browserLibraries } from "./browser-libraries.ts";
import { Host } from "./host.ts";
import type { RunOptions } from "./host.ts";
import { Output } from "./output.ts";
import { processEnv, settingsFor, shellQuote } from "./settings.ts";
import { skillsAddArgs, skillsRemoveArgs } from "./skills.ts";

export const AGENT_BROWSER_SKILL = {
  repo: "vercel-labs/agent-browser",
  skills: [],
} as const;

const SKILLS_IN_AGENT_BROWSER_REPO = ["agent-browser"] as const;

const FIVE_MINUTES = 300_000;

const TWENTY_MINUTES = 1_200_000;

export const agentBrowserBin = (data: string) =>
  path.join(data, ".local", "bin", "agent-browser");

/** Where `agent-browser install` unpacks each Chrome for Testing, as `chrome-<version>`. */
export const agentBrowserBrowsers = (home: string) =>
  path.join(home, ".agent-browser", "browsers");

const NO_VERSIONS: readonly string[] = [];

const CHROME_IN_VERSION = [
  "chrome",
  "chrome-linux64/chrome",
  "chrome-linux-arm64/chrome",
  "Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
  "chrome-mac-x64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
];

/** What taking agent-browser off removes, besides its skill. */
export const agentBrowserParts = (at: {
  readonly home: string;
  readonly data: string;
}) => [agentBrowserBin(at.data), agentBrowserBrowsers(at.home)];

/**
 * Which agents the skill went to, so the next run adds it only when that list changes. It names none
 * while the skill is being added or taken off, so after a run that stops there the skill still comes
 * off, and still goes back on.
 */
export const agentBrowserSkillStamp = (data: string) =>
  path.join(data, ".config", "devbox", "agent-browser-skill");

interface At {
  readonly home: string;
  readonly data: string;
  readonly npm: string;
  /** The `npx skills --agent` names of the chosen agents that take skills. */
  readonly skillAgents: readonly string[];
  readonly setup: boolean;
}

/**
 * agent-browser from npm into `<data>/.local`, its skill for the chosen agents, and its Chrome for
 * Testing into `~/.agent-browser/browsers`. The skill comes first, so agents get it on a machine
 * where Chrome cannot be fetched. It starts a browser daemon
 * per use, so there is nothing to keep running. The browser's libraries come from the same apt
 * step as T3's preview, which needs passwordless sudo.
 */
export const ensureAgentBrowser = (at: At) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const env = processEnv(settingsFor(at.data), process.env.PATH ?? "");

    const must = (argv: readonly string[], options?: RunOptions) =>
      Effect.flatMap(host.run(argv, options), (r) =>
        r.code === 0
          ? Effect.succeed(r)
          : Effect.fail(
              new AppFailed({
                id: "agent-browser",
                message: `${argv.join(" ")} exited with ${r.code}`,
                hint: r.stderr.trim() || undefined,
              })
            )
      );

    const exists = (file: string) =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    const located = Effect.gen(function* () {
      if (yield* host.which("agent-browser")) {
        return Option.some("agent-browser");
      }

      return (yield* exists(agentBrowserBin(at.data)))
        ? Option.some(agentBrowserBin(at.data))
        : Option.none();
    });

    const chromeHere = Effect.gen(function* () {
      const versions = yield* fs
        .readDirectory(agentBrowserBrowsers(at.home))
        .pipe(Effect.orElseSucceed(() => NO_VERSIONS));

      for (const version of versions.filter((name) =>
        name.startsWith("chrome-")
      )) {
        for (const binary of CHROME_IN_VERSION) {
          if (
            yield* exists(
              path.join(agentBrowserBrowsers(at.home), version, binary)
            )
          ) {
            return true;
          }
        }
      }

      return false;
    });

    let changes = 0;
    let bin = yield* located;

    if (Option.isNone(bin)) {
      yield* must(
        [
          at.npm,
          "install",
          "-g",
          "--prefix",
          path.join(at.data, ".local"),
          "agent-browser@latest",
        ],
        { env, timeoutMs: FIVE_MINUTES }
      );
      bin = yield* located;

      if (Option.isNone(bin)) {
        return yield* new AppFailed({
          id: "agent-browser",
          message: `npm installed agent-browser, and there is none on PATH or in ${agentBrowserBin(at.data)}`,
        });
      }

      changes += 1;
      yield* out.check(
        true,
        `installed agent-browser in ${path.dirname(agentBrowserBin(at.data))}`
      );
    }

    if (at.setup) {
      yield* browserLibraries;
    }

    const wanted = at.skillAgents.join(",");

    const stamp = yield* fs
      .readFileString(agentBrowserSkillStamp(at.data))
      .pipe(Effect.option);

    if (
      at.skillAgents.length > 0 &&
      !Option.contains(
        Option.map(stamp, (s) => s.trim()),
        wanted
      )
    ) {
      yield* fs.makeDirectory(path.dirname(agentBrowserSkillStamp(at.data)), {
        recursive: true,
      });
      yield* fs.writeFileString(agentBrowserSkillStamp(at.data), "\n");
      yield* Effect.scoped(
        Effect.flatMap(fs.makeTempDirectoryScoped(), (cwd) =>
          must(skillsAddArgs(AGENT_BROWSER_SKILL, at.skillAgents), {
            env,
            cwd,
            timeoutMs: FIVE_MINUTES,
          })
        )
      );
      yield* fs.writeFileString(agentBrowserSkillStamp(at.data), `${wanted}\n`);
      changes += 1;
      yield* out.check(true, `added agent-browser's skill for ${wanted}`);
    }

    if (!(yield* chromeHere)) {
      yield* out.log(
        "agent-browser: downloading Chrome for Testing, about 200 MB"
      );

      const fetched = yield* must([bin.value, "install"], {
        env: { ...env, HOME: at.home },
        timeoutMs: TWENTY_MINUTES,
      }).pipe(
        Effect.as(true),
        Effect.catchIf(
          () => host.platform === "linux" && host.arch === "arm64",
          () =>
            Effect.as(
              out.note(
                "skipped agent-browser's Chrome: this agent-browser release has no Chrome for Testing for Linux arm64. Set AGENT_BROWSER_EXECUTABLE_PATH to a Chromium, or update agent-browser and the next devbox up tries again"
              ),
              false
            )
        )
      );

      if (!fetched) {
        return changes;
      }

      if (!(yield* chromeHere)) {
        return yield* new AppFailed({
          id: "agent-browser",
          message: `agent-browser install finished, and there is no Chrome in ${agentBrowserBrowsers(at.home)}`,
        });
      }

      changes += 1;
      yield* out.check(
        true,
        `downloaded agent-browser's Chrome into ${agentBrowserBrowsers(at.home)}`
      );
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(
        new AppFailed({ id: "agent-browser", message: error.message })
      )
    )
  );

/** Where agent-browser keeps what it downloads and what its users set, `~/.agent-browser`. */
export const agentBrowserHome = (home: string) =>
  path.dirname(agentBrowserBrowsers(home));

/**
 * Takes agent-browser off a machine that no longer chooses it: the package from `<data>/.local`,
 * its skill from the agents, and the Chrome it downloaded. The rest of `~/.agent-browser` is the
 * user's, so it stays, with a line that says how to delete it. Each step runs only when what it
 * removes is there. Returns how many things changed.
 */
export const removeAgentBrowser = (
  at: {
    readonly home: string;
    readonly data: string;
    readonly npm: string;
  },
  own: ReadonlySet<string>
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const env = processEnv(settingsFor(at.data), process.env.PATH ?? "");

    const must = (argv: readonly string[], options?: RunOptions) =>
      Effect.flatMap(host.run(argv, options), (r) =>
        r.code === 0
          ? Effect.void
          : Effect.fail(
              new AppFailed({
                id: "agent-browser",
                message: `${argv.join(" ")} exited with ${r.code}`,
                hint: r.stderr.trim() || undefined,
              })
            )
      );

    const exists = (file: string) =>
      fs.exists(file).pipe(Effect.orElseSucceed(() => false));

    const installed = (part: string) =>
      own.has(part) ? Effect.succeed(false) : exists(part);

    let changes = 0;

    if (yield* installed(agentBrowserBin(at.data))) {
      yield* must(
        [
          at.npm,
          "rm",
          "-g",
          "--prefix",
          path.join(at.data, ".local"),
          "agent-browser",
        ],
        { env, timeoutMs: FIVE_MINUTES }
      );
      changes += 1;
      yield* out.check(
        true,
        `removed agent-browser from ${path.dirname(agentBrowserBin(at.data))}`
      );
    }

    if (yield* exists(agentBrowserSkillStamp(at.data))) {
      yield* fs.writeFileString(agentBrowserSkillStamp(at.data), "\n");
      yield* Effect.scoped(
        Effect.flatMap(fs.makeTempDirectoryScoped(), (cwd) =>
          must(skillsRemoveArgs(SKILLS_IN_AGENT_BROWSER_REPO), {
            env,
            cwd,
            timeoutMs: FIVE_MINUTES,
          })
        )
      );
      yield* fs.remove(agentBrowserSkillStamp(at.data));
      changes += 1;
      yield* out.check(true, "removed agent-browser's skill from your agents");
    }

    if (yield* installed(agentBrowserBrowsers(at.home))) {
      yield* fs.remove(agentBrowserBrowsers(at.home), { recursive: true });
      changes += 1;
      yield* out.check(
        true,
        `removed agent-browser's Chrome from ${agentBrowserBrowsers(at.home)}`
      );
    }

    const left = yield* fs
      .readDirectory(agentBrowserHome(at.home))
      .pipe(Effect.orElseSucceed(() => NO_VERSIONS));

    if (left.length > 0) {
      yield* out.note(
        `kept agent-browser's settings in ${agentBrowserHome(at.home)}. \`rm -rf ${shellQuote(agentBrowserHome(at.home))}\` deletes them`
      );
    }

    return changes;
  }).pipe(
    Effect.catchTag("PlatformError", (error) =>
      Effect.fail(
        new AppFailed({ id: "agent-browser", message: error.message })
      )
    )
  );

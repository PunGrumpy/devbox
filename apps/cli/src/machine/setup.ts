import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { Effect, FileSystem, Option } from "effect";

import { Output, plural } from "../output.ts";
import { currentAgents, skillsAgentsOf, updateAgents } from "./agents.ts";
import { removeUnchosen } from "./choice.ts";
import { pathsOf } from "./config.ts";
import type { ServeConfig } from "./config.ts";
import { Host } from "./host.ts";
import {
  claudeHomes,
  INSTRUCTIONS_FILE,
  InstructionsLink,
  instructionsLink,
} from "./instructions.ts";
import { t3SettingsPath } from "./plan.ts";
import { setUpElsewhere, whileSettingUp } from "./setting-up.ts";
import { processEnv, settingsFor } from "./settings.ts";
import { setupShell } from "./shell.ts";
import {
  parseSkillsList,
  SKILLS_LIST_URL,
  skillsAddArgs,
  skillsStamp,
} from "./skills.ts";
import { TOOL_IDS, toolName, toolSpec } from "./tool-list.ts";
import type { ToolId } from "./tool-list.ts";
import {
  currentTools,
  miseGlobalConfig,
  miseName,
  normalizeTools,
  TOOL_REGISTRY,
  ToolRemovalFailed,
  toolsOnDisk,
} from "./tools.ts";
import type { ToolIds } from "./tools.ts";

const BROWSER_PACKAGES = [
  "libnss3",
  "libglib2.0-0",
  "libatk1.0-0",
  "libatk-bridge2.0-0",
  "libatspi2.0-0",
  "libdbus-1-3",
  "libx11-6",
  "libxcb1",
  "libxcomposite1",
  "libxdamage1",
  "libxext6",
  "libxfixes3",
  "libxrandr2",
  "libxkbcommon0",
  "libgbm1",
  "libasound2",
  "libcairo2",
  "libcups2",
  "libpango-1.0-0",
  "libexpat1",
  "fontconfig",
  "fonts-liberation",
];

export const browserLibraries = Effect.gen(function* () {
  const host = yield* Host;
  const out = yield* Output;

  if (!(yield* host.which("apt-get"))) {
    return yield* out.log("browser: no apt-get, skipped");
  }

  const packages = yield* Effect.forEach(BROWSER_PACKAGES, (name) =>
    Effect.map(host.run(["apt-cache", "policy", `${name}t64`]), (policy) =>
      /Candidate: (?!\(none\))/u.test(policy.stdout) ? `${name}t64` : name
    )
  );

  if ((yield* host.run(["dpkg", "-s", ...packages])).code === 0) {
    return yield* out.log("browser: libraries present");
  }

  const update = yield* host.run(["sudo", "-n", "apt-get", "update", "-qq"], {
    inherit: true,
  });

  const install =
    update.code === 0
      ? yield* host.run(
          [
            "sudo",
            "-n",
            "env",
            "DEBIAN_FRONTEND=noninteractive",
            "apt-get",
            "install",
            "-y",
            "-qq",
            "--no-install-recommends",
            ...packages,
          ],
          { inherit: true }
        )
      : update;

  yield* install.code === 0
    ? out.log("browser: libraries installed")
    : out.warn(
        `browser: apt-get failed with exit ${install.code}; T3's browser preview may not start`
      );
});

export const ensureMise = (data: string, env: Record<string, string>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const { mise } = pathsOf(data);

    if (yield* fs.exists(mise).pipe(Effect.orElseSucceed(() => false))) {
      return true;
    }

    const installer = yield* host.run(["curl", "-fsSL", "https://mise.run"]);

    if (installer.code !== 0) {
      return false;
    }

    const ran = yield* host.run(["sh"], {
      stdin: installer.stdout,
      env: { ...env, MISE_INSTALL_PATH: mise },
      inherit: true,
    });

    return ran.code === 0;
  });

const inWords = (words: readonly string[]) =>
  words.length < 2
    ? words.join("")
    : `${words.slice(0, -1).join(", ")} and ${words.at(-1) ?? ""}`;

/**
 * The chosen tools with mise, and starship, which the shell's prompt needs. gh joins when the
 * machine has none. Each goes into devbox's own global file with a `mise use` of its own, so one
 * mise cannot install leaves the rest installed. A tool the user's `conf.d` declares is theirs: it
 * is left out, with one line that says so. While another process sets the machine up, it leaves
 * the tools to that one, so two `mise use` never run at once, and says so. Whether mise installed
 * every tool it was asked for.
 */
export const installTools = (
  data: string,
  home: string,
  env: Record<string, string>,
  tools: ToolIds
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const { mise } = pathsOf(data);
    const busy = yield* setUpElsewhere(data);

    if (Option.isSome(busy)) {
      yield* out.note(
        `skipped installing tools: process ${busy.value} is still setting this machine up and installs them. If one is still missing once it is done, run devbox up again`
      );

      return false;
    }

    if (!(yield* ensureMise(data, env))) {
      yield* out.warn("tools: cannot download mise");

      return false;
    }

    const config = yield* miseGlobalConfig(home);
    const gh = (yield* host.which("gh")) ? [] : ["gh"];

    const wanted = [
      ...tools.map((id) => ({ name: toolName(id), spec: toolSpec(id) })),
      ...["starship", ...gh].map((name) => ({ name, spec: `${name}@latest` })),
    ].map((tool) => ({
      ...tool,
      theirs: config.theirs.get(tool.spec.split("@")[0] ?? tool.spec),
    }));

    const theirs = wanted.filter((tool) => tool.theirs !== undefined);
    const ours = wanted.filter((tool) => tool.theirs === undefined);

    if (theirs.length > 0) {
      const files = new Set(theirs.map((tool) => tool.theirs ?? ""));

      yield* out.note(
        `tools: left ${inWords(theirs.map(({ name }) => name))} to your own mise config in ${inWords([...files])}`
      );
    }

    const failed = yield* Effect.filter(ours, ({ name, spec }) =>
      Effect.gen(function* () {
        const use = yield* host.run(
          [mise, "use", "--path", config.file, "--yes", spec],
          { env, inherit: true }
        );

        if (use.code !== 0) {
          yield* out.warn(`tools: mise failed to install ${name}`);
        }

        return use.code !== 0;
      })
    );

    const ready = ours.filter((tool) => !failed.includes(tool));

    if (ready.length > 0) {
      yield* out.log(`tools: ${inWords(ready.map(({ name }) => name))} ready`);
    }

    return failed.length === 0;
  });

/**
 * Installs the tools when mise has not installed every chosen one and T3 did not start. A T3 that
 * starts runs the setup, which installs them; one that keeps running would wait for its next
 * start. Returns how many things changed.
 */
export const installAddedTools = (
  config: Pick<ServeConfig, "data" | "setup">,
  home: string,
  chosen: ToolIds,
  installed: ToolIds,
  started: boolean
) =>
  Effect.gen(function* () {
    if (
      !config.setup ||
      started ||
      chosen.every((id) => installed.includes(id))
    ) {
      return 0;
    }

    const ready = yield* whileSettingUp(
      config.data,
      installTools(
        config.data,
        home,
        processEnv(settingsFor(config.data), process.env.PATH ?? ""),
        chosen
      )
    );

    return ready ? 1 : 0;
  });

const FIVE_MINUTES = 300_000;

const removeTool = (data: string, home: string, id: ToolId) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const { mise } = pathsOf(data);
    const config = yield* miseGlobalConfig(home);
    const theirs = config.theirs.get(miseName(id));

    if (theirs !== undefined) {
      yield* out.note(
        `kept ${toolName(id)}, no longer chosen: your own mise config declares it in ${theirs}`
      );

      return 0;
    }

    if (!(yield* toolsOnDisk(data, home)).includes(id)) {
      return 0;
    }

    if (!(yield* fs.exists(mise).pipe(Effect.orElseSucceed(() => false)))) {
      return yield* new ToolRemovalFailed({
        id,
        message: `there is no mise at ${mise} to remove it with`,
      });
    }

    const argv = [mise, "unuse", "--path", config.file, miseName(id)];

    const ran = yield* host.run(argv, {
      env: processEnv(settingsFor(data), process.env.PATH ?? ""),
      timeoutMs: FIVE_MINUTES,
    });

    if (ran.code !== 0) {
      return yield* new ToolRemovalFailed({
        id,
        message: `${argv.join(" ")} exited with ${ran.code}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    yield* out.check(true, `removed ${toolName(id)} with mise`);

    return 1;
  });

/**
 * Takes off with mise each tool the machine has and no longer chooses. A tool in `needed` stays,
 * with a line that says what needs it, until nothing does: Node.js while devbox's own npm or a
 * chosen app runs on it. A machine set up with `--no-setup` installs no tools, so it removes none.
 * Returns how many things changed.
 */
export const removeDroppedTools = (
  config: Pick<ServeConfig, "data" | "setup">,
  home: string,
  ids: { readonly chosen: ToolIds; readonly before: ToolIds },
  needed: ReadonlyMap<ToolId, string>
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (!config.setup) {
      return 0;
    }

    const kept = TOOL_IDS.filter(
      (id) => needed.has(id) && !ids.chosen.includes(id)
    );

    const removed = yield* removeUnchosen(
      TOOL_REGISTRY,
      config.data,
      { chosen: normalizeTools([...ids.chosen, ...kept]), before: ids.before },
      (id) => removeTool(config.data, home, id),
      (id, error) =>
        out.check(
          false,
          `${toolName(id)} is not removed. The next devbox up tries again`,
          error.hint === undefined
            ? error.message
            : `${error.message}: ${error.hint}`
        )
    );

    for (const id of kept.filter((was) => removed.had.includes(was))) {
      yield* out.note(
        `kept ${toolName(id)}, no longer chosen: ${needed.get(id) ?? ""}`
      );
    }

    return removed.changes;
  });

const CAFE = "@gitcafe/cli";

const cafe = (data: string, env: Record<string, string>) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const { bunHome } = pathsOf(data);
    const bun = path.join(bunHome, "bin", "bun");

    if (!(yield* fs.exists(bun).pipe(Effect.orElseSucceed(() => false)))) {
      return yield* out.log(`tools: no bun at ${bun}, cafe skipped`);
    }

    const added = yield* host.run([bun, "add", "-g", `${CAFE}@latest`], {
      env: { ...env, BUN_INSTALL: bunHome },
      timeoutMs: FIVE_MINUTES,
    });

    yield* added.code === 0
      ? out.log("tools: cafe ready")
      : out.warn(`tools: cafe did not install, exit ${added.code}`);
  });

export const installSkills = (
  data: string,
  env: Record<string, string>,
  agents: readonly string[]
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (agents.length === 0) {
      return yield* out.log("skills: no chosen agent takes skills");
    }

    const fetched = yield* host.run(["curl", "-fsSL", SKILLS_LIST_URL]);

    if (fetched.code !== 0) {
      return yield* out.warn("skills: cannot read the list");
    }

    const list = parseSkillsList(fetched.stdout);
    const paths = pathsOf(data);

    const stamp = yield* fs
      .readFileString(paths.skillsStamp)
      .pipe(Effect.option);

    const wanted = skillsStamp(list, agents);

    if (
      Option.contains(
        Option.map(stamp, (s) => s.trim()),
        wanted
      )
    ) {
      return yield* out.log("skills: up to date");
    }

    for (const line of list.rejected) {
      yield* out.warn(
        `skills: ignored a line that is not a skill source: ${line}`
      );
    }

    const cwd = mkdtempSync(path.join(tmpdir(), "devbox-skills-"));

    const failed = yield* Effect.filter(list.sources, (source) =>
      Effect.map(
        host.run(skillsAddArgs(source, agents), { env, cwd, inherit: true }),
        (r) => r.code !== 0
      )
    );

    yield* fs.remove(cwd, { recursive: true }).pipe(Effect.ignore);

    if (failed.length === 0 && list.rejected.length === 0) {
      yield* fs
        .writeFileString(paths.skillsStamp, `${wanted}\n`)
        .pipe(Effect.ignore);

      return yield* out.log(
        `skills: installed ${plural(list.sources.length, "source")}`
      );
    }

    yield* out.warn(
      `skills: ${plural(failed.length + list.rejected.length, "source")} failed, trying again on the next start`
    );
  });

export const linkInstructions = (
  config: Pick<ServeConfig, "data" | "baseDir">,
  home: string,
  sourcePath: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const text = yield* fs.readFileString(sourcePath).pipe(Effect.option);

    if (Option.isNone(text)) {
      return yield* out.warn(`instructions: no ${sourcePath}`);
    }

    const source = { path: sourcePath, text: text.value };

    const settings = yield* fs
      .readFileString(t3SettingsPath(config.baseDir))
      .pipe(Effect.option);

    const linked = yield* Effect.filter(
      claudeHomes(settings, home, config.data),
      (dir) =>
        Effect.gen(function* () {
          const linkPath = path.join(dir, "CLAUDE.md");

          const now = {
            target: yield* fs.readLink(linkPath).pipe(Effect.option),
            text: yield* fs.readFileString(linkPath).pipe(Effect.option),
          };

          return yield* InstructionsLink.$match(instructionsLink(now, source), {
            Linked: () => Effect.succeed(false),
            NotOurs: () =>
              out
                .warn(
                  `instructions: left ${linkPath} alone, it is not a copy of ${sourcePath}`
                )
                .pipe(Effect.as(false)),
            Link: () =>
              fs.makeDirectory(dir, { recursive: true }).pipe(
                Effect.andThen(fs.remove(linkPath, { force: true })),
                Effect.andThen(fs.symlink(sourcePath, linkPath)),
                Effect.as(true),
                Effect.orElseSucceed(() => false)
              ),
          });
        })
    );

    yield* out.log(
      linked.length === 0
        ? "instructions: up to date"
        : `instructions: linked CLAUDE.md in ${linked.join(", ")}`
    );
  });

export const postStart = (config: ServeConfig, home: string) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const env = processEnv(settingsFor(config.data), process.env.PATH ?? "");
    yield* out.log("setup: starting");
    yield* browserLibraries;
    yield* installTools(
      config.data,
      home,
      env,
      yield* currentTools(config.data)
    );
    yield* cafe(config.data, env);
    yield* setupShell(home);
    const ids = yield* currentAgents(config.data);
    const host = yield* Host;
    yield* updateAgents(
      config.data,
      ids,
      (yield* host.which("npm")) ? "npm" : pathsOf(config.data).npmShim
    );
    yield* installSkills(config.data, env, skillsAgentsOf(ids));

    if (ids.includes("claude")) {
      yield* linkInstructions(config, home, INSTRUCTIONS_FILE);
    }

    yield* out.log("setup: done");
  });

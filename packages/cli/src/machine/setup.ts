import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  currentAgents,
  skillsAgentsOf,
  updateAgents,
} from "@devbox/machine/agents.ts";
import { browserLibraries } from "@devbox/machine/browser-libraries.ts";
import { removeUnchosen } from "@devbox/machine/choice.ts";
import { pathsOf } from "@devbox/machine/config.ts";
import type { ServeConfig } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import { setUpElsewhere, whileSettingUp } from "@devbox/machine/setting-up.ts";
import { processEnv, settingsFor } from "@devbox/machine/settings.ts";
import { skillName, skillSource } from "@devbox/machine/skill-list.ts";
import type { SkillId } from "@devbox/machine/skill-list.ts";
import {
  currentSkills,
  oldSkillsStamp,
  SKILL_REGISTRY,
  SkillRemovalFailed,
  skillsAddArgs,
  skillsAddedFile,
  skillsRemoveArgs,
} from "@devbox/machine/skills.ts";
import type { SkillIds } from "@devbox/machine/skills.ts";
import { TOOL_IDS, toolName, toolSpec } from "@devbox/machine/tool-list.ts";
import type { ToolId } from "@devbox/machine/tool-list.ts";
import {
  currentTools,
  miseGlobalConfig,
  miseName,
  normalizeTools,
  TOOL_REGISTRY,
  ToolRemovalFailed,
  toolsOnDisk,
} from "@devbox/machine/tools.ts";
import type { ToolIds } from "@devbox/machine/tools.ts";
import { Effect, FileSystem, Option } from "effect";

import {
  claudeHomes,
  INSTRUCTIONS_FILE,
  InstructionsLink,
  instructionsLink,
} from "./instructions.ts";
import { t3SettingsPath } from "./plan.ts";
import { setupShell } from "./shell.ts";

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

const addedLine = (id: SkillId) => {
  const { repo, skills } = skillSource(id);

  return [repo, ...skills].join(" ");
};

const writeAdded = (data: string, lines: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = skillsAddedFile(data);

    yield* fs.makeDirectory(path.dirname(file), { recursive: true });
    yield* fs.writeFileString(file, `${lines.join("\n")}\n`);
  }).pipe(Effect.ignore);

/**
 * Adds the chosen skills for the chosen agents that take skills, each entry with an `npx skills
 * add` of its own, so one that fails leaves the rest added. An entry `skillsAddedFile` names for the
 * same agents is there already, so a run that changes nothing runs nothing. An entry that failed
 * stays out of that file, and the next start tries it again. While another process sets the machine
 * up it adds nothing, so two `npx skills add` never write the agents' skills at once. An entry no
 * longer chosen leaves the file even then, so ticking it again adds it again. Returns how many
 * entries it added.
 */
export const installSkills = (
  data: string,
  env: Record<string, string>,
  agents: readonly string[],
  ids: SkillIds
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (ids.length === 0) {
      yield* fs
        .remove(skillsAddedFile(data), { force: true })
        .pipe(Effect.ignore);

      return 0;
    }

    if (agents.length === 0) {
      yield* out.log("skills: no chosen agent takes skills");

      return 0;
    }

    const head = `agents ${agents.join(",")}`;

    const [had, ...lines] = Option.match(
      yield* fs.readFileString(skillsAddedFile(data)).pipe(Effect.option),
      { onNone: () => [], onSome: (text) => text.trim().split("\n") }
    );

    const chosen = ids.map(addedLine);

    const there =
      had === head ? chosen.filter((line) => lines.includes(line)) : [];

    const missing = ids.filter((id) => !there.includes(addedLine(id)));

    if (missing.length === 0) {
      yield* writeAdded(data, [head, ...there]);
      yield* out.log("skills: up to date");

      return 0;
    }

    const busy = yield* setUpElsewhere(data);

    if (Option.isSome(busy)) {
      yield* writeAdded(data, [head, ...there]);
      yield* out.note(
        `skipped adding skills: process ${busy.value} is still setting this machine up and adds the ones it started with. If one is still missing once it is done, run devbox up again`
      );

      return 0;
    }

    const cwd = mkdtempSync(path.join(tmpdir(), "devbox-skills-"));

    const failed = yield* Effect.filter(missing, (id) =>
      Effect.map(
        host.run(skillsAddArgs(skillSource(id), agents), {
          env,
          cwd,
          inherit: true,
        }),
        (r) => r.code !== 0
      )
    );

    yield* fs.remove(cwd, { recursive: true }).pipe(Effect.ignore);

    yield* writeAdded(data, [
      head,
      ...ids.filter((id) => !failed.includes(id)).map(addedLine),
    ]);

    const added = missing.filter((id) => !failed.includes(id));

    if (added.length > 0) {
      yield* out.log(
        `skills: added ${inWords(added.map(skillName))} for ${agents.join(", ")}`
      );
    }

    if (failed.length > 0) {
      yield* out.warn(
        `skills: ${inWords(failed.map(skillName))} did not install, trying again on the next start`
      );
    }

    return added.length;
  });

/**
 * Adds the chosen skills when T3 did not start. A T3 that starts runs the setup, which adds them;
 * one that keeps running would wait for its next start. Returns how many entries it added.
 */
export const installAddedSkills = (
  config: Pick<ServeConfig, "data" | "setup">,
  agents: readonly string[],
  chosen: SkillIds,
  started: boolean
) =>
  !config.setup || started
    ? Effect.succeed(0)
    : whileSettingUp(
        config.data,
        installSkills(
          config.data,
          processEnv(settingsFor(config.data), process.env.PATH ?? ""),
          agents,
          chosen
        )
      );

const removeSkill = (data: string, id: SkillId) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const argv = skillsRemoveArgs(skillSource(id).skills);
    const cwd = mkdtempSync(path.join(tmpdir(), "devbox-skills-"));

    const ran = yield* host.run(argv, {
      cwd,
      env: processEnv(settingsFor(data), process.env.PATH ?? ""),
      timeoutMs: FIVE_MINUTES,
    });

    yield* fs.remove(cwd, { recursive: true }).pipe(Effect.ignore);

    if (ran.code !== 0) {
      return yield* new SkillRemovalFailed({
        id,
        message: `${argv.join(" ")} exited with ${ran.code}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    yield* out.check(true, `removed ${skillName(id)} from your agents`);

    return 1;
  });

/**
 * Takes off with `npx skills` each entry the machine has and no longer chooses. Once that list is
 * recorded, the old stamp of a machine that had every skill has nothing left to say, so it goes. A
 * machine set up with `--no-setup` installs no skills, so it removes none. Returns how many things
 * changed.
 */
export const removeDroppedSkills = (
  config: Pick<ServeConfig, "data" | "setup">,
  ids: { readonly chosen: SkillIds; readonly before: SkillIds }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (!config.setup) {
      return 0;
    }

    const removed = yield* removeUnchosen(
      SKILL_REGISTRY,
      config.data,
      ids,
      (id) => removeSkill(config.data, id),
      (id, error) =>
        out.check(
          false,
          `${skillName(id)} is not removed. The next devbox up tries again`,
          error.hint === undefined
            ? error.message
            : `${error.message}: ${error.hint}`
        )
    );

    yield* fs
      .remove(oldSkillsStamp(config.data), { force: true })
      .pipe(Effect.ignore);

    return removed.changes;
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
    yield* installSkills(
      config.data,
      env,
      skillsAgentsOf(ids),
      yield* currentSkills(config.data)
    );

    if (ids.includes("claude")) {
      yield* linkInstructions(config, home, INSTRUCTIONS_FILE);
    }

    yield* out.log("setup: done");
  });

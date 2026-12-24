import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  currentAgents,
  skillsAgentsOf,
  updateAgents,
} from "@devbox/machine/agents.ts";
import { browserLibraries } from "@devbox/machine/browser-libraries.ts";
import { recordChosen, removeUnchosen } from "@devbox/machine/choice.ts";
import { pathsOf } from "@devbox/machine/config.ts";
import type { ServeConfig } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Output } from "@devbox/machine/output.ts";
import {
  claimSetup,
  setUpElsewhere,
  whileSettingUp,
} from "@devbox/machine/setting-up.ts";
import {
  miseDataDir,
  processEnv,
  settingsFor,
} from "@devbox/machine/settings.ts";
import {
  byRepo,
  covers,
  normalizeRefs,
  refText,
} from "@devbox/machine/skill-refs.ts";
import type { RepoRefs, SkillRefs } from "@devbox/machine/skill-refs.ts";
import {
  addSourceOf,
  currentSkills,
  forgetAddedSkills,
  oldSkillsStamp,
  readAddedSkills,
  removeUnchosenSkills,
  removeWordsOf,
  SkillRemovalFailed,
  skillsAddArgs,
  skillsAddedFile,
  skillsRemoveArgs,
  writeAddedSkills,
} from "@devbox/machine/skills.ts";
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
  defaultClaudeHome,
  InstructionsLink,
  instructionsLink,
  instructionsPath,
  SHIPPED_INSTRUCTIONS,
} from "./instructions.ts";
import { t3SettingsPath } from "./plan.ts";
import { setupShell } from "./shell.ts";
import {
  addedSkillNames,
  SkillLink,
  skillLink,
  skillsDir,
} from "./skill-links.ts";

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

const extraTools = Effect.gen(function* () {
  const host = yield* Host;

  return (yield* host.which("gh")) ? ["starship"] : ["starship", "gh"];
});

const extrasOnDisk = (data: string, home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const { theirs } = yield* miseGlobalConfig(home);

    const missing = yield* Effect.filter(yield* extraTools, (name) =>
      theirs.has(name)
        ? Effect.succeed(false)
        : fs.exists(path.join(miseDataDir(data), "installs", name)).pipe(
            Effect.map((there) => !there),
            Effect.orElseSucceed(() => true)
          )
    );

    return missing.length === 0;
  });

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
    const busy = yield* claimSetup(data);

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
    const extras = yield* extraTools;

    const wanted = [
      ...tools.map((id) => ({ name: toolName(id), spec: toolSpec(id) })),
      ...extras.map((name) => ({ name, spec: `${name}@latest` })),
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
 * Installs the tools when mise has not installed every chosen one, starship and gh, and T3 did not
 * start. A T3 that starts runs the setup, which installs them; one that keeps running would wait for
 * its next start. Returns how many things changed.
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
      (chosen.every((id) => installed.includes(id)) &&
        (yield* extrasOnDisk(config.data, home)))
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

const installingTheOldChoice = (data: string, started: boolean) =>
  started ? Effect.succeed(Option.none<number>()) : setUpElsewhere(data);

const stillSettingUp = (pid: number) =>
  `process ${pid} is still setting this machine up`;

const removeTool = (
  data: string,
  home: string,
  id: ToolId,
  busy: Option.Option<number>
) =>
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

    if (Option.isSome(busy)) {
      return yield* new ToolRemovalFailed({
        id,
        message: stillSettingUp(busy.value),
      });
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
 * chosen app runs on it. While another process installs the tools chosen before this run, each stays
 * for the next run to take off, or that process would put it back. A machine set up with
 * `--no-setup` installs no tools, so it removes none. Returns how many things changed.
 */
export const removeDroppedTools = (
  config: Pick<ServeConfig, "data" | "setup">,
  home: string,
  ids: { readonly chosen: ToolIds; readonly before: ToolIds },
  needed: ReadonlyMap<ToolId, string>,
  started: boolean
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (!config.setup) {
      return 0;
    }

    const kept = TOOL_IDS.filter(
      (id) => needed.has(id) && !ids.chosen.includes(id)
    );

    const staying = {
      chosen: normalizeTools([...ids.chosen, ...kept]),
      before: ids.before,
    };

    const had = yield* recordChosen(TOOL_REGISTRY, config.data, staying);
    const busy = yield* installingTheOldChoice(config.data, started);

    const changes = yield* removeUnchosen(
      TOOL_REGISTRY,
      config.data,
      staying,
      (id) => removeTool(config.data, home, id, busy),
      (id, error) =>
        out.check(
          false,
          `${toolName(id)} is not removed. The next devbox up tries again`,
          error.hint === undefined
            ? error.message
            : `${error.message}: ${error.hint}`
        )
    );

    for (const id of kept.filter((was) => had.includes(was))) {
      yield* out.note(
        `kept ${toolName(id)}, no longer chosen: ${needed.get(id) ?? ""}`
      );
    }

    return changes;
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

const refsInWords = (group: { readonly refs: RepoRefs["refs"] }) =>
  inWords(group.refs.map(refText));

/**
 * Adds the chosen skills for the chosen agents that take skills, one `npx skills add` per repo, so
 * one that fails leaves the rest added. A ref `skillsAddedFile` covers for the same agents is there
 * already, so a run that changes nothing runs nothing. A repo that failed stays out of that file,
 * and the next start tries it again. While another process sets the machine up it adds nothing, so
 * two `npx skills add` never write the agents' skills at once. A ref no longer chosen leaves the
 * file even then, so choosing it again adds it again. Returns how many repos it added from.
 */
export const installSkills = (
  data: string,
  env: Record<string, string>,
  agents: readonly string[],
  refs: SkillRefs
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (refs.length === 0) {
      yield* fs
        .remove(skillsAddedFile(data), { force: true })
        .pipe(Effect.ignore);

      return 0;
    }

    if (agents.length === 0) {
      yield* out.log("skills: no chosen agent takes skills");

      return 0;
    }

    const wanted = agents.join(",");
    const added = yield* readAddedSkills(data);

    const there =
      added.agents === wanted
        ? refs.filter((ref) => covers(added.refs, ref))
        : [];

    const missing = normalizeRefs(refs.filter((ref) => !there.includes(ref)));

    if (missing.length === 0) {
      yield* writeAddedSkills(data, wanted, there);
      yield* out.log("skills: up to date");

      return 0;
    }

    const busy = yield* claimSetup(data);

    if (Option.isSome(busy)) {
      yield* writeAddedSkills(data, wanted, there);
      yield* out.note(
        `skipped adding skills: process ${busy.value} is still setting this machine up and adds the ones it started with. If one is still missing once it is done, run devbox up again`
      );

      return 0;
    }

    const cwd = mkdtempSync(path.join(tmpdir(), "devbox-skills-"));

    const failed = (yield* Effect.filter(byRepo(missing), (group) =>
      Effect.map(
        host.run(skillsAddArgs(addSourceOf(group), agents), {
          env,
          cwd,
          inherit: true,
        }),
        (r) => r.code !== 0
      )
    )).flatMap((group) => group.refs);

    yield* fs.remove(cwd, { recursive: true }).pipe(Effect.ignore);

    yield* writeAddedSkills(
      data,
      wanted,
      refs.filter((ref) => !failed.includes(ref))
    );

    const fresh = missing.filter((ref) => !failed.includes(ref));

    if (fresh.length > 0) {
      yield* out.log(
        `skills: added ${inWords(fresh.map(refText))} for ${agents.join(", ")}`
      );
    }

    if (failed.length > 0) {
      yield* out.warn(
        `skills: ${inWords(failed.map(refText))} did not install, trying again on the next start`
      );
    }

    return byRepo(normalizeRefs(fresh)).length;
  });

/**
 * Adds the chosen skills when T3 did not start. A T3 that starts runs the setup, which adds them;
 * one that keeps running would wait for its next start. Returns how many repos it added from.
 */
export const installAddedSkills = (
  config: Pick<ServeConfig, "data" | "setup">,
  agents: readonly string[],
  chosen: SkillRefs,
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

const removeRepoSkills = (
  data: string,
  group: RepoRefs,
  busy: Option.Option<number>
) =>
  Effect.gen(function* () {
    if (Option.isSome(busy)) {
      return yield* new SkillRemovalFailed({
        message: stillSettingUp(busy.value),
      });
    }

    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const argv = skillsRemoveArgs(removeWordsOf(group));

    yield* forgetAddedSkills(data, group.refs).pipe(
      Effect.mapError(
        ({ message }) =>
          new SkillRemovalFailed({
            message: `cannot write ${skillsAddedFile(data)}`,
            hint: message,
          })
      )
    );

    const cwd = mkdtempSync(path.join(tmpdir(), "devbox-skills-"));

    const ran = yield* host.run(argv, {
      cwd,
      env: processEnv(settingsFor(data), process.env.PATH ?? ""),
      timeoutMs: FIVE_MINUTES,
    });

    yield* fs.remove(cwd, { recursive: true }).pipe(Effect.ignore);

    if (ran.code !== 0) {
      return yield* new SkillRemovalFailed({
        message: `${argv.join(" ")} exited with ${ran.code}`,
        hint: ran.stderr.trim() || undefined,
      });
    }

    yield* out.check(true, `removed ${refsInWords(group)} from your agents`);

    return 1;
  });

/**
 * Takes off with `npx skills` each ref the machine has and no longer chooses. A whole repo goes by
 * its source, which takes every skill the lock says it added, the ones still chosen from it too, so
 * those go back on at once. Once the list is recorded, the old stamp of a machine that had every
 * skill has nothing left to say, so it goes. While another process adds the skills chosen before
 * this run, each ref stays for the next run to take off, or that process would put it back. A
 * machine set up with `--no-setup` installs no skills, so it removes none. Returns how many things
 * changed.
 */
export const removeDroppedSkills = (
  config: Pick<ServeConfig, "data" | "setup">,
  agents: readonly string[],
  refs: { readonly chosen: SkillRefs; readonly before: SkillRefs },
  started: boolean
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    if (!config.setup) {
      return 0;
    }

    const busy = yield* installingTheOldChoice(config.data, started);

    const removed = yield* removeUnchosenSkills(
      config.data,
      refs,
      (group) => removeRepoSkills(config.data, group, busy),
      (group, error) =>
        out.check(
          false,
          `${refsInWords(group)} ${group.refs.length === 1 ? "is" : "are"} not removed. The next devbox up tries again`,
          error.hint === undefined
            ? error.message
            : `${error.message}: ${error.hint}`
        )
    );

    yield* fs
      .remove(oldSkillsStamp(config.data), { force: true })
      .pipe(Effect.ignore);

    const whole = removed.taken.flatMap((group) =>
      group.refs.filter((ref) => ref.skill === null)
    );

    if (!refs.chosen.some((ref) => covers(whole, ref))) {
      return removed.changes;
    }

    return (
      removed.changes +
      (yield* whileSettingUp(
        config.data,
        installSkills(
          config.data,
          processEnv(settingsFor(config.data), process.env.PATH ?? ""),
          agents,
          refs.chosen
        )
      ))
    );
  });

/** Links the instructions into each Claude home. Whether each link it had to make is made. */
export const linkInstructions = (
  config: Pick<ServeConfig, "data" | "baseDir">,
  home: string,
  shippedPath: string = SHIPPED_INSTRUCTIONS
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const sourcePath = instructionsPath(config.data);
    const text = yield* fs.readFileString(sourcePath).pipe(Effect.option);

    if (Option.isNone(text)) {
      return true;
    }

    const source = { path: sourcePath, text: text.value };

    const settings = yield* fs
      .readFileString(t3SettingsPath(config.baseDir))
      .pipe(Effect.option);

    let placed = true;

    const linked = yield* Effect.filter(
      claudeHomes(settings, home, config.data),
      (dir) =>
        Effect.gen(function* () {
          const linkPath = path.join(dir, "CLAUDE.md");

          const target = yield* fs.readLink(linkPath).pipe(Effect.option);

          const now = Option.contains(target, shippedPath)
            ? { target: Option.none(), text: Option.none() }
            : {
                target,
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
                Effect.catch(() =>
                  Effect.sync(() => {
                    placed = false;

                    return false;
                  })
                )
              ),
          });
        })
    );

    yield* out.log(
      linked.length === 0
        ? "instructions: up to date"
        : `instructions: linked CLAUDE.md in ${linked.join(", ")}`
    );

    return placed;
  });

const heldSkills = (dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const entries = yield* fs
      .readDirectoryEntries(dir)
      .pipe(Effect.orElseSucceed(() => []));

    return entries.flatMap((entry) =>
      entry.type === "Directory" && !entry.name.startsWith(".")
        ? [entry.name]
        : []
    );
  });

const linksInto = (home: string, dir: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const entries = yield* fs
      .readDirectoryEntries(home)
      .pipe(Effect.orElseSucceed(() => []));

    return yield* Effect.filter(
      entries.flatMap((entry) =>
        entry.type === "SymbolicLink" ? [entry.name] : []
      ),
      (name) =>
        fs.readLink(path.join(home, name)).pipe(
          Effect.map((target) => path.dirname(target) === dir),
          Effect.orElseSucceed(() => false)
        )
    );
  });

/**
 * Links each skill devbox added into the `skills` of every other Claude home, pointing at the copy
 * `npx skills` wrote in the default home, so one copy serves every provider instance and updating it
 * updates them all. A skill directory that is not a link devbox made is the user's own: it stays,
 * with one line that says so. A link to a skill no longer added goes, so a dropped skill leaves
 * every home. Returns how many homes changed.
 */
export const linkSkills = (
  config: Pick<ServeConfig, "data" | "baseDir">,
  home: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const settings = yield* fs
      .readFileString(t3SettingsPath(config.baseDir))
      .pipe(Effect.option);

    const dir = skillsDir(defaultClaudeHome(config.data));
    const added = yield* readAddedSkills(config.data);
    const wanted = addedSkillNames(added.refs, yield* heldSkills(dir));

    const others = claudeHomes(settings, home, config.data).filter(
      (candidate) => candidate !== defaultClaudeHome(config.data)
    );

    const changed = yield* Effect.filter(others, (other) =>
      Effect.gen(function* () {
        const into = skillsDir(other);
        const names = new Set([...wanted, ...(yield* linksInto(into, dir))]);

        const changes = yield* Effect.filter([...names], (name) =>
          Effect.gen(function* () {
            const linkPath = path.join(into, name);
            const source = { path: path.join(dir, name), dir };

            const now = {
              target: yield* fs.readLink(linkPath).pipe(Effect.option),
              there: yield* fs
                .exists(linkPath)
                .pipe(Effect.orElseSucceed(() => false)),
            };

            return yield* SkillLink.$match(
              skillLink(now, source, wanted.includes(name)),
              {
                Linked: () => Effect.succeed(false),
                NotOurs: () =>
                  out
                    .warn(
                      `skills: left ${linkPath} alone, it is not a link devbox made`
                    )
                    .pipe(Effect.as(false)),
                Link: () =>
                  fs.makeDirectory(into, { recursive: true }).pipe(
                    Effect.andThen(fs.remove(linkPath, { force: true })),
                    Effect.andThen(fs.symlink(source.path, linkPath)),
                    Effect.as(true),
                    Effect.orElseSucceed(() => false)
                  ),
                Unlink: () =>
                  fs.remove(linkPath, { force: true }).pipe(
                    Effect.as(true),
                    Effect.orElseSucceed(() => false)
                  ),
              }
            );
          })
        );

        return changes.length > 0;
      })
    );

    yield* out.log(
      changed.length === 0
        ? "skill links: up to date"
        : `skill links: ${wanted.length} skill${wanted.length === 1 ? "" : "s"} in ${changed.map(skillsDir).join(", ")}`
    );

    return changed.length;
  });

/**
 * Links the skills when T3 did not start. A T3 that starts runs the setup, which links them; one
 * that keeps running would wait for its next start. Returns how many homes changed.
 */
export const linkAddedSkills = (
  config: Pick<ServeConfig, "data" | "baseDir" | "setup">,
  home: string,
  claude: boolean,
  started: boolean
) =>
  !(config.setup && claude) || started
    ? Effect.succeed(0)
    : linkSkills(config, home);

/**
 * The setup that runs after T3 Code starts. Whether each file it had to write is written: nothing
 * else writes those, so `devbox up` runs the setup again when one is not.
 */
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
    let placed = yield* setupShell(home);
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
      placed = (yield* linkInstructions(config, home)) && placed;
      yield* linkSkills(config, home);
    }

    yield* out.log("setup: done");

    return placed;
  });

import path from "node:path";

import { Brand, Effect, FileSystem, Option, Result, Schema } from "effect";

import { AGENT_IDS, AGENTS, Install } from "./agent-list.ts";
import type { Agent, AgentId } from "./agent-list.ts";
import {
  idsJson,
  parseIdsFlag,
  pickIds,
  readInstalled,
  readSavedIds,
  recordChosen,
  removeUnchosen,
} from "./choice.ts";
import type { Had, Registry } from "./choice.ts";
import { Host } from "./host.ts";
import { Output } from "./output.ts";
import { exists } from "./paths.ts";
import { processEnv, shellQuote } from "./settings.ts";

const agentOf = (id: AgentId) => {
  const agent: Agent | undefined = AGENTS.find(
    (candidate) => candidate.id === id
  );

  if (agent === undefined) {
    throw new Error(`devbox does not know the agent ${id}`);
  }

  return agent;
};

export const isAgentId = (word: string): word is AgentId =>
  AGENTS.some((agent) => agent.id === word);

export const AGENT_REGISTRY: Registry<AgentId> = {
  noun: "agent",
  ids: AGENT_IDS,
  nameOf: (id) => agentOf(id).name,
  example: "claude,codex",
};

/** Unique and in AGENTS order, so two lists that mean the same set serialize the same. Only `normalize` builds one. */
export type AgentIds = Brand.Branded<readonly AgentId[], "AgentIds">;

const AgentIds = Brand.nominal<AgentIds>();

export const normalize = (ids: Iterable<AgentId>) => {
  const wanted = new Set(ids);

  return AgentIds(
    AGENTS.flatMap((agent) => (wanted.has(agent.id) ? [agent.id] : []))
  );
};

/** `--agents`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseAgentsFlag = (text: string) =>
  Result.map(parseIdsFlag(AGENT_REGISTRY, text), (ids) =>
    ids === "pick" ? ids : normalize(ids)
  );

const CHOICE_SOURCES = ["flag", "picked", "saved", "kept", "default"] as const;

export interface AgentChoice {
  readonly ids: AgentIds;
  /** `default` is no agent, for a machine nobody chose for. */
  readonly from: (typeof CHOICE_SOURCES)[number];
}

export const agentsFile = (data: string) =>
  path.join(data, ".config", "devbox", "agents.json");

/**
 * Whether an agent installed is judged by this file, not by the installer's exit code: Devin's
 * installer ends with a login that fails without a terminal.
 */
export const agentBin = (data: string, id: AgentId) =>
  path.join(data, ".local", "bin", agentOf(id).bin);

export const agentsJson = (ids: AgentIds) => idsJson(AGENT_REGISTRY, ids);

/** Ids that AGENTS no longer lists are dropped with a warning, and a file that does not decode counts as absent. */
export const readSavedAgents = (data: string) =>
  Effect.map(
    readSavedIds(AGENT_REGISTRY, agentsFile(data)),
    Option.map(normalize)
  );

const pickAgents = (ticked: AgentIds) =>
  Effect.map(
    pickIds(
      AGENT_REGISTRY,
      "Which agent CLIs should this machine have?",
      ticked
    ),
    normalize
  );

/** The flag wins, then what the machine had. With neither, a terminal gets the picker and no terminal gets no agent. */
export const chooseAgents = (
  flag: Option.Option<"pick" | AgentIds>,
  had: Had<AgentIds>
) =>
  Effect.gen(function* () {
    if (Option.isSome(flag)) {
      if (flag.value !== "pick") {
        return { ids: flag.value, from: "flag" as const };
      }

      return { ids: yield* pickAgents(had.ids), from: "picked" as const };
    }

    if (had.from !== "default") {
      return had;
    }

    return yield* pickAgents(had.ids).pipe(
      Effect.map((ids) => ({ ids, from: "picked" as const })),
      Effect.catchTag("UsageError", () => Effect.succeed(had))
    );
  });

export const presentAgents = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    return new Map(
      yield* Effect.forEach(AGENTS, ({ id, bin }) =>
        Effect.gen(function* () {
          const installed = yield* exists(agentBin(data, id));

          return [id, installed || (yield* host.which(bin))] as const;
        })
      )
    );
  });

const FIVE_MINUTES = 300_000;

/** Installs into `<data>/.local`. A Script installer runs with HOME=<data>, detached from any terminal, because Devin's starts a login. */
export const installAgent = (id: AgentId, data: string, npm: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const env = processEnv(data);

    return yield* Install.$match(agentOf(id).install, {
      Npm: ({ pkg }) =>
        host.run(
          [
            npm,
            "install",
            "-g",
            "--prefix",
            path.join(data, ".local"),
            `${pkg}@latest`,
          ],
          {
            env,
          }
        ),
      Script: ({ url }) =>
        Effect.gen(function* () {
          const script = yield* host.run(["curl", "-fsSL", url]);

          if (script.code !== 0) {
            return script;
          }

          const detach = (yield* host.which("setsid")) ? ["setsid"] : [];

          return yield* host.run([...detach, "bash"], {
            stdin: script.stdout,
            env: { ...env, HOME: data },
            timeoutMs: FIVE_MINUTES,
          });
        }),
    });
  });

const updateAgent = (
  id: AgentId,
  data: string,
  npm: string,
  installed: boolean
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const env = processEnv(data);
    const { name, install } = agentOf(id);

    if (!installed) {
      return yield* out.warn(
        `agents: ${name} is chosen but not installed, run \`devbox up\``
      );
    }

    if (install._tag === "Script") {
      return;
    }

    const ran = yield* host.run(
      [
        npm,
        "install",
        "-g",
        "--prefix",
        path.join(data, ".local"),
        `${install.pkg}@latest`,
      ],
      { env, timeoutMs: FIVE_MINUTES }
    );

    yield* ran.code === 0
      ? out.log(`agents: ${name} is current`)
      : out.warn(`agents: ${name} did not update, exit ${ran.code}`);
  });

/** Best effort and never fails. Npm agents reinstall `@latest`; Script agents are left alone. */
export const updateAgents = (data: string, ids: AgentIds, npm: string) =>
  Effect.gen(function* () {
    const present = yield* presentAgents(data);

    yield* Effect.forEach(
      ids,
      (id) => updateAgent(id, data, npm, present.get(id) === true),
      { discard: true }
    );
  });

export const skillsAgentsOf = (ids: AgentIds) =>
  ids.flatMap((id) => agentOf(id).skills ?? []);

export const loginHint = (id: AgentId) => agentOf(id).login;

export const agentName = (id: AgentId) => agentOf(id).name;

export class AgentInstallFailed extends Schema.TaggedError<AgentInstallFailed>()(
  "AgentInstallFailed",
  { id: Schema.String, code: Schema.Number, detail: Schema.String }
) {
  override get message() {
    return `${this.id} did not install, exit ${this.code}`;
  }
}

/** Why an agent's CLI did not come off. It never fails `devbox up`; the next run tries again. */
export class AgentRemovalFailed extends Schema.TaggedError<AgentRemovalFailed>()(
  "AgentRemovalFailed",
  { message: Schema.String, hint: Schema.optional(Schema.String) }
) {}

const removeAgent = (data: string, npm: string, id: AgentId) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;
    const bin = agentBin(data, id);

    if (!(yield* exists(bin))) {
      return 0;
    }

    const { install } = agentOf(id);

    if (Install.$is("Npm")(install)) {
      const argv = [
        npm,
        "rm",
        "-g",
        "--prefix",
        path.join(data, ".local"),
        install.pkg,
      ];

      const ran = yield* host.run(argv, {
        env: processEnv(data),
        timeoutMs: FIVE_MINUTES,
      });

      if (ran.code !== 0) {
        return yield* new AgentRemovalFailed({
          message: `${argv.join(" ")} exited with ${ran.code}`,
          hint: ran.stderr.trim() || undefined,
        });
      }
    } else {
      yield* fs
        .remove(bin)
        .pipe(
          Effect.mapError(
            (error) => new AgentRemovalFailed({ message: error.message })
          )
        );
    }

    yield* out.check(
      true,
      `removed ${agentName(id)} from ${path.dirname(bin)}. Its settings and login stay`
    );

    return 1;
  });

interface Ids {
  readonly chosen: AgentIds;
  readonly before: readonly AgentId[];
}

/**
 * Notes the chosen agent CLIs as devbox's to take off later, before any is installed. One already
 * in `<data>/.local/bin` that devbox did not put there is the person's, as Claude Code's own
 * installer leaves it.
 */
export const recordChosenAgents = (data: string, ids: Ids) =>
  Effect.gen(function* () {
    const present = yield* Effect.filter(ids.chosen, (id) =>
      exists(agentBin(data, id))
    );

    yield* recordChosen(AGENT_REGISTRY, data, ids, present);
  });

/** The agents whose command is in `<data>/.local/bin` now. */
export const agentsIn = (data: string) =>
  Effect.filter(AGENT_IDS, (id) => exists(agentBin(data, id)));

const leaveAgent = (data: string, id: AgentId) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (yield* exists(agentBin(data, id))) {
      yield* out.note(
        `${agentName(id)} came onto this machine while this run was going, so it stays. This run did not know it was there when it chose the agents`
      );
    }

    return 0;
  });

const shellWord = (word: string) =>
  /^[\w./@:+-]+$/u.test(word) ? word : shellQuote(word);

const byHand = (data: string, npm: string, id: AgentId) =>
  Effect.gen(function* () {
    const { install } = agentOf(id);
    const own = path.join(data, ".local");

    const isFromNpm =
      Install.$is("Npm")(install) &&
      (yield* exists(path.join(own, "lib", "node_modules", install.pkg)));

    return isFromNpm
      ? `${shellWord(npm)} rm -g --prefix ${shellWord(own)} ${install.pkg}`
      : `rm ${shellWord(agentBin(data, id))}`;
  });

const noteStaying = (data: string, npm: string, id: AgentId) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (yield* exists(agentBin(data, id))) {
      yield* out.note(
        `${agentName(id)} is not devbox's to take off, so it stays. \`${yield* byHand(data, npm, id)}\` takes it off`
      );
    }
  });

/**
 * Takes off each agent CLI the machine has and no longer chooses: `npm rm -g` for one from npm,
 * and the launcher its install script put in `<data>/.local/bin` for the others. Its settings and
 * login, and a copy devbox did not install, stay. `dropped` is the agents this run was told to take
 * off, or asked about, and it says so of each of them that stays as it is not devbox's. `seen` is the
 * ones there when this run chose. An agent in neither was not known to this run: it stays, and is the
 * person's from then on. One that fails prints a failed check and the rest go on. Returns how many
 * things changed.
 */
export const removeDroppedAgents = (
  data: string,
  npm: string,
  {
    chosen,
    dropped,
    seen,
  }: {
    readonly chosen: AgentIds;
    readonly dropped: readonly AgentId[];
    readonly seen: readonly AgentId[];
  }
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const isKnown = (id: AgentId) => dropped.includes(id) || seen.includes(id);

    const changes = yield* removeUnchosen(
      AGENT_REGISTRY,
      data,
      { chosen, before: dropped },
      (id) => (isKnown(id) ? removeAgent(data, npm, id) : leaveAgent(data, id)),
      (id, error) =>
        out.check(
          false,
          `${agentName(id)} is not removed. The next devbox up tries again`,
          error.hint === undefined
            ? error.message
            : `${error.message}: ${error.hint}`
        )
    );

    const stuck = yield* readInstalled(AGENT_REGISTRY, data, []);

    for (const id of dropped) {
      if (!stuck.includes(id)) {
        yield* noteStaying(data, npm, id);
      }
    }

    return changes;
  });

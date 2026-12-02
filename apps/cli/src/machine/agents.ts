import path from "node:path";

import {
  Brand,
  Data,
  Effect,
  FileSystem,
  Option,
  Result,
  Schema,
} from "effect";

import { Output } from "../output.ts";
import { AGENT_IDS, AGENTS, Install } from "./agent-list.ts";
import type { Agent, AgentId } from "./agent-list.ts";
import { idsJson, parseIdsFlag, pickIds, readSavedIds } from "./choice.ts";
import type { Registry } from "./choice.ts";
import { Host } from "./host.ts";
import { processEnv, settingsFor } from "./settings.ts";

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

const REGISTRY: Registry<AgentId> = {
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

export const DEFAULT_AGENTS = normalize(
  AGENTS.flatMap((agent) => (agent.byDefault ? [agent.id] : []))
);

export type AgentsFlag = Data.TaggedEnum<{
  Pick: {};
  Set: { readonly ids: AgentIds };
}>;

export const AgentsFlag = Data.taggedEnum<AgentsFlag>();

/** `--agents`: `pick`, `none`, or a comma list of ids. The failure names the bad word. */
export const parseAgentsFlag = (text: string) =>
  Result.map(parseIdsFlag(REGISTRY, text), (ids) =>
    ids === "pick" ? AgentsFlag.Pick() : AgentsFlag.Set({ ids: normalize(ids) })
  );

const CHOICE_SOURCES = ["flag", "picked", "saved", "default"] as const;

export interface AgentChoice {
  readonly ids: AgentIds;
  readonly from: (typeof CHOICE_SOURCES)[number];
}

/** A person made the choice, so it is saved. Defaults used for lack of a terminal are not. */
export const remembered = (choice: AgentChoice) =>
  choice.from === "flag" || choice.from === "picked";

export const agentsFile = (data: string) =>
  path.join(data, ".config", "devbox", "agents.json");

/**
 * Whether an agent installed is judged by this file, not by the installer's exit code: Devin's
 * installer ends with a login that fails without a terminal.
 */
export const agentBin = (data: string, id: AgentId) =>
  path.join(data, ".local", "bin", agentOf(id).bin);

export const agentsJson = (ids: AgentIds) => idsJson(REGISTRY, ids);

/** Ids that AGENTS no longer lists are dropped with a warning, and a file that does not decode counts as absent. */
export const readSavedAgents = (data: string) =>
  Effect.map(readSavedIds(REGISTRY, agentsFile(data)), Option.map(normalize));

/** Saved, else the defaults. `serve` uses this; it never asks. */
export const currentAgents = (data: string) =>
  Effect.map(
    readSavedAgents(data),
    Option.getOrElse(() => DEFAULT_AGENTS)
  );

const pickAgents = (ticked: AgentIds) =>
  Effect.map(
    pickIds(REGISTRY, "Which agent CLIs should this machine have?", ticked),
    normalize
  );

/** The flag wins, then the saved list. With neither, a terminal gets the picker and no terminal gets the defaults. */
export const chooseAgents = (
  flag: Option.Option<AgentsFlag>,
  saved: Option.Option<AgentIds>
) =>
  Effect.gen(function* () {
    const ticked = Option.getOrElse(saved, () => DEFAULT_AGENTS);

    if (Option.isSome(flag)) {
      if (flag.value._tag === "Set") {
        return { ids: flag.value.ids, from: "flag" as const };
      }

      return { ids: yield* pickAgents(ticked), from: "picked" as const };
    }

    if (Option.isSome(saved)) {
      return { ids: saved.value, from: "saved" as const };
    }

    return yield* pickAgents(ticked).pipe(
      Effect.map((ids) => ({ ids, from: "picked" as const })),
      Effect.catchTag("UsageError", () =>
        Effect.succeed({ ids: ticked, from: "default" as const })
      )
    );
  });

export const presentAgents = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    return new Map(
      yield* Effect.forEach(AGENTS, ({ id, bin }) =>
        Effect.gen(function* () {
          const installed = yield* fs
            .exists(agentBin(data, id))
            .pipe(Effect.orElseSucceed(() => false));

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
    const env = processEnv(settingsFor(data), process.env.PATH ?? "");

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
    const env = processEnv(settingsFor(data), process.env.PATH ?? "");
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

export const removeHint = (id: AgentId, data: string) =>
  Install.$match(agentOf(id).install, {
    Npm: ({ pkg }) =>
      `\`npm rm -g --prefix ${path.join(data, ".local")} ${pkg}\` removes it`,
    Script: () => `delete ${agentBin(data, id)} to remove it`,
  });

export const agentName = (id: AgentId) => agentOf(id).name;

export class AgentInstallFailed extends Schema.TaggedError<AgentInstallFailed>()(
  "AgentInstallFailed",
  { id: Schema.String, code: Schema.Number, detail: Schema.String }
) {
  override get message() {
    return `${this.id} did not install, exit ${this.code}`;
  }
}

import { Data } from "effect";

/** How an agent gets onto the machine without sudo. It also says who keeps it current. */
export type Install = Data.TaggedEnum<{
  /** `curl -fsSL url | bash` with HOME=<data>. devbox never updates it: Claude Code, Antigravity and Grok update themselves, and `devin update` only runs on a terminal. */
  Script: { readonly url: string };
  /** `npm install -g --prefix <data>/.local <pkg>@latest`, run again by `serve` at each start. */
  Npm: { readonly pkg: string };
}>;

export const Install = Data.taggedEnum<Install>();

export interface Agent {
  readonly id: string;
  readonly name: string;
  readonly bin: string;
  readonly install: Install;
  /** The `npx skills --agent` name. Undefined means the agent takes no skills. */
  readonly skills: string | undefined;
  readonly login: string;
  readonly byDefault: boolean;
}

/** The one list of agents. Its order is the display order and the order of agents.json. */
export const AGENTS = [
  {
    id: "claude",
    name: "Claude Code",
    bin: "claude",
    install: Install.Script({ url: "https://claude.ai/install.sh" }),
    skills: "claude-code",
    login: "claude auth login",
    byDefault: true,
  },
  {
    id: "codex",
    name: "Codex",
    bin: "codex",
    install: Install.Npm({ pkg: "@openai/codex" }),
    skills: "codex",
    login: "codex login --device-auth",
    byDefault: true,
  },
  {
    id: "devin",
    name: "Devin",
    bin: "devin",
    install: Install.Script({ url: "https://cli.devin.ai/install.sh" }),
    skills: "devin",
    login: "devin configure",
    byDefault: false,
  },
  {
    id: "opencode",
    name: "OpenCode",
    bin: "opencode",
    install: Install.Npm({ pkg: "opencode-ai" }),
    skills: "opencode",
    login: "opencode auth login",
    byDefault: false,
  },
  {
    id: "agy",
    name: "Antigravity CLI",
    bin: "agy",
    install: Install.Script({
      url: "https://antigravity.google/cli/install.sh",
    }),
    skills: "antigravity-cli",
    login: "agy",
    byDefault: false,
  },
  {
    id: "grok",
    name: "Grok Build",
    bin: "grok",
    install: Install.Script({ url: "https://x.ai/cli/install.sh" }),
    skills: "grok",
    login: "grok login --device-auth",
    byDefault: false,
  },
] as const satisfies readonly Agent[];

export type AgentId = (typeof AGENTS)[number]["id"];

export const AGENT_IDS: readonly AgentId[] = AGENTS.map((agent) => agent.id);

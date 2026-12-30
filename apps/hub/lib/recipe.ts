import { sameRefs, toggledRef } from "./skills";
import type { SkillRef } from "./skills";

/** What a new machine gets and how to reach it, and the one command that sets it up. */
export const INSTALL_URL =
  "https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh";

export const AGENTS = [
  { id: "claude", name: "Claude Code", why: "Anthropic's coding agent." },
  { id: "codex", name: "Codex", why: "OpenAI's coding agent." },
  { id: "devin", name: "Devin", why: "Cognition's agent, for the terminal." },
  { id: "opencode", name: "OpenCode", why: "Open source, with any model." },
  { id: "agy", name: "Antigravity CLI", why: "Google's coding agent." },
  { id: "grok", name: "Grok Build", why: "xAI's coding agent." },
] as const;

export type AgentId = (typeof AGENTS)[number]["id"];

export const APPS = [
  {
    id: "t3",
    name: "T3 Code",
    why: "The agents' server, which T3 Code's apps link to.",
  },
  {
    id: "rex",
    name: "Rex",
    why: "Terminals you open from any device on the tailnet.",
  },
  {
    id: "herdr",
    name: "herdr",
    why: "Runs several agents side by side in one terminal.",
  },
  {
    id: "orca",
    name: "Orca",
    why: "Keeps worktrees and agents running for the Orca app.",
  },
  {
    id: "agent-browser",
    name: "agent-browser",
    why: "A browser your agents can drive to check web work.",
  },
  {
    id: "board",
    name: "Board",
    why: "Channels, threads and tasks your agents coordinate on.",
  },
  {
    id: "capy",
    name: "Capy",
    why: "Runs your Capy threads on this machine, once you pair it.",
  },
] as const;

export type AppId = (typeof APPS)[number]["id"];

export const TOOLS = [
  { id: "node", name: "Node.js", why: "JavaScript, with npm." },
  { id: "python", name: "Python", why: "The latest CPython." },
  { id: "uv", name: "uv", why: "Python packages and projects, fast." },
  { id: "go", name: "Go", why: "The Go toolchain." },
  { id: "rust", name: "Rust", why: "rustc and cargo." },
  { id: "deno", name: "Deno", why: "A JavaScript and TypeScript runtime." },
  { id: "pnpm", name: "pnpm", why: "Node packages, from one shared store." },
  { id: "java", name: "Java", why: "The latest OpenJDK." },
  { id: "zig", name: "Zig", why: "The Zig compiler and build system." },
  { id: "terraform", name: "Terraform", why: "Infrastructure as code." },
  { id: "kubectl", name: "kubectl", why: "The Kubernetes command line." },
] as const;

export type ToolId = (typeof TOOLS)[number]["id"];

/** What a machine gets. */
export interface Spec {
  readonly agents: readonly AgentId[];
  readonly apps: readonly AppId[];
  readonly tools: readonly ToolId[];
  /** Each ref once, and no single skill beside its whole repo, as `normalizeRefs` leaves them. */
  readonly skills: readonly SkillRef[];
}

/** devbox alone, which is what a new machine gets while nothing is ticked. */
export const NOTHING: Spec = { agents: [], apps: [], tools: [], skills: [] };

/** The CLI's list of the same name. Its test page-recipe.test.ts keeps the two equal. */
export const NEED_AN_AGENT: readonly AppId[] = [
  "t3",
  "herdr",
  "orca",
  "agent-browser",
  "board",
];

const sameSet = (a: readonly string[], b: readonly string[]) => {
  const inA = new Set(a);
  const inB = new Set(b);

  return inA.size === inB.size && [...inA].every((item) => inB.has(item));
};

/** Whether two specs choose the same agents, apps, tools and skills, in any order. */
export const sameSpec = (a: Spec, b: Spec) =>
  sameSet(a.agents, b.agents) &&
  sameSet(a.apps, b.apps) &&
  sameSet(a.tools, b.tools) &&
  sameRefs(a.skills, b.skills);

/** One tick of a spec: what a chip or a skill's toggle flips. */
export type Tick =
  | { readonly kind: "agents"; readonly id: AgentId }
  | { readonly kind: "apps"; readonly id: AppId }
  | { readonly kind: "tools"; readonly id: ToolId }
  | { readonly kind: "skills"; readonly id: SkillRef };

const ORDER = {
  agents: AGENTS.map(({ id }) => id),
  apps: APPS.map(({ id }) => id),
  tools: TOOLS.map(({ id }) => id),
};

const flipped = <Id extends string>(
  list: readonly Id[],
  id: Id,
  order: readonly Id[]
) => {
  const on = new Set(list);

  if (on.has(id)) {
    on.delete(id);
  } else {
    on.add(id);
  }

  return order.filter((item) => on.has(item));
};

/**
 * The spec with one agent, app, tool or skill ticked or unticked: agents, apps and tools in catalog
 * order, and skills as `toggledRef` leaves them.
 */
export const toggled = (spec: Spec, tick: Tick) => {
  switch (tick.kind) {
    case "agents": {
      return {
        ...spec,
        agents: flipped(spec.agents, tick.id, ORDER.agents),
      } satisfies Spec;
    }

    case "apps": {
      return {
        ...spec,
        apps: flipped(spec.apps, tick.id, ORDER.apps),
      } satisfies Spec;
    }

    case "tools": {
      return {
        ...spec,
        tools: flipped(spec.tools, tick.id, ORDER.tools),
      } satisfies Spec;
    }

    case "skills": {
      return {
        ...spec,
        skills: toggledRef(spec.skills, tick.id),
      } satisfies Spec;
    }

    default: {
      return tick satisfies never;
    }
  }
};

export const SSH_PORT = 22;

/** The machine one of yours reaches over ssh to install devbox there, and the name it takes. */
export interface Target {
  readonly name: string;
  readonly user: string;
  readonly host: string;
  readonly port: number;
  readonly jump: string | null;
}

/** The hub the machine trusts, and on Cloudflare the one-time code it joins with. */
export interface RecipeHub {
  readonly key: string;
  readonly join: { readonly url: string; readonly code: string } | null;
}

/** What the command pasted on the machine itself sets up. */
export interface Recipe extends Spec {
  readonly name: string;
  /**
   * What a hub on Cloudflare may ask root for there. The command names `workspace` after them, which
   * is what the hub may ask of a spoke, since devboxd does nothing a list leaves out.
   */
  readonly ops: readonly string[];
  readonly hub: RecipeHub;
}

export type Field = "name" | "user" | "host" | "port" | "jump" | "hub";

export type Problems = Partial<Record<Field, string>>;

type Built =
  | { readonly ok: true; readonly command: string }
  | { readonly ok: false; readonly problems: Problems };

// WARNING: these patterns keep shell words and ssh options out of the command and the install; loosen none without a test in recipe.test.ts.
const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;
const USER = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/u;
const HOST = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/u;

const HOP =
  /^(?:[A-Za-z_][A-Za-z0-9._-]{0,31}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,252}(?::\d{1,5})?$/u;

const TOKEN = /^[A-Za-z0-9_-]+$/u;
const OP = /^[a-z][a-z-]{0,62}$/u;
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/u;
const MAX_PORT = 65_535;
const MAX_HOPS = 4;

const listed = (ids: readonly string[]) =>
  ids.length === 0 ? "none" : ids.join(",");

const SPOKE_OP = "workspace";

const opsFlag = (ops: readonly string[]) =>
  `--ops ${[...ops, SPOKE_OP].join(",")}`;

const FETCH = `curl -fsSL ${INSTALL_URL} |`;

const joining = (code: string) => `${FETCH} DEVBOX_JOIN=${code} sh -s -- up`;

const pasteCommand = ({
  agents,
  apps,
  hub,
  name,
  ops,
  skills,
  tools,
}: Recipe) =>
  [
    hub.join === null ? `${FETCH} sh -s -- up` : joining(hub.join.code),
    `--name ${name}`,
    `--agents ${listed(agents)}`,
    `--apps ${listed(apps)}`,
    `--tools ${listed(tools)}`,
    `--skills ${listed(skills)}`,
    `--spoke --trust=${hub.key}`,
    hub.join === null ? null : `--hub-url ${hub.join.url} ${opsFlag(ops)}`,
  ]
    .filter((part) => part !== null)
    .join(" ");

const isPort = (port: number) =>
  Number.isInteger(port) && port >= 1 && port <= MAX_PORT;

const opsFit = (ops: readonly string[]) => ops.every((op) => OP.test(op));

const hopFits = (hop: string) => {
  const [, port] = hop.split(":");

  return HOP.test(hop) && (port === undefined || isPort(Number(port)));
};

const hopsFit = (jump: string) => {
  const hops = jump.split(",");

  return hops.length <= MAX_HOPS && hops.every(hopFits);
};

/** What is wrong with a machine's name, or null when a hub and a command both take it. */
export const nameProblem = (name: string) =>
  NAME.test(name)
    ? null
    : "A name is letters, digits, '.' and '-', starting with a letter or digit.";

const nameProblems = (name: string) => {
  const problems: Problems = {};
  const problem = nameProblem(name);

  if (problem !== null) {
    problems.name = problem;
  }

  return problems;
};

/**
 * What is wrong with an install's target: the values the spoke refuses too. Nothing passes that
 * could carry a shell word or an ssh option.
 */
export const targetProblems = (target: Target) => {
  const problems = nameProblems(target.name);

  if (!USER.test(target.user)) {
    problems.user =
      "A user is letters, digits, '.', '_' and '-', starting with a letter.";
  }

  if (!HOST.test(target.host)) {
    problems.host = "A host is a name or an address, such as edge-7.";
  }

  if (!isPort(target.port)) {
    problems.port = "A port is a number from 1 to 65535.";
  }

  if (target.jump !== null && !hopsFit(target.jump)) {
    problems.jump =
      "A jump host is [user@]host[:port], comma between hops, four at most.";
  }

  return problems;
};

const joinFits = ({ hub: { join }, ops }: Recipe) =>
  join === null ||
  (ORIGIN.test(join.url) && TOKEN.test(join.code) && opsFit(ops));

/**
 * The one command, pasted on the machine, that installs devbox there and joins it to the hub, or
 * what is wrong with the recipe. Nothing is built from a value that could carry a shell word.
 */
export const commandFor = (recipe: Recipe) => {
  const problems = nameProblems(recipe.name);

  if (!TOKEN.test(recipe.hub.key) || !joinFits(recipe)) {
    problems.hub = "The hub gave a key, address or code this page cannot use.";
  }

  if (Object.keys(problems).length > 0) {
    return { ok: false, problems } satisfies Built;
  }

  return { ok: true, command: pasteCommand(recipe) } satisfies Built;
};

/**
 * The command that adds devboxd, as root, to a machine set up without it, or null for a code or
 * an op that could carry a shell word. It installs the newest devbox first, since the one there may not know
 * `--root`. devbox up keeps every flag it is not given, so no other is named.
 */
export const rootCommand = (code: string, ops: readonly string[]) =>
  TOKEN.test(code) && opsFit(ops)
    ? `${joining(code)} --root ${opsFlag(ops)}`
    : null;

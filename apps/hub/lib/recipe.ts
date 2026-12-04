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

export const DEFAULT_AGENTS: readonly AgentId[] = ["claude", "codex"];

export const APPS = [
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
}

/** A starting point in the page. It only fills the choices, and nothing records which one was used. */
export const TEMPLATES = [
  {
    id: "agents-server",
    name: "Agents server",
    why: "Claude Code and Codex, herdr and agent-browser, with Node, Python and uv.",
    spec: {
      agents: ["claude", "codex"],
      apps: ["herdr", "agent-browser"],
      tools: ["node", "python", "uv"],
    },
  },
  {
    id: "web",
    name: "Web work",
    why: "Claude Code and Codex, agent-browser to check pages, and Node.",
    spec: {
      agents: ["claude", "codex"],
      apps: ["agent-browser"],
      tools: ["node"],
    },
  },
  {
    id: "bare",
    name: "Bare",
    why: "Claude Code and Codex, and nothing else.",
    spec: { agents: DEFAULT_AGENTS, apps: [], tools: [] },
  },
] as const satisfies readonly {
  id: string;
  name: string;
  why: string;
  spec: Spec;
}[];

export type Template = (typeof TEMPLATES)[number];

const sameSet = (a: readonly string[], b: readonly string[]) => {
  const inA = new Set(a);
  const inB = new Set(b);

  return inA.size === inB.size && [...inA].every((item) => inB.has(item));
};

/** Whether two specs choose the same agents, apps and tools, in any order. */
export const sameSpec = (a: Spec, b: Spec) =>
  sameSet(a.agents, b.agents) &&
  sameSet(a.apps, b.apps) &&
  sameSet(a.tools, b.tools);

/** The template whose choices are exactly these, in any order, or null when they are your own. */
export const templateOf = (spec: Spec) =>
  TEMPLATES.find((template) => sameSpec(template.spec, spec)) ?? null;

/** One tick of a spec: what a chip toggles. */
export type Tick =
  | { readonly kind: "agents"; readonly id: AgentId }
  | { readonly kind: "apps"; readonly id: AppId }
  | { readonly kind: "tools"; readonly id: ToolId };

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

/** The spec with one agent, app or tool ticked or unticked, each list in catalog order. */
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

    default: {
      return tick satisfies never;
    }
  }
};

/** The spec a template gives, or null for an id no template has. */
export const templateSpec = (id: string) =>
  TEMPLATES.find((template) => template.id === id)?.spec ?? null;

export const SSH_PORT = 22;

export type Access =
  | { readonly kind: "paste" }
  | {
      readonly kind: "ssh";
      readonly user: string;
      readonly host: string;
      readonly port: number;
      readonly jump: string | null;
      readonly identity: string | null;
    };

/** The hub the machine trusts, and on Cloudflare the one-time code it joins with. */
export interface RecipeHub {
  readonly key: string;
  readonly join: { readonly url: string; readonly code: string } | null;
}

export interface Recipe extends Spec {
  readonly name: string;
  readonly access: Access;
  readonly hub: RecipeHub;
}

export type Field =
  | "name"
  | "user"
  | "host"
  | "port"
  | "jump"
  | "identity"
  | "hub"
  | "installer";

export type Problems = Partial<Record<Field, string>>;

export type Built =
  | { readonly ok: true; readonly command: string }
  | { readonly ok: false; readonly problems: Problems };

// WARNING: these patterns keep shell words and ssh options out of the command; loosen none without a test in recipe.test.ts.
const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;
const USER = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/u;
const HOST = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/u;

const HOP =
  /^(?:[A-Za-z_][A-Za-z0-9._-]{0,31}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,252}(?::\d{1,5})?$/u;

const IDENTITY = /^(?:~\/|[A-Za-z0-9/._])[A-Za-z0-9/._+-]*$/u;
const TOKEN = /^[A-Za-z0-9_-]+$/u;
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/u;
const MAX_PORT = 65_535;
const MAX_HOPS = 4;

const listed = (ids: readonly string[]) =>
  ids.length === 0 ? "none" : ids.join(",");

const pasteCommand = ({ agents, apps, hub, name, tools }: Recipe) =>
  [
    `curl -fsSL ${INSTALL_URL} | sh -s -- up`,
    `--name ${name}`,
    `--agents ${listed(agents)}`,
    `--apps ${listed(apps)}`,
    `--tools ${listed(tools)}`,
    `--spoke --trust=${hub.key}`,
    hub.join === null
      ? null
      : `--hub-url ${hub.join.url} --join=${hub.join.code}`,
  ]
    .filter((part) => part !== null)
    .join(" ");

const sshCommand = (access: Extract<Access, { kind: "ssh" }>, remote: string) =>
  [
    "ssh",
    access.port === SSH_PORT ? null : `-p ${access.port}`,
    access.jump === null ? null : `-J ${access.jump}`,
    access.identity === null ? null : `-i ${access.identity}`,
    `-t ${access.user}@${access.host}`,
    `'${remote}'`,
  ]
    .filter((part) => part !== null)
    .join(" ");

const isPort = (port: number) =>
  Number.isInteger(port) && port >= 1 && port <= MAX_PORT;

const hopFits = (hop: string) => {
  const [, port] = hop.split(":");

  return HOP.test(hop) && (port === undefined || isPort(Number(port)));
};

const hopsFit = (jump: string) => {
  const hops = jump.split(",");

  return hops.length <= MAX_HOPS && hops.every(hopFits);
};

const accessProblems = (access: Access) => {
  const problems: Problems = {};

  if (access.kind === "paste") {
    return problems;
  }

  if (!USER.test(access.user)) {
    problems.user =
      "A user is letters, digits, '.', '_' and '-', starting with a letter.";
  }

  if (!HOST.test(access.host)) {
    problems.host = "A host is a name or an address, such as edge-7.";
  }

  if (!isPort(access.port)) {
    problems.port = "A port is a number from 1 to 65535.";
  }

  if (access.jump !== null && !hopsFit(access.jump)) {
    problems.jump =
      "A jump host is [user@]host[:port], comma between hops, four at most.";
  }

  if (access.identity !== null && !IDENTITY.test(access.identity)) {
    problems.identity =
      "A key path has no spaces or quotes, such as ~/.ssh/id_ed25519.";
  }

  return problems;
};

const joinFits = (join: RecipeHub["join"]) =>
  join === null || (ORIGIN.test(join.url) && TOKEN.test(join.code));

/**
 * The one command that installs devbox on the machine and joins it to the hub, or what is wrong
 * with the recipe. Nothing is built from a value that could carry a shell word or an ssh option.
 */
export const commandFor = (recipe: Recipe) => {
  const problems = accessProblems(recipe.access);

  if (!NAME.test(recipe.name)) {
    problems.name =
      "A name is letters, digits, '.' and '-', starting with a letter or digit.";
  }

  if (!TOKEN.test(recipe.hub.key) || !joinFits(recipe.hub.join)) {
    problems.hub = "The hub gave a key, address or code this page cannot use.";
  }

  if (Object.keys(problems).length > 0) {
    return { ok: false, problems } satisfies Built;
  }

  const paste = pasteCommand(recipe);

  return {
    ok: true,
    command:
      recipe.access.kind === "ssh" ? sshCommand(recipe.access, paste) : paste,
  } satisfies Built;
};

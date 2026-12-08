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

/**
 * The sources of agent skills `devbox up --skills` picks from, each with the skills it adds and
 * what they are for. The CLI's test page-recipe.test.ts keeps the ids, names and skills equal to
 * the CLI's catalog.
 */
export const SKILLS = [
  {
    id: "grilling",
    name: "Grilling",
    skills: ["grilling"],
    why: "Questions a plan until its weak spots show.",
  },
  {
    id: "writing-guidelines",
    name: "Writing Guidelines",
    skills: ["writing-guidelines"],
    why: "Checks docs and prose against a writing handbook.",
  },
  {
    id: "improve",
    name: "Improve",
    skills: ["improve"],
    why: "Audits a codebase and writes plans for other agents.",
  },
  {
    id: "turborepo",
    name: "Turborepo",
    skills: ["turborepo"],
    why: "Sets up and troubleshoots a Turborepo.",
  },
  {
    id: "react-doctor",
    name: "React Doctor",
    skills: [
      "react-doctor",
      "improve-react",
      "improve-threejs",
      "performance",
      "deslop",
    ],
    why: "Scans React and Three.js code and plans its fixes.",
  },
  {
    id: "tstack",
    name: "tstack",
    skills: [
      "babysit-pr",
      "catch-up",
      "council",
      "file-pr",
      "full-send",
      "full-stop",
      "leaving-pr-comments",
      "modernize",
      "sol-loop",
      "takeover",
    ],
    why: "Files, watches and takes over pull requests.",
  },
  {
    id: "rauchg",
    name: "UI Recording Timeline",
    skills: ["ui-recording-timeline"],
    why: "Turns a screen recording into a timeline of its paints.",
  },
  {
    id: "emil",
    name: "Emil Kowalski",
    skills: ["emil-design-eng", "review-animations"],
    why: "Interface polish and animation review.",
  },
  {
    id: "benjitaylor",
    name: "Stageshow",
    skills: ["stageshow"],
    why: "Builds faux product UI for demos and marketing pages.",
  },
  {
    id: "craft",
    name: "Craft",
    skills: ["craft-design-engineering"],
    why: "The details that make an interface feel right.",
  },
  {
    id: "pungrumpy",
    name: "PunGrumpy",
    skills: [
      "cli-builder",
      "dx-design",
      "rust-best-practices",
      "style-transfer",
      "system-design",
      "testing-patterns",
    ],
    why: "Building CLIs, designing APIs, Rust and tests.",
  },
] as const;

export type SkillId = (typeof SKILLS)[number]["id"];

/** What a machine gets. */
export interface Spec {
  readonly agents: readonly AgentId[];
  readonly apps: readonly AppId[];
  readonly tools: readonly ToolId[];
  readonly skills: readonly SkillId[];
}

/**
 * What `devbox up` gives a machine when no flag and no saved list says otherwise, and so what a
 * spoke reports as `chosen` before anyone picks. The CLI's test page-recipe.test.ts keeps this equal
 * to the CLI's lists.
 */
export const DEFAULTS: Spec = {
  agents: ["claude", "codex"],
  apps: ["t3"],
  tools: ["go", "rust"],
  skills: [],
};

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
  sameSet(a.skills, b.skills);

/** One tick of a spec: what a chip toggles. */
export type Tick =
  | { readonly kind: "agents"; readonly id: AgentId }
  | { readonly kind: "apps"; readonly id: AppId }
  | { readonly kind: "tools"; readonly id: ToolId }
  | { readonly kind: "skills"; readonly id: SkillId };

const ORDER = {
  agents: AGENTS.map(({ id }) => id),
  apps: APPS.map(({ id }) => id),
  tools: TOOLS.map(({ id }) => id),
  skills: SKILLS.map(({ id }) => id),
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

/** The spec with one agent, app, tool or skill ticked or unticked, each list in catalog order. */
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
        skills: flipped(spec.skills, tick.id, ORDER.skills),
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
  readonly hub: RecipeHub;
}

export type Field = "name" | "user" | "host" | "port" | "jump" | "hub";

export type Problems = Partial<Record<Field, string>>;

export type Built =
  | { readonly ok: true; readonly command: string }
  | { readonly ok: false; readonly problems: Problems };

// WARNING: these patterns keep shell words and ssh options out of the command and the install; loosen none without a test in recipe.test.ts.
const NAME = /^[A-Za-z0-9][A-Za-z0-9.-]{0,62}$/u;
const USER = /^[A-Za-z_][A-Za-z0-9._-]{0,31}$/u;
const HOST = /^[A-Za-z0-9][A-Za-z0-9.:-]{0,252}$/u;

const HOP =
  /^(?:[A-Za-z_][A-Za-z0-9._-]{0,31}@)?[A-Za-z0-9][A-Za-z0-9.-]{0,252}(?::\d{1,5})?$/u;

const TOKEN = /^[A-Za-z0-9_-]+$/u;
const ORIGIN = /^https?:\/\/[A-Za-z0-9.-]+(?::\d{1,5})?$/u;
const MAX_PORT = 65_535;
const MAX_HOPS = 4;

const listed = (ids: readonly string[]) =>
  ids.length === 0 ? "none" : ids.join(",");

const pasteCommand = ({ agents, apps, hub, name, skills, tools }: Recipe) =>
  [
    `curl -fsSL ${INSTALL_URL} | sh -s -- up`,
    `--name ${name}`,
    `--agents ${listed(agents)}`,
    `--apps ${listed(apps)}`,
    `--tools ${listed(tools)}`,
    `--skills ${listed(skills)}`,
    `--spoke --trust=${hub.key}`,
    hub.join === null
      ? null
      : `--hub-url ${hub.join.url} --join=${hub.join.code}`,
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

const nameProblems = (name: string) => {
  const problems: Problems = {};

  if (!NAME.test(name)) {
    problems.name =
      "A name is letters, digits, '.' and '-', starting with a letter or digit.";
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

const joinFits = (join: RecipeHub["join"]) =>
  join === null || (ORIGIN.test(join.url) && TOKEN.test(join.code));

/**
 * The one command, pasted on the machine, that installs devbox there and joins it to the hub, or
 * what is wrong with the recipe. Nothing is built from a value that could carry a shell word.
 */
export const commandFor = (recipe: Recipe) => {
  const problems = nameProblems(recipe.name);

  if (!TOKEN.test(recipe.hub.key) || !joinFits(recipe.hub.join)) {
    problems.hub = "The hub gave a key, address or code this page cannot use.";
  }

  if (Object.keys(problems).length > 0) {
    return { ok: false, problems } satisfies Built;
  }

  return { ok: true, command: pasteCommand(recipe) } satisfies Built;
};

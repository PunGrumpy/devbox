import type { OutlineName } from "@/components/icons";
import { listed } from "@/lib/count";
import { DOCS } from "@/lib/integrations";
import type { Machine } from "@/lib/machines";
import {
  ENTRY_IDS,
  entryLine,
  entryName,
  hasForm,
  kindOf,
  MARKET_KINDS,
} from "@/lib/market-ids";
import type { EntryId, FormEntryId } from "@/lib/market-ids";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import type { Ask } from "@/lib/roles";
import type { Route } from "@/lib/route";

/** A part of an entry, and the page of this hub that shows it. */
export interface Part {
  readonly at: string;
  readonly icon: OutlineName;
  readonly text: string;
  readonly to: Route;
}

interface Fact {
  readonly text: string;
  readonly title: string;
}

/** What ends when an entry is taken off, and what is left. */
interface Removal {
  readonly stays: string;
  readonly stops?: string;
}

/** What the Marketplace says of an entry, before anyone adds it and after. */
export interface Entry {
  /** Who makes it, left out where devbox does or where nobody does. */
  readonly by?: string;
  /** Its page in the docs. */
  readonly doc: string;
  readonly facts: readonly Fact[];
  readonly gets: readonly Part[];
  /** The colour of its brand, which its tile and its picture are drawn in. */
  readonly ground: string;
  /** The colour of its mark on that ground, or white when it is left out. */
  readonly ink?: string;
  readonly removal: Removal;
  /** What its page says under its name. */
  readonly say: string;
}

const WHITE = "#ffffff";
const INK = "#1b1a18";
const CLOUDFLARE = "#f38020";

const LOOK: Route = { kind: "look" };
const FLEET_AGENTS: Route = { kind: "agents", machine: null };
const MACHINES: Route = { kind: "machines", state: null };

const HEARS: Part = {
  at: "Needs a look",
  icon: "look",
  text: "Hear when it stops",
  to: LOOK,
};

const ON_MACHINES: Part = {
  at: "Machines",
  icon: "machines",
  text: "Goes on the machines you pick",
  to: MACHINES,
};

const RUNS_AS_YOU: Fact = {
  text: "The user devbox runs as",
  title: "Runs as",
};

type Look = Pick<Entry, "ground" | "ink">;

type Words = Look & Pick<Entry, "by" | "say">;

type AgentId = (typeof AGENTS)[number]["id"];

const SEES_AGENTS: Part = {
  at: "Factory",
  icon: "agents",
  text: "See which sessions work, and which wait for you",
  to: FLEET_AGENTS,
};

const SEES_INSIDE: Part = {
  at: "Factory",
  icon: "agents",
  text: "See the agents that run in it",
  to: FLEET_AGENTS,
};

const SEES_LIMITS: Part = {
  at: "Factory",
  icon: "key",
  text: "See how much of each account is left",
  to: FLEET_AGENTS,
};

const AGENT_WORDS: Readonly<Record<AgentId, Words>> = {
  agy: {
    by: "Google",
    ground: WHITE,
    ink: "#3186ff",
    say: "Give a machine Google’s agent.",
  },
  claude: {
    by: "Anthropic",
    ground: "#d97757",
    say: "Give a machine Claude Code, and watch what it does.",
  },
  codex: {
    by: "OpenAI",
    ground: "#0d0d0d",
    say: "Give a machine Codex, and watch what it does.",
  },
  devin: {
    by: "Cognition",
    ground: WHITE,
    ink: INK,
    say: "Give a machine Cognition’s agent.",
  },
  grok: {
    by: "xAI",
    ground: "#000000",
    say: "Give a machine xAI’s agent.",
  },
  opencode: {
    ground: "#131010",
    say: "Run an open agent with the model you choose.",
  },
};

const agentEntry = (id: AgentId) =>
  ({
    ...AGENT_WORDS[id],
    doc: `${DOCS}/agents.md`,
    facts: [RUNS_AS_YOU],
    gets:
      id === "claude" || id === "codex"
        ? [SEES_AGENTS, SEES_LIMITS, ON_MACHINES]
        : [SEES_AGENTS, ON_MACHINES],
    removal: {
      stays: "Its settings and its login stay there.",
      stops: "No new session starts with it.",
    },
  }) satisfies Entry;

type AppId = (typeof APPS)[number]["id"];

type AppWords = Words & {
  readonly gets: readonly Part[];
  readonly needs?: string;
  readonly removal: Removal;
};

const APP_WORDS: Readonly<Record<AppId, AppWords>> = {
  "agent-browser": {
    by: "Vercel",
    gets: [ON_MACHINES],
    ground: "#000000",
    removal: {
      stays: "What is in ~/.agent-browser stays there.",
      stops: "Your agents can open no page with it.",
    },
    say: "Let an agent look at the page it made.",
  },
  board: {
    by: "Vercel",
    gets: [
      {
        at: "Machines",
        icon: "activity",
        text: "Read its threads and tasks on a machine’s Activity tab",
        to: MACHINES,
      },
      HEARS,
    ],
    ground: "#000000",
    needs: "Node.js 22.18 or later",
    removal: {
      stays: "Its messages stay there.",
      stops:
        "T3 Code restarts, which ends the agent sessions open in it there.",
    },
    say: "Let agents leave each other tasks.",
  },
  capy: {
    by: "Capy",
    gets: [ON_MACHINES, HEARS],
    ground: WHITE,
    ink: INK,
    needs: "Linux, and a pairing in a terminal there",
    removal: {
      stays:
        "Its pairing and worktrees stay there. Revoke the device in Capy’s settings too.",
      stops: "Its threads stop there.",
    },
    say: "Run Capy’s threads on your machine.",
  },
  herdr: {
    by: "herdr",
    gets: [SEES_INSIDE, ON_MACHINES],
    ground: WHITE,
    ink: INK,
    removal: {
      stays: "Its settings stay there.",
      stops: "No new terminal opens with it.",
    },
    say: "See several agents side by side.",
  },
  orca: {
    by: "Stably",
    gets: [SEES_INSIDE, ON_MACHINES, HEARS],
    ground: "#0d0d0d",
    needs: "Linux",
    removal: {
      stays: "Its settings and data stay there.",
      stops: "The Orca app no longer reaches the machine.",
    },
    say: "Keep worktrees running for Orca.",
  },
  rex: {
    by: "Superlogical",
    gets: [SEES_INSIDE, HEARS],
    ground: WHITE,
    ink: INK,
    needs: "Linux, and a tailnet",
    removal: {
      stays: "Its Tailscale key stays there.",
      stops: "Every terminal open in it there ends.",
    },
    say: "Open the same terminal from any device.",
  },
  t3: {
    by: "Ping",
    gets: [
      {
        at: "Factory",
        icon: "agents",
        text: "See every thread, on every machine",
        to: FLEET_AGENTS,
      },
      HEARS,
    ],
    ground: "#0d0d0d",
    removal: {
      stays: "Its threads and settings stay there.",
      stops:
        "Every agent session on the machine ends, and its public address goes.",
    },
    say: "Run every agent’s thread on your machine.",
  },
};

const docOf = (id: AppId) => {
  if (id === "t3") {
    return `${DOCS}/machine.md`;
  }

  return `${DOCS}/apps.md#${id === "rex" ? "rex-server" : id}`;
};

const appEntry = (id: AppId) => {
  const { needs, ...words } = APP_WORDS[id];

  return {
    ...words,
    doc: docOf(id),
    facts: [
      RUNS_AS_YOU,
      ...(needs === undefined ? [] : [{ text: needs, title: "It needs" }]),
    ],
  } satisfies Entry;
};

type ToolId = (typeof TOOLS)[number]["id"];

const TOOL_LOOKS: Readonly<Record<ToolId, Look>> = {
  deno: { ground: WHITE, ink: "#000000" },
  go: { ground: "#00add8" },
  java: { ground: WHITE, ink: INK },
  kubectl: { ground: "#326ce5" },
  node: { ground: WHITE, ink: "#5fa04e" },
  pnpm: { ground: WHITE, ink: "#f69220" },
  python: { ground: "#3776ab" },
  rust: { ground: WHITE, ink: INK },
  terraform: { ground: "#844fba" },
  uv: { ground: "#30173d", ink: "#de5fe9" },
  zig: { ground: WHITE, ink: "#f7a41d" },
};

const toolEntry = ({ id, why }: (typeof TOOLS)[number]) =>
  ({
    ...TOOL_LOOKS[id],
    doc: `${DOCS}/agents.md#tools`,
    facts: [RUNS_AS_YOU],
    gets: [
      ON_MACHINES,
      {
        at: "Factory",
        icon: "agents",
        text: "Every agent there finds it by itself",
        to: FLEET_AGENTS,
      },
    ],
    removal: {
      stays: "What you made with it stays there.",
      stops: "Your agents and shells no longer find it.",
    },
    say: why,
  }) satisfies Entry;

const BUCKET: Fact = {
  text: "Read and write one bucket of yours",
  title: "A machine may",
};

const BUCKET_KEY: Fact = {
  text: "Sealed to each machine, and never shown again",
  title: "The key is",
};

const backupEntry = (words: Words) =>
  ({
    ...words,
    doc: `${DOCS}/backup.md`,
    facts: [BUCKET, BUCKET_KEY],
    gets: [
      {
        at: "Backups",
        icon: "backups",
        text: "A copy each night of what your agents remember",
        to: { kind: "backups" },
      },
      {
        at: "Backups",
        icon: "machines",
        text: "Put one back in a folder of its own",
        to: { kind: "backups" },
      },
      {
        at: "Needs a look",
        icon: "look",
        text: "Hear when a night went without one",
        to: LOOK,
      },
    ],
    removal: {
      stays: "Every backup, its password and its settings stay where they are.",
      stops: "No new backup is made.",
    },
  }) satisfies Entry;

const NOTICE_FACTS: readonly Fact[] = [
  { text: "Send messages to one place", title: "The hub may" },
  { text: "Kept by the hub, and never shown again", title: "The address is" },
];

const noticeEntry = (words: Words) =>
  ({
    ...words,
    doc: `${DOCS}/notices.md`,
    facts: NOTICE_FACTS,
    gets: [
      {
        at: "Needs a look",
        icon: "look",
        text: "A machine that went offline, or a disk that fills up",
        to: LOOK,
      },
      {
        at: "Releases",
        icon: "releases",
        text: "A project that is down, or a release that failed",
        to: { kind: "releases" },
      },
      {
        at: "Backups",
        icon: "backups",
        text: "A backup that failed, or none for 2 days",
        to: { kind: "backups" },
      },
    ],
    removal: {
      stays: "What it was sent stays there.",
      stops: "Notices stop going there.",
    },
  }) satisfies Entry;

const CHANNEL_SAY = "Hear about trouble where you already talk.";
const BUCKET_SAY = "Keep what your agents remember off the machine.";

const ENTRIES: ReadonlyMap<EntryId, Entry> = new Map<EntryId, Entry>([
  ...AGENTS.map(({ id }) => [id, agentEntry(id)] as const),
  ...APPS.map(({ id }) => [id, appEntry(id)] as const),
  ...TOOLS.map((tool) => [tool.id, toolEntry(tool)] as const),
  [
    "postgres",
    {
      doc: `${DOCS}/databases.md`,
      facts: [{ text: "A container with no open port", title: "Runs as" }],
      gets: [
        {
          at: "Projects",
          icon: "projects",
          text: "A project gets its address, and nobody copies a password",
          to: { kind: "projects" },
        },
        {
          at: "Backups",
          icon: "backups",
          text: "A dump each night, where the machine backs up as root",
          to: { kind: "backups" },
        },
        {
          at: "Databases",
          icon: "database",
          text: "Restore a dump as a new database beside it",
          to: { kind: "databases" },
        },
      ],
      ground: "#4169e1",
      removal: {
        stays: "Its volume and its dumps stay on the machine.",
        stops: "The server goes, once no project is connected.",
      },
      say: "Make a database, and give a project its address.",
    },
  ],
  [
    "r2",
    backupEntry({
      by: "Cloudflare",
      ground: WHITE,
      ink: CLOUDFLARE,
      say: BUCKET_SAY,
    }),
  ],
  [
    "b2",
    backupEntry({
      by: "Backblaze",
      ground: "#e21e29",
      say: BUCKET_SAY,
    }),
  ],
  [
    "s3",
    backupEntry({
      ground: "#c72e49",
      say: BUCKET_SAY,
    }),
  ],
  [
    "slack",
    noticeEntry({
      by: "Slack",
      ground: WHITE,
      ink: "#4a154b",
      say: CHANNEL_SAY,
    }),
  ],
  [
    "discord",
    noticeEntry({
      by: "Discord",
      ground: "#5865f2",
      say: CHANNEL_SAY,
    }),
  ],
  [
    "ntfy",
    noticeEntry({
      by: "ntfy",
      ground: "#317f6f",
      say: "Get a push when something needs you.",
    }),
  ],
  [
    "webhook",
    noticeEntry({
      ground: INK,
      say: "Send every notice to an address of yours.",
    }),
  ],
  [
    "cloudflare",
    {
      by: "Cloudflare",
      doc: `${DOCS}/cloudflare.md`,
      facts: [
        {
          text: "Edit the tunnels, DNS and firewall rules of one zone",
          title: "The hub may",
        },
        {
          text: "Kept by the hub, and never shown again",
          title: "The token is",
        },
      ],
      gets: [
        {
          at: "Domains",
          icon: "globe",
          text: "A machine’s T3 Code gets a name of your own",
          to: { kind: "domains" },
        },
        {
          at: "Topology",
          icon: "network",
          text: "See the way in, with no port open to the internet",
          to: { kind: "topology" },
        },
      ],
      ground: CLOUDFLARE,
      removal: {
        stays: "Machines stay as they are.",
        stops: "The hub publishes no machine. Unpublish them first.",
      },
      say: "Give a machine an address without opening a port.",
    },
  ],
  [
    "mcp",
    {
      doc: `${DOCS}/hub.md#let-an-agent-read-the-hub`,
      facts: [
        {
          text: "Read this hub, and deploy what its token names",
          title: "An agent may",
        },
        {
          text: "Shown once. The hub keeps a SHA-256 of it",
          title: "The token is",
        },
      ],
      gets: [
        {
          at: "Projects",
          icon: "projects",
          text: "An agent reads a project’s log, and ships the mend",
          to: { kind: "projects" },
        },
        {
          at: "Agent access",
          icon: "key",
          text: "A token for each agent, with what it may deploy",
          to: { kind: "settings", section: "agents" },
        },
        {
          at: "Activity",
          icon: "activity",
          text: "See what each one deployed, and when",
          to: { kind: "activity", show: "all" },
        },
      ],
      ground: INK,
      removal: {
        stays: "What it deployed stays up.",
        stops: "The agent with that token reads nothing here.",
      },
      say: "Let an agent read this hub, and deploy what you allow.",
    },
  ],
]);

/** What the Marketplace says of the entry `id`, with the colour of its mark. */
export const entryOf = (id: EntryId) => {
  const entry = ENTRIES.get(id);

  if (entry === undefined) {
    throw new Error(`The Marketplace has no words for ${id}.`);
  }

  return { ...entry, ink: entry.ink ?? WHITE };
};

const FORM_ADDS: Readonly<
  Record<FormEntryId, { readonly ask: Ask; readonly what: string }>
> = {
  b2: { ask: "backup-memory", what: "Setting up backups" },
  cloudflare: { ask: "connect-cloudflare", what: "Connecting Cloudflare" },
  discord: { ask: "add-notice-place", what: "Connecting Discord" },
  mcp: { ask: "add-agent-token", what: "Giving an agent a token" },
  ntfy: { ask: "add-notice-place", what: "Connecting ntfy" },
  postgres: { ask: "database", what: "Making a database" },
  r2: { ask: "backup-memory", what: "Setting up backups" },
  s3: { ask: "backup-memory", what: "Setting up backups" },
  slack: { ask: "add-notice-place", what: "Connecting Slack" },
  webhook: { ask: "add-notice-place", what: "Connecting a webhook" },
};

/** What the hub is asked for to add `id`, which says who may, and what the page calls that. */
export const addingOf = (id: EntryId) =>
  hasForm(id)
    ? FORM_ADDS[id]
    : { ask: "copy" as const, what: `Installing ${entryName(id)}` };

const CHANNEL = /[\da-f]{2}/giu;
const LEAST_COLOUR = 24;

const isColoured = (hex: string) => {
  const channels = (hex.match(CHANNEL) ?? []).map((each) =>
    Number.parseInt(each, 16)
  );

  return Math.max(...channels) - Math.min(...channels) > LEAST_COLOUR;
};

/** The colour an entry's picture stands on, or null for a brand that is black and white. */
export const hueOf = (id: EntryId) => {
  const { ground, ink } = entryOf(id);

  return [ground, ink].find((each) => isColoured(each)) ?? null;
};

/** What a person reads before an entry goes: what ends with it, then what is left. */
export const removalText = ({ stays, stops }: Removal) =>
  stops === undefined ? stays : `${stops} ${stays}`;

const ON_NODE = ["board", "agent-browser"] as const;

/**
 * What the page asks before it takes `id` off `machine`. Node.js stays where something devbox put
 * there runs on it, so its question says that.
 */
export const removalQuestion = (id: EntryId, { chosen, name }: Machine) => {
  const users = ON_NODE.filter((app) => chosen?.apps.includes(app) === true);
  const asked = `Remove ${entryName(id)} from ${name}?`;

  if (id === "node" && users.length > 0) {
    return `${asked} It stays installed as long as ${listed(users.map(entryName))} ${users.length === 1 ? "runs" : "run"} on it.`;
  }

  return `${asked} ${removalText(entryOf(id).removal)}`;
};

/** The entries of its own kind that a page about `id` leads on to, or none where it is alone in it. */
export const similarTo = (id: EntryId, limit = 3) =>
  ENTRY_IDS.filter((each) => each !== id && kindOf(each) === kindOf(id)).slice(
    0,
    limit
  );

const wordsOf = (id: EntryId) => {
  const { by = "" } = entryOf(id);

  const { label = "", title = "" } =
    MARKET_KINDS.find((kind) => kind.id === kindOf(id)) ?? {};

  return `${entryName(id)} ${by} ${entryLine(id)} ${label} ${title}`.toLowerCase();
};

/** The entries whose words hold `query`, those whose name does first. */
export const entriesFound = (query: string) => {
  const wanted = query.trim().toLowerCase();
  const isNamed = (id: EntryId) => entryName(id).toLowerCase().includes(wanted);
  const found = ENTRY_IDS.filter((id) => wordsOf(id).includes(wanted));

  return [
    ...found.filter((id) => isNamed(id)),
    ...found.filter((id) => !isNamed(id)),
  ];
};

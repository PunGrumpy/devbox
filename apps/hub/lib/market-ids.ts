import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import type { AgentId, AppId, ListedToolId } from "@/lib/recipe";

const CONNECTED = {
  b2: "Backblaze B2",
  cloudflare: "Cloudflare",
  discord: "Discord",
  mcp: "This hub, for your agents",
  ntfy: "ntfy",
  postgres: "PostgreSQL",
  r2: "Cloudflare R2",
  s3: "S3 or like it",
  slack: "Slack",
  webhook: "Webhook",
} as const;

/** What the Marketplace adds with a form of its own, and not through a machine's lists. */
export type FormEntryId = keyof typeof CONNECTED;

export type EntryId = AgentId | AppId | FormEntryId | ListedToolId;

/** Whether an entry is added with a form of its own. */
export const hasForm = (id: EntryId): id is FormEntryId => id in CONNECTED;

const idsOf = <Id extends string>(items: readonly { readonly id: Id }[]) =>
  items.map(({ id }) => id);

/**
 * The kinds of things the Marketplace has, in the order the page shows them. It lists what the hub
 * can add today and nothing else, so an agent, an app or a tool New machine learns of is here too.
 */
export const MARKET_KINDS = [
  {
    entries: idsOf(AGENTS),
    id: "agents",
    label: "Agents",
    title: "Coding agents",
  },
  {
    entries: ["postgres", "r2", "b2", "s3"],
    id: "data",
    label: "Data",
    title: "Databases and backups",
  },
  {
    entries: ["slack", "discord", "ntfy", "webhook"],
    id: "notices",
    label: "Notices",
    title: "Notices",
  },
  {
    entries: ["cloudflare"],
    id: "network",
    label: "Network",
    title: "Network",
  },
  {
    entries: ["mcp"],
    id: "agent-tools",
    label: "Agent tools",
    title: "Tools for your agents",
  },
  { entries: idsOf(APPS), id: "apps", label: "Apps", title: "Apps" },
  {
    entries: idsOf(TOOLS),
    id: "languages",
    label: "Languages",
    title: "Languages and tools",
  },
] as const satisfies readonly {
  readonly entries: readonly EntryId[];
  readonly id: string;
  readonly label: string;
  readonly title: string;
}[];

export type MarketKind = (typeof MARKET_KINDS)[number]["id"];

/** What the Marketplace shows: everything, what this fleet has, or one kind. */
export type MarketShow = MarketKind | "all" | "installed";

/** The filters of the Marketplace, in the order their row has them. */
export const MARKET_SHOWS = [
  { key: "all", label: "All" },
  { key: "installed", label: "Installed" },
  ...MARKET_KINDS.map(({ id, label }) => ({ key: id, label })),
] as const satisfies readonly {
  readonly key: MarketShow;
  readonly label: string;
}[];

const LINES: Readonly<Record<Exclude<EntryId, ListedToolId>, string>> = {
  "agent-browser": "A browser your agents drive.",
  agy: "Google’s agent for the terminal.",
  b2: "Keeps backups in a bucket of yours.",
  board: "Where agents leave each other tasks.",
  capy: "Capy’s threads, on your machine.",
  claude: "Anthropic’s agent, with every account you have.",
  cloudflare: "An address, with no port open.",
  codex: "OpenAI’s agent, with your ChatGPT plan.",
  devin: "Cognition’s agent, started from a shell.",
  discord: "A message in a channel.",
  grok: "xAI’s agent for the terminal.",
  herdr: "Several agents in one terminal.",
  mcp: "Your machines, projects and logs, for an agent to read.",
  ntfy: "A push to your phone.",
  opencode: "Open source, with any model.",
  orca: "Worktrees for the Orca app.",
  postgres: "A database that a project can use at once.",
  r2: "Keeps every night’s backup off the machine.",
  rex: "Your terminals, from any device.",
  s3: "AWS, MinIO or storage you run yourself.",
  slack: "A message in a channel.",
  t3: "Runs your agents’ threads.",
  webhook: "The same notice, as plain text.",
};

const NAMES: ReadonlyMap<string, string> = new Map([
  ...[...AGENTS, ...APPS, ...TOOLS].map(({ id, name }) => [id, name] as const),
  ...Object.entries(CONNECTED),
]);

export const ENTRY_IDS: readonly EntryId[] = MARKET_KINDS.flatMap<EntryId>(
  ({ entries }) => entries
);

/** What an entry is called wherever the hub names it. */
export const entryName = (id: EntryId) => NAMES.get(id) ?? id;

/** The kind an entry is listed under. */
export const kindOf = (id: EntryId) =>
  MARKET_KINDS.find(({ entries }) =>
    entries.some((entry: EntryId) => entry === id)
  )?.id ?? "agents";

const LINE_OF: ReadonlyMap<string, string> = new Map([
  ...Object.entries(LINES),
  ...TOOLS.map(({ id, why }) => [id, why] as const),
]);

const TITLES: ReadonlyMap<string, string> = new Map([
  ["cloudflare", "Connect Cloudflare"],
  ["mcp", "New token"],
  ["postgres", "New database"],
  ["webhook", "Connect a webhook"],
]);

/** What adding an entry is called: on its page's button and over the dialog. */
export const addTitle = (id: EntryId) => {
  const kind = kindOf(id);
  const own = TITLES.get(id);

  if (own !== undefined) {
    return own;
  }

  if (kind === "data") {
    return "Set up backups";
  }

  return `${kind === "notices" ? "Connect" : "Install"} ${entryName(id)}`;
};

/** What an entry's card says of it. */
export const entryLine = (id: EntryId) => LINE_OF.get(id) ?? "";

const LOW: ReadonlySet<MarketKind> = new Set([
  "agent-tools",
  "apps",
  "languages",
]);

/** Whether a kind's cards are the low ones, with the words beside the mark. */
export const isLow = (kind: MarketKind) => LOW.has(kind);

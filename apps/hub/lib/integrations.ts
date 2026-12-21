import type { SolidName } from "@/components/icons";
import type { IconName } from "@/lib/brand-icons";
import type { Cloudflare } from "@/lib/machines";

const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

export const INTEGRATION_IDS = [
  "upstash",
  "instabox",
  "cloudflare",
  "mcp",
  "machine-list",
] as const;

export type IntegrationId = (typeof INTEGRATION_IDS)[number];

/** Something outside devbox that the hub works with, as its card and the head of its page say it. */
export interface Integration {
  readonly about: string;
  /** Its page in the docs. */
  readonly doc: string;
  /** What stands in while its mark loads, or for good where it has none. */
  readonly glyph: SolidName;
  /** Its own mark, where the page has one. */
  readonly icon?: IconName;
  readonly name: string;
}

export const INTEGRATIONS: Readonly<Record<IntegrationId, Integration>> = {
  cloudflare: {
    about: "Publishes a machine on the internet through a Cloudflare Tunnel.",
    doc: `${DOCS}/cloudflare.md`,
    glyph: "network",
    icon: "cloudflare",
    name: "Cloudflare",
  },
  instabox: {
    about: "A hosted machine you set devbox up on with one command.",
    doc: `${DOCS}/hosted-boxes.md#instabox`,
    glyph: "machines",
    name: "instabox",
  },
  "machine-list": {
    about: "Your machines as JSON, for a script on a machine with devbox.",
    doc: `${DOCS}/manage-machines.md`,
    glyph: "terminal",
    name: "Machine list",
  },
  mcp: {
    about: "Lets a coding agent ask this hub about your machines. Read only.",
    doc: `${DOCS}/hub.md#let-an-agent-read-the-hub`,
    glyph: "agents",
    icon: "modelcontextprotocol",
    name: "MCP",
  },
  upstash: {
    about: "A hosted box that sets devbox up every time it starts.",
    doc: `${DOCS}/hosted-boxes.md#upstash-box`,
    glyph: "machines",
    icon: "upstash",
    name: "Upstash Box",
  },
};

const CATEGORIES = [
  { ids: ["upstash", "instabox"], title: "Hosted boxes" },
  { ids: ["cloudflare", "mcp", "machine-list"], title: "This hub" },
] satisfies readonly { ids: readonly IntegrationId[]; title: string }[];

/** The ones the hub is connected to now. It holds a login for Cloudflare alone. */
export const connectedTo = (cloudflare: Cloudflare | null) =>
  cloudflare === null ? [] : (["cloudflare"] satisfies IntegrationId[]);

/** The page's groups: what is connected first, then the rest by what it is for. Each is listed once. */
export const integrationGroups = (cloudflare: Cloudflare | null) => {
  const connected = new Set<IntegrationId>(connectedTo(cloudflare));

  return [
    { ids: [...connected], title: "Connected" },
    ...CATEGORIES.map(({ ids, title }) => ({
      ids: ids.filter((id) => !connected.has(id)),
      title,
    })),
  ].filter(({ ids }) => ids.length > 0);
};

/** The hosted boxes devbox has a start script for, with the command docs/hosted-boxes.md gives for each. */
export const HOSTED_BOXES = {
  instabox: {
    command:
      "git -C ~/devbox pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox ~/devbox; sh ~/devbox/scripts/instabox-setup.sh",
    steps:
      "Create a machine with T3 Code turned on, then run this on it. Run it again to update.",
  },
  upstash: {
    command:
      "d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh",
    steps: "Paste this in the Upstash Console, under Settings → Init Command.",
  },
} as const;

/** The command that gives Claude Code this hub's MCP, which leaves the token's variable for Claude Code to read. */
export const mcpCommand = (origin: string) =>
  `claude mcp add --scope user --transport http devbox ${origin}/mcp --header 'Authorization: Bearer \${DEVBOX_HUB_READ_TOKEN}'`;

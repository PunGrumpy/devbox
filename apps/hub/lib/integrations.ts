import type { SolidName } from "@/components/icons";
import type { IconName } from "@/lib/brand-icons";
import { countText, listed } from "@/lib/count";
import type { HubSettings } from "@/lib/hub-settings";
import type { Cloudflare } from "@/lib/machines";
import {
  NOTICE_SERVICES,
  placesText,
  serviceAt,
  troubleOf,
} from "@/lib/notice-places";
import type { NoticePlace, NoticeService } from "@/lib/notice-places";

/** Where the docs of devbox are. */
export const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

export const INTEGRATION_IDS = [
  "slack",
  "discord",
  "ntfy",
  "webhook",
  "cloudflare",
  "mcp",
  "upstash",
  "instabox",
] as const;

export type IntegrationId = (typeof INTEGRATION_IDS)[number];

/** What the hub does with a service, in plain words, before anyone connects it. */
export interface Access {
  readonly keeps: string;
  readonly reads: string;
  readonly sends: string;
}

/** Something outside devbox that the hub works with, as its row and the head of its page say it. */
export interface Integration {
  readonly about: string;
  /** Left out for what the hub itself never talks to. */
  readonly access?: Access;
  /** Its page in the docs. */
  readonly doc: string;
  /** What its row says it leads to until the hub is connected to it. */
  readonly action: "Connect" | "Set up";
  /** What stands in while its mark loads, or for good where it has none. */
  readonly glyph: SolidName;
  /** Its own mark, where the page has one. */
  readonly icon?: IconName;
  readonly name: string;
}

const NOTICES = `${DOCS}/notices.md`;

const noticeAccess = (name: string) =>
  ({
    keeps:
      "The address, which no page shows again. Whoever has it can post there.",
    reads: `Nothing. The hub asks ${name} for nothing.`,
    sends:
      "One sentence for each thing you choose, such as \u201Cedge-7 went offline\u201D.",
  }) satisfies Access;

export const INTEGRATIONS: Readonly<Record<IntegrationId, Integration>> = {
  cloudflare: {
    about: "Publishes a machine through a Cloudflare Tunnel.",
    access: {
      keeps: "The API token, which no page shows again.",
      reads: "The accounts and zones the token sees.",
      sends:
        "Requests to make a tunnel, its DNS record and its rule when you publish a machine, and to take them down.",
    },
    action: "Connect",
    doc: `${DOCS}/cloudflare.md`,
    glyph: "network",
    icon: "cloudflare",
    name: "Cloudflare",
  },
  discord: {
    about: "Sends the hub’s notices to a Discord channel.",
    access: noticeAccess("Discord"),
    action: "Connect",
    doc: NOTICES,
    glyph: "bell",
    icon: "discord",
    name: "Discord",
  },
  instabox: {
    about: "A hosted machine you set devbox up on with one command.",
    action: "Set up",
    doc: `${DOCS}/hosted-boxes.md#instabox`,
    glyph: "machines",
    name: "instabox",
  },
  mcp: {
    about:
      "Lets a coding agent read this hub, and deploy the projects its token allows.",
    access: {
      keeps: "A SHA-256 of each agent’s token, never the token.",
      reads: "What the agent asks for, and which token it holds.",
      sends:
        "Your machines, services, projects and logs, to an agent that asks with a token.",
    },
    action: "Set up",
    doc: `${DOCS}/hub.md#let-an-agent-read-the-hub`,
    glyph: "agents",
    icon: "modelcontextprotocol",
    name: "MCP",
  },
  ntfy: {
    about: "Sends the hub’s notices to your phone, through a topic on ntfy.sh.",
    access: noticeAccess("ntfy"),
    action: "Connect",
    doc: NOTICES,
    glyph: "bell",
    icon: "ntfy",
    name: "ntfy",
  },
  slack: {
    about: "Sends the hub’s notices to a Slack channel.",
    access: noticeAccess("Slack"),
    action: "Connect",
    doc: NOTICES,
    glyph: "chat",
    name: "Slack",
  },
  upstash: {
    about: "A hosted box that sets devbox up every time it starts.",
    action: "Set up",
    doc: `${DOCS}/hosted-boxes.md#upstash-box`,
    glyph: "machines",
    icon: "upstash",
    name: "Upstash Box",
  },
  webhook: {
    about: "Sends the hub’s notices to any address that takes a web request.",
    access: noticeAccess("it"),
    action: "Connect",
    doc: NOTICES,
    glyph: "webhook",
    name: "Other webhook",
  },
};

const HOSTED: readonly IntegrationId[] = ["upstash", "instabox"];

export const isNoticeService = (id: IntegrationId): id is NoticeService =>
  NOTICE_SERVICES.some((service) => service === id);

/** What the page has read of what the hub works with. Null is what the hub did not say. */
export interface Connections {
  readonly agents: number | null;
  readonly cloudflare: Cloudflare | null;
  readonly places: readonly NoticePlace[] | null;
  readonly settings: Pick<HubSettings, "notices" | "tokens"> | null;
}

/** How the hub stands with one integration. */
export interface Standing {
  readonly id: IntegrationId;
  readonly kind: "broken" | "connected" | "open";
  /** When something last went there, or left out while nothing has. */
  readonly lastAt?: string | null;
  /** What it is connected to, or why it is broken. */
  readonly said: string | null;
}

const FEW_NAMES = 3;

const SETTINGS_WEBHOOK = "the webhook in the hub’s settings";

const firstSentence = (said: string) =>
  /^.*?\.(?=\s|$)/u.exec(said)?.[0] ?? said;

const newestOf = (places: readonly NoticePlace[]) =>
  places
    .flatMap(({ last }) => (last === null ? [] : [last.at]))
    .toSorted()
    .at(-1) ?? null;

const noticeStanding = (
  id: NoticeService,
  places: readonly NoticePlace[],
  settings: Connections["settings"]
) => {
  const own = places.filter(({ service }) => service === id);
  const broken = own.filter((place) => troubleOf(place) !== null);
  const [first] = broken;

  if (first !== undefined) {
    return {
      id,
      kind: "broken",
      said:
        broken.length === 1
          ? `${first.name}: ${firstSentence(troubleOf(first) ?? "")}`
          : `Notices do not arrive at ${broken.length} of its ${own.length} places.`,
    } satisfies Standing;
  }

  const host = settings?.notices?.host;

  const names = [
    ...own.map(({ name }) => name),
    ...(host !== undefined && serviceAt(host) === id ? [SETTINGS_WEBHOOK] : []),
  ];

  return names.length === 0
    ? ({ id, kind: "open", said: null } satisfies Standing)
    : ({
        id,
        kind: "connected",
        lastAt: newestOf(own),
        said: `Sends to ${names.length > FEW_NAMES ? placesText(names.length) : listed(names)}.`,
      } satisfies Standing);
};

const cloudflareStanding = (cloudflare: Cloudflare | null) =>
  cloudflare === null
    ? ({ id: "cloudflare", kind: "open", said: null } satisfies Standing)
    : ({
        id: "cloudflare",
        kind: "connected",
        said: `Publishes under ${cloudflare.zone}.`,
      } satisfies Standing);

const agentsText = (count: number) =>
  count === 1
    ? "1 agent has a token of its own."
    : `${countText(count)} agents have a token of their own.`;

const mcpStanding = ({
  agents,
  settings,
}: Pick<Connections, "agents" | "settings">) => {
  const own = agents ?? 0;

  const shared =
    settings?.tokens.read === true || settings?.tokens.deploy === true;

  if (own === 0 && !shared) {
    return { id: "mcp", kind: "open", said: null } satisfies Standing;
  }

  return {
    id: "mcp",
    kind: "connected",
    said:
      own === 0
        ? "Agents share the token in the hub’s settings."
        : agentsText(own),
  } satisfies Standing;
};

const BROKEN_FIRST = ["broken", "connected", "open"] as const;

/**
 * How the hub stands with each integration it can be connected to, the broken ones first and the ones
 * it is not connected to last. Services that take notices are left out while the hub has not said
 * where it sends them.
 */
export const standingsOf = ({
  agents,
  cloudflare,
  places,
  settings,
}: Connections) => {
  const all: readonly Standing[] = [
    ...(places === null
      ? []
      : NOTICE_SERVICES.map((id) => noticeStanding(id, places, settings))),
    cloudflareStanding(cloudflare),
    mcpStanding({ agents, settings }),
  ];

  return all.toSorted(
    (one, other) =>
      BROKEN_FIRST.indexOf(one.kind) - BROKEN_FIRST.indexOf(other.kind)
  );
};

export const HOSTED_STANDINGS = HOSTED.map(
  (id) => ({ id, kind: "open", said: null }) satisfies Standing
);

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

/** What the token that connects Cloudflare must be allowed to do. */
export const TOKEN_NOTE =
  "Make an API token with Cloudflare Tunnel Edit, Zone Read, DNS Edit and Zone WAF Edit, for one zone.";

export const MCP_ADD =
  "Put the token in DEVBOX_HUB_READ_TOKEN in the environment Claude Code starts with, then add the hub to it.";

export const MCP_STEPS = `Make the agent a token of its own, or set HUB_READ_TOKEN on the hub. Until the hub has a token, /mcp answers 404. ${MCP_ADD}`;

/** The command that gives Claude Code this hub's MCP, which leaves the token's variable for Claude Code to read. */
export const mcpCommand = (origin: string) =>
  `claude mcp add --scope user --transport http devbox ${origin}/mcp --header 'Authorization: Bearer \${DEVBOX_HUB_READ_TOKEN}'`;

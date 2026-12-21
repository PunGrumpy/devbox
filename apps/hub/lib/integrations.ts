import type { SolidName } from "@/components/icons";
import type { IconName } from "@/lib/brand-icons";

const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

/** What a row says of one thing the hub works with, before a person opens it. */
export interface Integration {
  readonly about: string;
  /** Its page in the docs. */
  readonly href: string;
  /** Its own mark, where the page has one. */
  readonly icon?: IconName;
  /** What stands in while its mark loads, or for good where it has none. */
  readonly glyph: SolidName;
  readonly name: string;
}

export const CLOUDFLARE = {
  about: "Publishes a machine on the internet through a Cloudflare Tunnel.",
  glyph: "network",
  href: `${DOCS}/cloudflare.md`,
  icon: "cloudflare",
  name: "Cloudflare",
} satisfies Integration;

export const MCP = {
  about: "Lets a coding agent ask this hub about your machines. Read only.",
  glyph: "agents",
  href: `${DOCS}/hub.md#let-an-agent-read-the-hub`,
  icon: "modelcontextprotocol",
  name: "MCP",
} satisfies Integration;

export const MACHINE_LIST = {
  about: "Your machines as JSON, for a script on a machine with devbox.",
  glyph: "terminal",
  href: `${DOCS}/manage-machines.md`,
  name: "Machine list",
} satisfies Integration;

/** The hosted boxes devbox has a start script for, with the command docs/hosted-boxes.md gives for each. */
export const HOSTED_BOXES = [
  {
    about: "A hosted box that sets devbox up every time it starts.",
    command:
      "d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh",
    href: `${DOCS}/hosted-boxes.md#upstash-box`,
    glyph: "machines",
    icon: "upstash",
    name: "Upstash Box",
    steps: "Paste this in the Upstash Console, under Settings → Init Command.",
  },
  {
    about: "A hosted machine you set devbox up on with one command.",
    command:
      "git -C ~/devbox pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox ~/devbox; sh ~/devbox/scripts/instabox-setup.sh",
    href: `${DOCS}/hosted-boxes.md#instabox`,
    glyph: "machines",
    name: "instabox",
    steps:
      "Create a machine with T3 Code turned on, then run this on it. Run it again to update.",
  },
] satisfies readonly (Integration & {
  readonly command: string;
  /** Where the command goes. */
  readonly steps: string;
})[];

/** The command that gives Claude Code this hub's MCP, which leaves the token's variable for Claude Code to read. */
export const mcpCommand = (origin: string) =>
  `claude mcp add --scope user --transport http devbox ${origin}/mcp --header 'Authorization: Bearer \${DEVBOX_HUB_READ_TOKEN}'`;

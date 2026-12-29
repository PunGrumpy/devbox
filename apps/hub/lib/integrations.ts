/** Where the docs of devbox are. */
export const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

/** What the token that connects Cloudflare must be allowed to do. */
export const TOKEN_NOTE =
  "Make an API token with Cloudflare Tunnel Edit, Zone Read, DNS Edit and Zone WAF Edit, for one zone.";

export const MCP_ADD =
  "Put the token in DEVBOX_HUB_TOKEN in the environment Claude Code starts with, then add the hub to it.";

/** The command that gives Claude Code this hub's MCP, which leaves the token's variable for Claude Code to read. */
export const mcpCommand = (origin: string) =>
  `claude mcp add --scope user --transport http devbox ${origin}/mcp --header 'Authorization: Bearer \${DEVBOX_HUB_TOKEN}'`;

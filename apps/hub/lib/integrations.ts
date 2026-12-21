const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

export const MCP_DOC = `${DOCS}/hub.md#let-an-agent-read-the-hub`;

/** The hosted boxes devbox has a start script for, with the command docs/hosted-boxes.md gives for each. */
export const HOSTED_BOXES = [
  {
    about:
      "Paste this in the Upstash Console, under Settings → Init Command. The box sets itself up on every start.",
    command:
      "d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh",
    href: `${DOCS}/hosted-boxes.md#upstash-box`,
    name: "Upstash Box",
  },
  {
    about:
      "Create a machine with T3 Code turned on, then run this on it. Run it again to update.",
    command:
      "git -C ~/devbox pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox ~/devbox; sh ~/devbox/scripts/instabox-setup.sh",
    href: `${DOCS}/hosted-boxes.md#instabox`,
    name: "instabox",
  },
] as const;

/** The command that gives Claude Code this hub's MCP, which leaves the token's variable for Claude Code to read. */
export const mcpCommand = (origin: string) =>
  `claude mcp add --scope user --transport http devbox ${origin}/mcp --header 'Authorization: Bearer \${DEVBOX_HUB_READ_TOKEN}'`;

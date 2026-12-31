/** Words mise or a shell would read as something else than the name of a tool in its registry. */
export const NOT_NAMES = [
  "npm:prettier",
  "aqua:BurntSushi/ripgrep",
  "BurntSushi/ripgrep",
  "../ripgrep",
  "ripgrep@14",
  "@antfu/ni",
  "-ripgrep",
  "--yes",
  ".ripgrep",
  "Ripgrep",
  "rip grep",
  "$(id)",
  "`id`",
  "rg;id",
  "rg'",
  "rg\nid",
  "",
  "a".repeat(65),
] as const;

/** Words with the shape of a tool's name that devbox takes another way, and what takes each. */
export const TAKEN_ELSEWHERE = [
  ["claude", "--agents claude"],
  ["claude-code", "--agents claude"],
  ["codex", "--agents codex"],
  ["antigravity-cli", "--agents agy"],
  ["herdr", "--apps herdr"],
  ["agent-browser", "--apps agent-browser"],
  ["gh", "comes with devbox"],
  ["github-cli", "comes with devbox"],
  ["starship", "comes with devbox"],
  ["cloudflared", "comes with --tunnel"],
  ["npm", "comes with the node tool"],
  ["pick", "stands alone"],
] as const;

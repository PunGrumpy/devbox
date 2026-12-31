/**
 * How long a machine's list of the tools outside devbox's own may be, written as `--tools` takes it.
 * It goes in a signed request beside the skills, whose list has a bound too, so both have to fit.
 */
export const MAX_OTHER_TOOLS_CHARS = 1024;

const TOOL_WORD = /^[a-z0-9][a-z0-9._-]{0,63}$/u;

const NOT_A_TOOL: ReadonlyMap<string, string> = new Map([
  ["claude", "is an agent: --agents claude takes it"],
  ["claude-code", "is an agent: --agents claude takes it"],
  ["codex", "is an agent: --agents codex takes it"],
  ["devin", "is an agent: --agents devin takes it"],
  ["opencode", "is an agent: --agents opencode takes it"],
  ["agy", "is an agent: --agents agy takes it"],
  ["antigravity-cli", "is an agent: --agents agy takes it"],
  ["grok", "is an agent: --agents grok takes it"],
  ["t3", "is an app: --apps t3 takes it"],
  ["rex", "is an app: --apps rex takes it"],
  ["herdr", "is an app: --apps herdr takes it"],
  ["orca", "is an app: --apps orca takes it"],
  ["agent-browser", "is an app: --apps agent-browser takes it"],
  ["board", "is an app: --apps board takes it"],
  ["capy", "is an app: --apps capy takes it"],
  ["gh", "comes with devbox"],
  ["github-cli", "comes with devbox, as gh"],
  ["starship", "comes with devbox"],
  ["cloudflared", "comes with --tunnel"],
  ["npm", "comes with the node tool"],
  ["none", "stands alone, for no tool"],
  ["pick", "stands alone, to pick on a terminal"],
]);

/** Whether a word is shaped as mise's registry names a tool, whatever devbox makes of it. */
export const isToolWord = (word: string) => TOOL_WORD.test(word);

/**
 * Why a word names no tool that `--tools` can take, as the end of a sentence that starts with the
 * word, or undefined when it may name one. What devbox installs another way is none, also where mise's
 * registry has it. Only mise on the machine knows whether it does. Every
 * place that takes a tool from outside asks this one, so nothing that mise would read as a plugin, a
 * package, a version or a flag gets past any of them.
 */
export const notATool = (word: string) =>
  isToolWord(word)
    ? NOT_A_TOOL.get(word)
    : "is no name of a tool: a name has small letters, digits, dots, dashes and underscores, such as ripgrep";

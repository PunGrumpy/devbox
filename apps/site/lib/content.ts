/**
 * What the site says about devbox. Every list and command here comes from the README, and
 * `test/content.test.ts` holds each to it.
 */

export const REPO = "https://github.com/PunGrumpy/devbox";

export const readme = (anchor: string) => `${REPO}#${anchor}`;

export const DEFINITION =
  "devbox is an open-source platform for running coding agents on machines you own. Install it once on each machine, then run everything from one control plane.";

export const INSTALL =
  "curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up";

export const BACKUP_COMMANDS = [
  "devbox backup run",
  "devbox backup verify",
  "devbox backup sources",
] as const;

export const AGENTS = [
  { id: "claude", name: "Claude Code" },
  { id: "codex", name: "Codex" },
  { id: "devin", name: "Devin" },
  { id: "opencode", name: "OpenCode" },
  { id: "agy", name: "Antigravity CLI" },
  { id: "grok", name: "Grok Build" },
] as const;

export const APPS = [
  { id: "t3", name: "T3 Code" },
  { id: "rex", name: "Rex Server" },
  { id: "herdr", name: "herdr" },
  { id: "orca", name: "Orca" },
  { id: "agent-browser", name: "agent-browser" },
  { id: "board", name: "Board" },
  { id: "capy", name: "Capy" },
] as const;

export const TOOLS = [
  { id: "node", name: "Node.js" },
  { id: "python", name: "Python" },
  { id: "uv", name: "uv" },
  { id: "go", name: "Go" },
  { id: "rust", name: "Rust" },
  { id: "deno", name: "Deno" },
  { id: "pnpm", name: "pnpm" },
  { id: "java", name: "Java" },
  { id: "zig", name: "Zig" },
  { id: "terraform", name: "Terraform" },
  { id: "kubectl", name: "kubectl" },
] as const;

/** Skills as the README's own example names them. */
export const SKILLS = [
  "mattpocock/skills@grilling",
  "vercel/turborepo",
  "vercel-labs/agent-skills@writing-guidelines",
] as const;

export const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#machine", label: "What a machine gets" },
  { href: "#security", label: "Security" },
  { href: "#start", label: "Start" },
] as const;

export const PROVIDERS = [
  {
    body: "Only /workspace survives a rebuild, so the box sets itself up on every start from an Init Command you paste once.",
    href: "https://upstash.com/box",
    name: "Upstash Box",
    script: "scripts/upstash-start.sh",
  },
  {
    body: "Create a machine with T3 Code turned on and run the setup command on it. Threads carry over, and running it again updates.",
    href: "https://instabox.sh",
    name: "instabox",
    script: "scripts/instabox-setup.sh",
  },
] as const;

export const STEPS = [
  {
    anchor: "set-up-a-machine",
    body: "Set up your first machine with the install command above.",
  },
  {
    anchor: "see-your-machines",
    body: "Run the hub there or on Cloudflare Workers, and sign in with GitHub.",
  },
  {
    anchor: "add-a-machine-from-one-of-yours",
    body: "Add every other machine from the hub's Add a machine form, which writes the install command for you or installs over ssh from a machine you already have.",
  },
  {
    anchor: "change-what-a-machine-has",
    body: "Change what a machine has from its page on the hub. You do not need ssh for it again.",
  },
] as const;

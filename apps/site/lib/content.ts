/**
 * What the site says about devbox. Every list and command here comes from the README or docs/, and
 * `test/page.test.tsx` holds each to it.
 */

export const REPO = "https://github.com/PunGrumpy/devbox";

export const doc = (page: string) => `${REPO}/blob/main/docs/${page}`;

export const DEFINITION =
  "devbox is an open-source platform for running coding agents on machines you own. Install it once on each machine, then run everything from one control plane.";

export const INSTALL =
  "curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up";

/** The backup's commands and what each says when it works, as `packages/machine/src/backup-run.ts` words it. */
export const BACKUP_COMMANDS = [
  {
    command: "devbox backup run",
    says: [
      "> sqlite snapshots: 3",
      "> Success! backed up 4 sources and 3 sqlite snapshots",
    ],
  },
  {
    command: "devbox backup verify",
    says: ["> Success! verify ok: 3 sqlite files restored and readable"],
  },
  { command: "devbox backup sources", says: [] },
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

/** Skills as `docs/agents.md` names them. */
export const SKILLS = [
  "mattpocock/skills@grilling",
  "vercel/turborepo",
  "vercel-labs/agent-skills@writing-guidelines",
] as const;

/** The steps of a deploy, named as `docs/projects.md` numbers them and said as the hub's page says them. */
export const DEPLOY_STEPS = [
  { does: "Make the image", name: "Build" },
  { does: "Run it beside the live one", name: "Start" },
  { does: "Wait until it is healthy", name: "Check" },
  { does: "Send visitors to it", name: "Switch" },
  { does: "Stop the old one, and keep it", name: "Settle" },
] as const;

export const NAV = [
  { href: "#how", label: "How it works" },
  { href: "#machine", label: "What a machine gets" },
  { href: "#projects", label: "Projects" },
  { href: "#security", label: "Security" },
  { href: "#start", label: "Start" },
] as const;

export const PROVIDERS = [
  {
    body: "Sets itself up on every start from an Init Command you paste once.",
    href: "https://upstash.com/box",
    name: "Upstash Box",
    script: "scripts/upstash-start.sh",
  },
  {
    body: "Run the setup command on a machine with T3 Code turned on. Run it again to update.",
    href: "https://instabox.sh",
    name: "instabox",
    script: "scripts/instabox-setup.sh",
  },
] as const;

export const STEPS = [
  {
    page: "machine.md",
    body: "Run the install command on your first machine.",
  },
  {
    page: "hub.md",
    body: "Run the hub there or on Cloudflare Workers, and sign in with GitHub.",
  },
  {
    page: "manage-machines.md#add-a-machine-from-one-of-yours",
    body: "Add every other machine from the hub's Add a machine form.",
  },
  {
    page: "manage-machines.md#change-what-a-machine-has",
    body: "Change what a machine has from its page on the hub.",
  },
] as const;

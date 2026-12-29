/**
 * What the site says about devbox. Every list and command here comes from the README, docs/ or the
 * hub's page, and `test/page.test.tsx` holds each to it.
 */

export const REPO = "https://github.com/PunGrumpy/devbox";

export const doc = (page: string) => `${REPO}/blob/main/docs/${page}`;

export const DEFINITION =
  "devbox is an open-source platform for running coding agents on machines you own. Install it once on each machine, then run everything from one control plane.";

export const INSTALL =
  "curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up --agents claude,codex";

/** The command New machine gives for a server, with its code, its key and most of its ops left out. */
export const JOIN =
  "curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=… sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=… --name edge-9 --ops project,deploy,…";

/** The hub's sidebar, as `AREA_GROUPS` in `apps/hub/lib/nav.ts` lists it. */
export const AREAS = [
  {
    areas: [
      { icon: "home", label: "Home" },
      { icon: "look", label: "Needs a look" },
      { icon: "activity", label: "Activity" },
    ],
    title: null,
  },
  {
    areas: [
      { icon: "projects", label: "Projects" },
      { icon: "database", label: "Databases" },
      { icon: "releases", label: "Releases" },
      { icon: "globe", label: "Domains" },
    ],
    title: "Deploy",
  },
  {
    areas: [
      { icon: "machines", label: "Machines" },
      { icon: "setups", label: "Setups" },
      { icon: "agents", label: "Factory" },
      { icon: "backups", label: "Backups" },
      { icon: "storage", label: "Storage" },
      { icon: "network", label: "Topology" },
    ],
    title: "Fleet",
  },
  {
    areas: [
      { icon: "store", label: "Marketplace" },
      { icon: "settings", label: "Settings" },
    ],
    title: "Hub",
  },
] as const;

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

/** The steps of a deploy, named as `docs/projects.md` numbers them and said as the hub's page says them. */
export const DEPLOY_STEPS = [
  { beat: "build", does: "Make the image", name: "Build" },
  { beat: "start", does: "Run it beside the live one", name: "Start" },
  { beat: "check", does: "Wait until it is healthy", name: "Check" },
  { beat: "switch", does: "Send visitors to it", name: "Switch" },
  { beat: "settle", does: "Stop the old one, and keep it", name: "Settle" },
] as const;

export const NAV = [
  { href: "#projects", label: "Projects" },
  { href: "#look", label: "Upkeep" },
  { href: "#agents", label: "Agents" },
  { href: "#security", label: "Security" },
  { href: "#start", label: "Start" },
] as const;

/** From nothing to a project that is live, each step with the page that says how. */
export const PROJECT_STEPS = [
  {
    body: "Put the hub on Cloudflare Workers, in your own account.",
    page: "cloudflare.md#run-the-hub-on-cloudflare-workers",
  },
  {
    body: "Open New machine there, and run its command on your server.",
    page: "daemon.md#install-the-daemon-as-root",
  },
  {
    body: "Open New project, paste a repo, add a domain and press Deploy.",
    page: "projects.md#set-up-a-project",
  },
] as const;

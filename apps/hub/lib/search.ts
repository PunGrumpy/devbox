import {
  databasesFound,
  databasesIn,
  databaseStanding,
  engineText,
} from "@/lib/databases";
import type { DatabaseStanding, FleetDatabase } from "@/lib/databases";
import { groupByOs, lastSeen, STATE_LABEL, STATES } from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";
import {
  projectsFound,
  projectRows,
  sourceText,
  visitorsGet,
} from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { may } from "@/lib/roles";
import type { Role } from "@/lib/roles";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";
import { remember } from "@/lib/same";
import type { Subject } from "@/lib/subject";
import { whatItIs } from "@/lib/summary";

export interface Part {
  at: number;
  hit: boolean;
  text: string;
}

const QUOTED = 60;

/** What the person looked for as a sentence quotes it, cut where a paste would fill the page. */
export const quoted = (query: string) => {
  const text = query.trim();

  return text.length > QUOTED
    ? `${text.slice(0, QUOTED).replace(/[\uD800-\uDBFF]$/u, "")}…`
    : text;
};

const wordsOf = (query: string) =>
  query
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== "");

const atWordStart = (text: string, index: number) =>
  index === 0 || !/[\p{L}\p{N}]/u.test(text.charAt(index - 1));

const runOf = (lower: string, word: string) => {
  let first = -1;

  for (
    let index = lower.indexOf(word);
    index !== -1;
    index = lower.indexOf(word, index + 1)
  ) {
    if (atWordStart(lower, index)) {
      return index;
    }

    first = first === -1 ? index : first;
  }

  return first;
};

/**
 * Splits `text` around the one run each word of `query` matched, whatever the case: the first
 * that starts a word, or else the first anywhere. Runs that touch or overlap read as one.
 */
export const mark = (text: string, query: string) => {
  const lower = text.toLowerCase();

  const runs = wordsOf(query)
    .flatMap((word) => {
      const start = runOf(lower, word);

      return start === -1 ? [] : [{ end: start + word.length, start }];
    })
    .toSorted((a, b) => a.start - b.start);

  const joined: { end: number; start: number }[] = [];

  for (const run of runs) {
    const last = joined.at(-1);

    if (last !== undefined && run.start <= last.end) {
      last.end = Math.max(last.end, run.end);
    } else {
      joined.push({ ...run });
    }
  }

  const parts: Part[] = [];
  let at = 0;

  for (const { end, start } of joined) {
    if (start > at) {
      parts.push({ at, hit: false, text: text.slice(at, start) });
    }

    parts.push({ at: start, hit: true, text: text.slice(start, end) });
    at = end;
  }

  if (at < text.length || parts.length === 0) {
    parts.push({ at, hit: false, text: text.slice(at) });
  }

  return parts;
};

export const anchorOf = (name: string) => `machine-${name}`;

/** A page only some hubs have, or something only some roles make. */
export type Offer =
  | "backup-setup"
  | "new-database"
  | "new-machine"
  | "new-project"
  | "new-setup"
  | "projects";

export type Offers = ReadonlySet<Offer>;

/** What a hub has that can do nothing more than show its machines. */
export const NO_OFFERS: Offers = new Set();

export const offersOf = (
  hub: { readonly deploys: boolean },
  role: Role | null | undefined
) => {
  const has = new Set<Offer>();

  if (hub.deploys) {
    has.add("projects");

    if (may(role, "project")) {
      has.add("new-project");
    }

    if (may(role, "database")) {
      has.add("new-database");
    }
  }

  if (may(role, "enroll")) {
    has.add("new-machine");
  }

  if (may(role, "backup-memory")) {
    has.add("backup-setup");
  }

  if (may(role, "add-setup")) {
    has.add("new-setup");
  }

  return has satisfies Offers;
};

/** What search looks through. */
export interface Searched {
  readonly machines: readonly Machine[];
  readonly projects?: readonly Project[];
}

const PAGES_KEY = "devbox-pages";

const STATE_EXCERPT = {
  offline: "Machines the hub does not reach.",
  online: "Machines the hub reaches.",
} satisfies Record<MachineState, string>;

interface Page {
  readonly excerpt: string;
  readonly keywords: readonly string[];
  readonly offer?: Offer;
  readonly title: string;
  readonly to: Route;
}

const PAGES: readonly Page[] = [
  {
    excerpt: "The machines that need a look, and every other machine.",
    keywords: ["overview", "attention", "dashboard"],
    title: "Home",
    to: { kind: "overview" },
  },
  {
    excerpt: "What failed, what waits for you, and what is about to.",
    keywords: ["attention", "alerts", "problems", "failed", "warnings"],
    title: "Needs a look",
    to: { kind: "look" },
  },
  {
    excerpt: "Every machine the hub knows.",
    keywords: ["fleet", "list", "servers"],
    title: "Machines",
    to: { kind: "machines", state: null },
  },
  ...STATES.map((state) => ({
    excerpt: STATE_EXCERPT[state],
    keywords: ["state", "filter"],
    title: STATE_LABEL[state],
    to: { kind: "machines", state } satisfies Route,
  })),
  {
    excerpt: "Add a server or a computer, or make one at a provider.",
    keywords: [
      "add",
      "server",
      "join",
      "install",
      "ssh",
      "make",
      "provision",
      "blueprint",
      "cloud",
      "hetzner",
      "digitalocean",
      "openstack",
      "terraform",
      "opentofu",
      "dotfiles",
      "chezmoi",
      "sandbox",
      "upstash",
      "instabox",
    ],
    offer: "new-machine",
    title: "New machine",
    to: { kind: "provision" },
  },
  {
    excerpt:
      "What your machines share: accounts, skills, apps, tools and files.",
    keywords: ["share", "link", "sync", "same", "mirror", "copy"],
    title: "Setups",
    to: { kind: "setups" },
  },
  {
    excerpt: "Pick which machines share one setup, and what each gets.",
    keywords: ["copy", "clone", "link", "share", "sync", "move", "like"],
    offer: "new-setup",
    title: "New setup",
    to: { kind: "setup-form" },
  },
  {
    excerpt: "What you deploy, where it runs and what visitors get.",
    keywords: ["deploy", "release", "domain", "certificate", "rollback"],
    offer: "projects",
    title: "Projects",
    to: { kind: "projects" },
  },
  {
    excerpt: "Run a repo or an image on one of your machines.",
    keywords: ["deploy", "set up", "domain", "docker", "dockerfile", "https"],
    offer: "new-project",
    title: "New project",
    to: { kind: "project-form", of: null },
  },
  {
    excerpt: "The databases your machines run, and how each is backed up.",
    keywords: ["postgresql", "postgres", "sql", "dump", "restore", "data"],
    offer: "projects",
    title: "Databases",
    to: { kind: "databases" },
  },
  {
    excerpt: "Run PostgreSQL on one of your machines, for your projects.",
    keywords: ["postgresql", "postgres", "sql", "make", "connect"],
    offer: "new-database",
    title: "New database",
    to: { kind: "database-form" },
  },
  {
    excerpt: "Every deploy of every project, newest first, and who asked.",
    keywords: ["deploy", "deployments", "history", "rollback", "failed"],
    offer: "projects",
    title: "Releases",
    to: { kind: "releases" },
  },
  {
    excerpt: "Every address that leads to a project or a machine.",
    keywords: ["dns", "https", "certificate", "url", "hostname", "tunnel"],
    offer: "projects",
    title: "Domains",
    to: { kind: "domains" },
  },
  {
    excerpt: "What each machine and project keeps, and when it was backed up.",
    keywords: ["restic", "restore", "data", "folders", "volumes", "memory"],
    title: "Backups",
    to: { kind: "backups" },
  },
  {
    excerpt: "Your shell, prompt and Git files, and which machine has them.",
    keywords: [
      "aliases",
      "dotfiles",
      "git",
      "prompt",
      "shell",
      "starship",
      "tmux",
      "zsh",
    ],
    title: "Files of a setup",
    to: { kind: "dotfiles" },
  },
  {
    excerpt: "Back up what agents remember, every night, on every machine.",
    keywords: [
      "restic",
      "r2",
      "s3",
      "cloudflare",
      "bucket",
      "password",
      "nightly",
      "memory",
      "turn on",
    ],
    offer: "backup-setup",
    title: "Set up backups",
    to: { kind: "backup-setup" },
  },
  {
    excerpt: "What fills each machine, and the space you can get back.",
    keywords: [
      "disk",
      "space",
      "full",
      "clean",
      "clear",
      "free",
      "cache",
      "worktrees",
      "node_modules",
    ],
    title: "Storage",
    to: { kind: "storage" },
  },
  {
    excerpt: "What every coding agent is at, and which one needs you.",
    keywords: [
      "agents",
      "waiting",
      "blocked",
      "sessions",
      "rex",
      "working",
      "floor",
      "look",
      "headquarters",
      "night market",
      "factory line",
      "thai restaurant",
      "launch site",
    ],
    title: "Factory",
    to: { kind: "agents", machine: null },
  },
  {
    excerpt: "Who asked for what on this hub, and how it ended.",
    keywords: [
      "record",
      "runs",
      "log",
      "history",
      "failed",
      "running",
      "who",
      "asked",
      "audit",
      "changes",
      "people",
    ],
    title: "Activity",
    to: { kind: "activity", show: "all" },
  },
  {
    excerpt: "Every machine on one map, and how each reaches the hub.",
    keywords: ["network", "map", "graph", "links"],
    title: "Topology",
    to: { kind: "topology" },
  },
  {
    excerpt: "Agents, apps, databases, backups and notices you can add.",
    keywords: [
      "install",
      "add",
      "integrations",
      "api",
      "cloudflare",
      "account",
      "token",
      "mcp",
      "notifications",
      "notices",
      "webhook",
      "slack",
      "discord",
      "ntfy",
    ],
    title: "Marketplace",
    to: { kind: "marketplace" },
  },
  {
    excerpt: "The GitHub account this browser is signed in as, and sign out.",
    keywords: [
      "account",
      "profile",
      "user",
      "github",
      "logout",
      "sign",
      "out",
      "preferences",
    ],
    title: "Settings",
    to: { kind: "settings", section: "profile" },
  },
  {
    excerpt: "Light or dark, and which pages the sidebar lists.",
    keywords: ["settings", "theme", "dark", "light", "mode", "sidebar", "hide"],
    title: "Appearance",
    to: { kind: "settings", section: "appearance" },
  },
  {
    excerpt: "Every key that does something on this page.",
    keywords: ["settings", "keyboard", "keys", "hotkeys", "help"],
    title: "Shortcuts",
    to: { kind: "settings", section: "shortcuts" },
  },
  {
    excerpt: "Where this hub runs, and its address.",
    keywords: ["settings", "hub", "address", "url", "worker"],
    title: "General",
    to: { kind: "settings", section: "general" },
  },
  {
    excerpt: "Who may use this hub, and what each of them may do.",
    keywords: ["settings", "members", "users", "team", "invite", "roles"],
    title: "People",
    to: { kind: "settings", section: "people" },
  },
  {
    excerpt: "Which tokens let a coding agent read the hub, or deploy.",
    keywords: ["settings", "mcp", "token", "api", "key"],
    title: "Agent access",
    to: { kind: "settings", section: "agents" },
  },
  {
    excerpt: "Where the hub sends word when something goes wrong.",
    keywords: ["settings", "webhook", "notifications", "signed"],
    title: "Notices",
    to: { kind: "settings", section: "notices" },
  },
];

const pagesOf = (offers: Offers) =>
  PAGES.filter(({ offer }) => offer === undefined || offers.has(offer));

const describe = remember((machine: Machine, now: number) => {
  const seen = lastSeen(machine, now);

  const state =
    seen === null ? STATE_LABEL[machine.state] : `Offline, last seen ${seen}`;

  const what = whatItIs(machine, { provider: false });
  const sentence = `${[state, what].filter(Boolean).join(" · ")}.`;

  return machine.tailscale === null
    ? sentence
    : `${sentence} ${machine.tailscale.dns} at ${machine.tailscale.ip}.`;
});

const holds = (machine: Machine, excerpt: string, words: readonly string[]) => {
  const text = [
    machine.name,
    excerpt,
    machine.kind,
    machine.tailscale?.os ?? "",
    STATE_LABEL[machine.state],
    machine.t3?.label ?? "",
  ]
    .join(" ")
    .toLowerCase();

  return words.every((word) => text.includes(word));
};

const EXACT = 0;
const PREFIX = 1;
const ELSEWHERE = 2;

const nameRank = (name: string, words: readonly string[]) => {
  const lower = name.toLowerCase();

  if (lower === words.join(" ") || words.includes(lower)) {
    return EXACT;
  }

  return words.some((word) => lower.startsWith(word)) ? PREFIX : ELSEWHERE;
};

interface Group {
  hits: {
    excerpt: Part[];
    subject: Subject | null;
    title: Part[];
    to: Route;
  }[];
  key: string;
  label: string;
}

const machineHit = (machine: Machine, query: string, now: number) => ({
  excerpt: mark(describe(machine, now), query),
  subject: { machine, kind: "machine" } satisfies Subject,
  title: mark(machine.name, query),
  to: { kind: "machine", name: machine.name, tab: "overview" } satisfies Route,
});

const PROJECTS_KEY = "devbox-projects";

const projectHit = (project: Project, query: string) => ({
  excerpt: mark(
    `${visitorsGet(project)} ${sourceText(project)}, on ${project.machine}.`,
    query
  ),
  subject: { project, kind: "project" } satisfies Subject,
  title: mark(project.name, query),
  to: {
    kind: "project",
    machine: project.machine,
    name: project.name,
    tab: "overview",
  } satisfies Route,
});

const projectsGroup = (projects: readonly Project[], query: string) =>
  projects.length === 0
    ? []
    : [
        {
          hits: projects.map((project) => projectHit(project, query)),
          key: PROJECTS_KEY,
          label: "Projects",
        },
      ];

const DATABASES_KEY = "devbox-databases";

const DATABASE_SAYS = {
  down: "Not running.",
  failed: "Never worked.",
  held: "Running. Its last update failed.",
  settling: "On its way.",
  up: "Running.",
} satisfies Record<DatabaseStanding, string>;

const databaseHit = (database: FleetDatabase, query: string) => {
  const { machine, name, online } = database;
  const says = online ? DATABASE_SAYS[databaseStanding(database)] : "Offline.";

  return {
    excerpt: mark(`${says} ${engineText(database)}, on ${machine}.`, query),
    subject: { database, kind: "database" } satisfies Subject,
    title: mark(name, query),
    to: { machine, name, kind: "database", tab: "overview" } satisfies Route,
  };
};

const databasesGroup = (databases: readonly FleetDatabase[], query: string) =>
  databases.length === 0
    ? []
    : [
        {
          hits: databases.map((database) => databaseHit(database, query)),
          key: DATABASES_KEY,
          label: "Databases",
        },
      ];

const pagesGroup = (pages: readonly Page[], query: string) =>
  pages.length === 0
    ? []
    : [
        {
          hits: pages.map(({ excerpt, title, to }) => ({
            excerpt: mark(excerpt, ""),
            subject: null,
            title: mark(title, query),
            to,
          })),
          key: PAGES_KEY,
          label: "Pages",
        },
      ];

const indexed = (groups: readonly Group[]) => {
  const order = groups.flatMap(({ hits }) => hits);

  return {
    count: order.length,
    groups: groups.map(({ hits, key, label }) => ({
      hits: hits.map((hit) => ({
        ...hit,
        index: order.indexOf(hit),
        key: hrefOf(hit.to),
      })),
      key,
      label,
    })),
  };
};

const SUGGESTED = 3;

const MACHINES_KEY = "devbox-machines";

/**
 * What search offers before anything is typed: the first few projects and machines, then every page
 * that is not a filter of another or a part of Settings.
 */
export const suggest = (
  { machines, projects = [] }: Searched,
  now: number,
  offers: Offers = NO_OFFERS
) => {
  const first = machines.slice(0, SUGGESTED);

  return indexed([
    ...projectsGroup(projects.slice(0, SUGGESTED), ""),
    ...(first.length === 0
      ? []
      : [
          {
            hits: first.map((machine) => machineHit(machine, "", now)),
            key: MACHINES_KEY,
            label: "Machines",
          },
        ]),
    ...pagesGroup(
      pagesOf(offers).filter(
        ({ to }) =>
          (to.kind !== "machines" || to.state === null) &&
          (to.kind !== "settings" || to.section === "profile")
      ),
      ""
    ),
  ]);
};

const projectsNamed = (
  projects: readonly Project[],
  words: readonly string[]
) => {
  let rows = projectRows(projects, []);

  for (const word of words) {
    rows = projectsFound(rows, word);
  }

  return rows
    .map(({ project }) => project)
    .toSorted((a, b) => nameRank(a.name, words) - nameRank(b.name, words));
};

const databasesNamed = (
  machines: readonly Machine[],
  words: readonly string[]
) => {
  let found: readonly FleetDatabase[] = databasesIn(machines);

  for (const word of words) {
    found = databasesFound(found, word);
  }

  return found.toSorted(
    (a, b) => nameRank(a.name, words) - nameRank(b.name, words)
  );
};

/**
 * What a query finds: projects, then databases, then machines by system, then pages. The one it names comes first,
 * then those whose names start with it, and the system that holds the nearest name leads.
 */
export const search = (
  { machines, projects = [] }: Searched,
  query: string,
  now: number,
  offers: Offers = NO_OFFERS
) => {
  const words = wordsOf(query);

  if (words.length === 0) {
    return indexed([]);
  }

  const rank = ({ name }: Machine) => nameRank(name, words);

  const found = machines
    .filter((machine) => holds(machine, describe(machine, now), words))
    .toSorted((a, b) => rank(a) - rank(b));

  const nearest = (members: readonly Machine[]) =>
    Math.min(...members.map(rank));

  const systems = groupByOs(found).toSorted(
    (a, b) => nearest(a.machines) - nearest(b.machines)
  );

  const pages = pagesOf(offers).filter(({ keywords, title }) =>
    words.every(
      (word) =>
        title.toLowerCase().includes(word) ||
        keywords.some((keyword) => keyword.startsWith(word))
    )
  );

  return indexed([
    ...projectsGroup(projectsNamed(projects, words), query),
    ...databasesGroup(databasesNamed(machines, words), query),
    ...systems.map(({ key, label, machines: members }) => ({
      hits: members.map((member) => machineHit(member, query, now)),
      key,
      label,
    })),
    ...pagesGroup(pages, query),
  ]);
};

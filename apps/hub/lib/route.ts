import { namedBy, tokenOf } from "@/proto/data";
import { AGENT_STATUSES } from "@/lib/agents";
import type { AgentStatus } from "@/lib/agents";
import { HOSTED_BOX_IDS } from "@/lib/hosted-boxes";
import type { HostedBoxId } from "@/lib/hosted-boxes";
import { STATES } from "@/lib/machines";
import { ENTRY_IDS, MARKET_SHOWS } from "@/lib/market-ids";
import type { EntryId, MarketShow } from "@/lib/market-ids";
import { NEW_MACHINE_WAYS } from "@/lib/new-machine";
import type { NewMachineWay } from "@/lib/new-machine";
import { STATIONS } from "@/lib/stations";
import type { Station } from "@/lib/stations";
import { ACTIVITY_SHOWS } from "@/lib/timeline";
import type { ActivityShow } from "@/lib/timeline";
import { nameOf, OUTSIDES, THING_KINDS, WAYS_IN } from "@/lib/topology";
import type { Outside, PickName, Thing, WayIn } from "@/lib/topology";

const MACHINE_FILTERS = [...STATES, "look"] as const;

export type MachineFilter = (typeof MACHINE_FILTERS)[number];

const PROJECT_FILTERS = ["live", "offline", "look"] as const;

export type ProjectFilter = (typeof PROJECT_FILTERS)[number];

const RELEASE_FILTERS = ["live", "failed"] as const;

export type ReleaseFilter = (typeof RELEASE_FILTERS)[number];

/** The tabs of a machine's page, in the order they show. */
export const MACHINE_TABS = [
  "overview",
  "users",
  "services",
  "processes",
  "network",
  "updates",
  "logs",
  "activity",
] as const;

export type MachineTab = (typeof MACHINE_TABS)[number];

/** What each tab of a machine's page is called. */
export const TAB_LABEL = {
  activity: "Activity",
  logs: "Logs",
  network: "Network",
  overview: "Overview",
  processes: "Processes",
  services: "Services",
  updates: "Updates",
  users: "Users",
} satisfies Record<MachineTab, string>;

/** The tabs of a project's page, in the order they show. */
export const PROJECT_TABS = [
  "overview",
  "releases",
  "logs",
  "data",
  "settings",
] as const;

export type ProjectTab = (typeof PROJECT_TABS)[number];

/** What each tab of a project's page is called. */
export const PROJECT_TAB_LABEL = {
  data: "Data",
  logs: "Logs",
  overview: "Overview",
  releases: "Releases",
  settings: "Settings",
} satisfies Record<ProjectTab, string>;

/** The tabs of a database's page, in the order they show. */
export const DATABASE_TABS = ["overview", "backups", "settings"] as const;

export type DatabaseTab = (typeof DATABASE_TABS)[number];

/** What each tab of a database's page is called. */
export const DATABASE_TAB_LABEL = {
  backups: "Backups",
  overview: "Overview",
  settings: "Settings",
} satisfies Record<DatabaseTab, string>;

/** The parts of Settings, in the order its list shows them: first the person's own, then the hub's. */
export const SETTINGS_SECTIONS = [
  "profile",
  "appearance",
  "shortcuts",
  "general",
  "people",
  "agents",
  "notices",
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** What each part of Settings is called. */
export const SETTINGS_LABEL = {
  agents: "Agent access",
  appearance: "Appearance",
  general: "General",
  notices: "Notices",
  people: "People",
  profile: "Profile",
  shortcuts: "Shortcuts",
} satisfies Record<SettingsSection, string>;

const FORMER_SHOWS = new Map<string, ActivityShow>([
  ["failed", "failed"],
  ["ok", "setup"],
  ["running", "setup"],
]);

const FORMER_TABS = new Map<string, MachineTab>([
  ["setup", "users"],
  ["workspace", "users"],
]);

/** What the page of a set shows in place of the set: how it gets on a machine, or what a version changed. */
export const DOTFILES_PARTS = ["use", "changes"] as const;

export type DotfilesPart = (typeof DOTFILES_PARTS)[number];

/** What the page of a setup shows in place of what it holds, or over it. */
export const SETUP_PARTS = ["changes", "join", "sign-in"] as const;

export type SetupPart = (typeof SETUP_PARTS)[number];

/** A restore as an address holds it, each part left out where the person says it. */
export interface RestoreDraft {
  /** The dump's id, or `latest`. */
  dump?: string;
  /** The name of the database the dump is of, empty where nothing said it. */
  from: string;
  /** The name of the new database. */
  name?: string;
  version?: string;
  /** The projects to leave out. */
  without?: readonly string[];
}

export type Route =
  | { kind: "activity"; show: ActivityShow }
  | {
      /** The one station the page lists, or all of them when it is left out. */
      at?: Station;
      kind: "agents";
      machine: string | null;
      /** The one status the page lists, or every status when it is left out. */
      status?: AgentStatus;
    }
  | {
      kind: "backup-setup";
      /** The one machine it opens on, or every machine with none yet when it is left out. */
      machine?: string;
    }
  | { kind: "backups" }
  | { kind: "database"; machine: string; name: string; tab: DatabaseTab }
  | {
      kind: "database-form";
      /** The machine it opens on, or the first that can when it is left out. */
      machine?: string;
      /** The project on that machine it opens on, or none yet when it is left out. */
      project?: string;
      /** The restore it opens on, or an empty database when it is left out. */
      restore?: RestoreDraft;
    }
  | { kind: "databases" }
  | { kind: "domains" }
  | {
      /** The file whose editor is open over the set. */
      file?: string;
      kind: "dotfiles";
      part?: DotfilesPart;
      /**
       * The setup whose files the page shows, or the only one when it is left out. `new` is one the hub
       * does not have yet, and `devbox` holds the files that come with devbox.
       */
      set?: string;
      /** The version `changes` compares with, or the one before when it is left out. */
      since?: number;
      /** The version `part` is about, or the newest when it is left out. */
      version?: number;
    }
  | { kind: "look" }
  | {
      kind: "machine";
      name: string;
      tab: MachineTab;
      /** The unit whose journal Logs reads, which only the Logs tab carries. */
      unit?: string;
      /** The user Users shows, or the one devbox runs as when it is left out. Only the Users tab carries it. */
      user?: string;
    }
  | { kind: "machines"; state: MachineFilter | null }
  | {
      /** The one the page is about, or the list when it is left out. */
      entry?: EntryId;
      kind: "marketplace";
      /** What the list shows, or everything when it is left out. */
      show?: Exclude<MarketShow, "all">;
    }
  | { kind: "overview" }
  | {
      kind: "project";
      machine: string;
      name: string;
      /** The release whose deploy log Logs reads, which only the Logs tab carries. */
      release?: string;
      tab: ProjectTab;
    }
  | {
      kind: "project-form";
      /** The machine a new one opens on, or the first that can when it is left out. */
      machine?: string;
      /** The project to change, or null to set a new one up. */
      of: { machine: string; name: string } | null;
    }
  | {
      kind: "projects";
      /** The one state the page lists, or every project when it is left out. */
      state?: ProjectFilter;
    }
  | {
      /** The hosted box the provider way opens, or the person's own account when it is left out. */
      box?: HostedBoxId;
      kind: "provision";
      /** How the machine gets here, or the first way this hub offers when it is left out. */
      way?: NewMachineWay;
    }
  | {
      kind: "releases";
      /** The one state the page lists, or every release when it is left out. */
      state?: ReleaseFilter;
    }
  | { kind: "settings"; section: SettingsSection }
  | {
      id: string;
      kind: "setup";
      /** The machine to add with `join`, or whose accounts to sign in first with `sign-in`. */
      machine?: string;
      part?: SetupPart;
    }
  | {
      kind: "setup-form";
      /** The machines it opens with, or the ones that can share a setup when it is left out. */
      machines?: readonly string[];
    }
  | { kind: "setups" }
  | { kind: "skills"; name?: string; on?: string; show?: string }
  | { kind: "storage" }
  | {
      kind: "topology";
      /** The one thing the map is about, or the whole of it when it is left out. */
      pick?: PickName;
    };

/** A page about databases. */
export type DatabasesRoute = Extract<
  Route,
  { kind: "database" | "database-form" | "databases" }
>;

/** A page about backups. */
export type BackupsRoute = Extract<Route, { kind: "backup-setup" | "backups" }>;

/** Whether `route` is a page about backups. */
export const isBackups = (route: Route): route is BackupsRoute =>
  route.kind === "backups" || route.kind === "backup-setup";

/** Whether `route` is a page about databases. */
export const isDatabases = (route: Route): route is DatabasesRoute =>
  route.kind === "database" ||
  route.kind === "database-form" ||
  route.kind === "databases";

const SETUPS_KINDS = ["dotfiles", "setup", "setup-form", "setups"] as const;

/** A page about setups, or about the files of one. */
export type SetupsRoute = Extract<
  Route,
  { kind: (typeof SETUPS_KINDS)[number] }
>;

/** Whether `route` is a page about setups. */
export const isSetups = (route: Route): route is SetupsRoute =>
  SETUPS_KINDS.some((kind) => kind === route.kind);

/**
 * What page of the setups `route` is about, so that a tab or a dialog of one setup keeps the place
 * where a person was, and another page starts at its top.
 */
export const setupPageOf = (route: SetupsRoute) => {
  if (route.kind === "dotfiles") {
    return route.part === undefined
      ? `${route.set}`
      : `${route.set}/files/${route.part}`;
  }

  if (route.kind === "setup") {
    return route.part === "sign-in" ? `${route.id}/sign-in` : route.id;
  }

  return `/${route.kind}`;
};

const OVERVIEW: Route = { kind: "overview" };
const MACHINES = "machines";
const MACHINE = `${MACHINES}/`;
const STATE = `${MACHINES}?state=`;
const ACTIVITY = "activity";
const AGENTS = "agents";
const BACKUPS = "backups";
const BACKUP_SETUP = `${BACKUPS}/setup`;
const COPY = "copy";
const MARKETPLACE = "marketplace";
const MARKET_PART = `${MARKETPLACE}/`;
const FORMER_MARKETPLACE = "integrations";
const FORMER_PART = `${FORMER_MARKETPLACE}/`;

const PROVISION = "new";
const PROVISION_WAY = `${PROVISION}/`;
const PROJECTS = "projects";
const PROJECT = `${PROJECTS}/`;
const PROJECTS_STATE = `${PROJECTS}?`;
const CHANGE = "change";
const DATABASES = "databases";
const DATABASE = `${DATABASES}/`;
const DOTFILES = "dotfiles";
const FORMER_DOTFILES = `${DOTFILES}/`;
const RELEASES = "releases";
const SETTINGS = "settings";
const SETTINGS_PART = `${SETTINGS}/`;
const SETUPS = "setups";
const SETUP = `${SETUPS}/`;
const FILES = "files";
const STORAGE = "storage";
const TOPOLOGY = "topology";
const TOPOLOGY_PICK = `${TOPOLOGY}/`;

const decoded = (text: string) => {
  try {
    return decodeURIComponent(text);
  } catch {
    return "";
  }
};

const stateOf = (text: string) => {
  const named = text === "t3" ? "online" : text;

  return MACHINE_FILTERS.find((state) => state === named) ?? null;
};

const tabOf = (text: string) => {
  const bare = text.endsWith("/") ? text.slice(0, -1) : text;

  return (
    MACHINE_TABS.find((tab) => tab === bare) ??
    FORMER_TABS.get(bare) ??
    "overview"
  );
};

const machineOf = (rest: string) => {
  const cut = rest.indexOf("/");
  const name = decoded(cut === -1 ? rest : rest.slice(0, cut));

  if (name === "") {
    return OVERVIEW;
  }

  const after = cut === -1 ? "" : rest.slice(cut + 1);
  const ask = after.indexOf("?");
  const tab = tabOf(ask === -1 ? after : after.slice(0, ask));

  const asked = new URLSearchParams(ask === -1 ? "" : after.slice(ask + 1));
  const unit = asked.get("unit") ?? "";
  const user = asked.get("user") ?? "";

  const route: Extract<Route, { kind: "machine" }> = {
    kind: "machine",
    name,
    tab,
  };

  if (tab === "logs" && unit !== "") {
    route.unit = unit;
  }

  if (tab === "users" && user !== "") {
    route.user = user;
  }

  return route;
};

const activityOf = (query: string) => {
  const params = new URLSearchParams(query);
  const machine = params.get("machine") ?? "";

  if (machine !== "") {
    return { kind: "machine", name: machine, tab: "activity" } satisfies Route;
  }

  return {
    kind: "activity",
    show:
      ACTIVITY_SHOWS.find((each) => each === params.get("show")) ??
      FORMER_SHOWS.get(params.get("status") ?? "") ??
      "all",
  } satisfies Route;
};

const agentsOf = (query: string) => {
  const params = new URLSearchParams(query);
  const machine = params.get("machine") ?? "";
  const at = STATIONS.find((each) => each === params.get("at"));
  const status = AGENT_STATUSES.find((each) => each === params.get("status"));

  const route: Extract<Route, { kind: "agents" }> = {
    kind: "agents",
    machine: machine === "" ? null : machine,
  };

  if (at !== undefined) {
    route.at = at;
  }

  if (status !== undefined) {
    route.status = status;
  }

  return route;
};

const setupFormOf = (named: readonly string[]) => {
  const machines = [...new Set(named.filter((name) => name !== ""))];

  return (
    machines.length === 0
      ? { kind: "setup-form" }
      : { kind: "setup-form", machines }
  ) satisfies Route;
};

const formerCopyOf = (query: string) => {
  const params = new URLSearchParams(query);

  return setupFormOf([params.get("from") ?? "", params.get("to") ?? ""]);
};

const backupSetupOf = (query: string) => {
  const machine = new URLSearchParams(query).get("machine") ?? "";

  return (
    machine === ""
      ? { kind: "backup-setup" }
      : { kind: "backup-setup", machine }
  ) satisfies Route;
};

const boxOf = (text: string) => HOSTED_BOX_IDS.find((id) => id === text);

const marketplaceOf = (text: string) => {
  const entry = ENTRY_IDS.find((id) => id === text);

  if (entry !== undefined) {
    return { entry, kind: "marketplace" } satisfies Route;
  }

  const show = MARKET_SHOWS.find(({ key }) => key === text)?.key ?? "all";

  return (
    show === "all" ? { kind: "marketplace" } : { kind: "marketplace", show }
  ) satisfies Route;
};

const formerIntegrationOf = (text: string) => {
  const box = boxOf(text);

  return box === undefined
    ? marketplaceOf(text)
    : ({ box, kind: "provision", way: "provider" } satisfies Route);
};

const newMachineOf = (text: string) => {
  const [first = "", ...rest] = text.split("/");
  const way = NEW_MACHINE_WAYS.find((each) => each === first);
  const box = way === "provider" ? boxOf(rest.join("/")) : undefined;

  if (box !== undefined) {
    return { box, kind: "provision", way: "provider" } satisfies Route;
  }

  return (
    way === undefined ? { kind: "provision" } : { kind: "provision", way }
  ) satisfies Route;
};

const projectFormOf = (query: string) => {
  const machine = new URLSearchParams(query).get("machine") ?? "";

  return (
    machine === ""
      ? { kind: "project-form", of: null }
      : { kind: "project-form", of: null, machine }
  ) satisfies Route;
};

const projectOf = (text: string) => {
  const ask = text.indexOf("?");
  const path = ask === -1 ? text : text.slice(0, ask);

  if (path === PROVISION) {
    return projectFormOf(ask === -1 ? "" : text.slice(ask + 1));
  }

  const [machine = "", name = "", after = ""] = path.split("/").map(decoded);

  if (machine === "" || name === "") {
    return { kind: "projects" } satisfies Route;
  }

  if (after === CHANGE) {
    return { kind: "project-form", of: { machine, name } } satisfies Route;
  }

  const tab = PROJECT_TABS.find((each) => each === after) ?? "overview";

  const release =
    tab === "logs" && ask !== -1
      ? (new URLSearchParams(text.slice(ask + 1)).get("release") ?? "")
      : "";

  const route: Extract<Route, { kind: "project" }> = {
    kind: "project",
    machine,
    name,
    tab,
  };

  if (release !== "") {
    route.release = release;
  }

  return route;
};

const restoreIn = (params: URLSearchParams) => {
  const from = params.get("from");

  if (from === null) {
    return null;
  }

  const dump = params.get("dump") ?? "";
  const name = params.get("name") ?? "";
  const version = params.get("version") ?? "";
  const without = (params.get("without") ?? "").split(",").filter(Boolean);

  const restore: RestoreDraft = { from };

  if (dump !== "") {
    restore.dump = dump;
  }

  if (name !== "") {
    restore.name = name;
  }

  if (version !== "") {
    restore.version = version;
  }

  if (without.length > 0) {
    restore.without = without;
  }

  return restore;
};

const databaseFormOf = (query: string) => {
  const params = new URLSearchParams(query);
  const restore = restoreIn(params);
  const machine = params.get("machine") ?? "";
  const project = params.get("project") ?? "";

  const route: Extract<Route, { kind: "database-form" }> = {
    kind: "database-form",
  };

  if (machine !== "") {
    route.machine = machine;

    if (project !== "") {
      route.project = project;
    }
  }

  if (restore !== null) {
    route.restore = restore;
  }

  return route;
};

const databaseOf = (text: string) => {
  const ask = text.indexOf("?");
  const path = ask === -1 ? text : text.slice(0, ask);

  if (path === PROVISION) {
    return databaseFormOf(ask === -1 ? "" : text.slice(ask + 1));
  }

  const [machine = "", name = "", after = ""] = path.split("/").map(decoded);

  return (
    machine === "" || name === ""
      ? { kind: "databases" }
      : {
          machine,
          name,
          kind: "database",
          tab: DATABASE_TABS.find((each) => each === after) ?? "overview",
        }
  ) satisfies Route;
};

const versionIn = (params: URLSearchParams, key: string) => {
  const said = params.get(key) ?? "";

  return /^[1-9]\d{0,6}$/u.test(said) ? Number(said) : undefined;
};

const askedIn = (text: string) => {
  const ask = text.indexOf("?");

  return {
    params: new URLSearchParams(ask === -1 ? "" : text.slice(ask + 1)),
    parts: (ask === -1 ? text : text.slice(0, ask)).split("/").map(decoded),
  };
};

const filesOf = (set: string, after: string, params: URLSearchParams) => {
  const route: Extract<Route, { kind: "dotfiles" }> = { kind: "dotfiles", set };
  const part = DOTFILES_PARTS.find((each) => each === after);
  const file = params.get("file") ?? "";
  const version = versionIn(params, "version");
  const since = versionIn(params, "since");

  if (part === undefined) {
    return (file === "" ? route : { ...route, file }) satisfies Route;
  }

  route.part = part;

  if (version !== undefined) {
    route.version = version;
  }

  if (part === "changes" && since !== undefined && since !== version) {
    route.since = since;
  }

  return route;
};

const formerDotfilesOf = (text: string) => {
  const { params, parts } = askedIn(text);
  const [set = "", after = ""] = parts;

  return set === ""
    ? ({ kind: "dotfiles" } satisfies Route)
    : filesOf(set, after, params);
};

const setupsOf = (text: string) => {
  const { params, parts } = askedIn(text);
  const [id = "", after = "", below = ""] = parts;

  if (id === "") {
    return { kind: "setups" } satisfies Route;
  }

  if (after === FILES) {
    return filesOf(id, below, params);
  }

  if (id === PROVISION) {
    return setupFormOf(params.getAll("machine"));
  }

  const part = SETUP_PARTS.find((each) => each === after);
  const machine = params.get("machine") ?? "";
  const route: Extract<Route, { kind: "setup" }> = { id, kind: "setup" };

  if (part === undefined) {
    return route;
  }

  route.part = part;

  if (part !== "changes" && machine !== "") {
    route.machine = machine;
  }

  return route;
};

const projectsOf = (query: string) => {
  const named = new URLSearchParams(query).get("state");
  const state = PROJECT_FILTERS.find((each) => each === named);

  return (
    state === undefined ? { kind: "projects" } : { kind: "projects", state }
  ) satisfies Route;
};

const releasesOf = (query: string) => {
  const named = new URLSearchParams(query).get("state");
  const state = RELEASE_FILTERS.find((each) => each === named);

  return (
    state === undefined ? { kind: "releases" } : { kind: "releases", state }
  ) satisfies Route;
};

const settingsOf = (text: string) =>
  ({
    kind: "settings",
    section: SETTINGS_SECTIONS.find((each) => each === text) ?? "profile",
  }) satisfies Route;

const topologyOf = (text: string) => {
  const [first = "", machine = "", own = ""] = text.split("/").map(decoded);
  const way = [...WAYS_IN, ...OUTSIDES].find((each) => each === text);

  if (way !== undefined) {
    return { kind: "topology", pick: { kind: way } } satisfies Route;
  }

  const kind = THING_KINDS.find((each) => each === first);
  const name = kind === "machine" ? machine : own;

  return (
    kind === undefined || machine === "" || name === ""
      ? { kind: "topology" }
      : { kind: "topology", pick: { kind, machine, name } }
  ) satisfies Route;
};

const PLAIN = new Map<string, Route>([
  ["api", { kind: "marketplace" }],
  [BACKUPS, { kind: "backups" }],
  ["domains", { kind: "domains" }],
  ["look", { kind: "look" }],
  [MACHINES, { kind: "machines", state: null }],
  [STORAGE, { kind: "storage" }],
  ["skills", { kind: "skills" }],
  [`${ACTIVITY}/record`, { kind: "activity", show: "all" }],
]);

const isUnder = (path: string, page: string, below: string) =>
  path === page || path.startsWith(below);

const parsePath = (path: string) => {
  if (isUnder(path, ACTIVITY, `${ACTIVITY}?`)) {
    return activityOf(path.slice(ACTIVITY.length));
  }

  if (isUnder(path, AGENTS, `${AGENTS}?`)) {
    return agentsOf(path.slice(AGENTS.length));
  }

  if (isUnder(path, BACKUP_SETUP, `${BACKUP_SETUP}?`)) {
    return backupSetupOf(path.slice(BACKUP_SETUP.length));
  }

  if (isUnder(path, COPY, `${COPY}?`)) {
    return formerCopyOf(path.slice(COPY.length));
  }

  if (isUnder(path, MARKETPLACE, MARKET_PART)) {
    return marketplaceOf(path.slice(MARKET_PART.length));
  }

  if (isUnder(path, FORMER_MARKETPLACE, FORMER_PART)) {
    return formerIntegrationOf(path.slice(FORMER_PART.length));
  }

  if (isUnder(path, PROVISION, PROVISION_WAY)) {
    return newMachineOf(path.slice(PROVISION_WAY.length));
  }

  if (isUnder(path, PROJECTS, PROJECT)) {
    return projectOf(path.slice(PROJECT.length));
  }

  if (isUnder(path, DATABASES, DATABASE)) {
    return databaseOf(path.slice(DATABASE.length));
  }

  if (isUnder(path, DOTFILES, FORMER_DOTFILES)) {
    return formerDotfilesOf(path.slice(FORMER_DOTFILES.length));
  }

  if (isUnder(path, SETUPS, SETUP)) {
    return setupsOf(path.slice(SETUP.length));
  }

  if (path.startsWith(PROJECTS_STATE)) {
    return projectsOf(path.slice(PROJECTS.length));
  }

  if (isUnder(path, RELEASES, `${RELEASES}?`)) {
    return releasesOf(path.slice(RELEASES.length));
  }

  if (isUnder(path, SETTINGS, SETTINGS_PART)) {
    return settingsOf(path.slice(SETTINGS_PART.length));
  }

  if (isUnder(path, TOPOLOGY, TOPOLOGY_PICK)) {
    return topologyOf(path.slice(TOPOLOGY_PICK.length));
  }

  if (/^skills(?:[/?]|$)/u.test(path)) {
    const [at = "", ask = ""] = path.slice("skills".length).split("?");
    const params = new URLSearchParams(ask);
    return { kind: "skills", name: namedBy(decoded(at.replace(/^\//u, ""))) || undefined, on: params.get("on") ?? undefined, show: params.get("show") ?? undefined } as Route;
  }

  const page = PLAIN.get(path);

  if (page !== undefined) {
    return page;
  }

  if (path.startsWith(STATE)) {
    return {
      kind: "machines",
      state: stateOf(path.slice(STATE.length)),
    } satisfies Route;
  }

  return path.startsWith(MACHINE)
    ? machineOf(path.slice(MACHINE.length))
    : OVERVIEW;
};

export const parseRoute = (hash: string) =>
  parsePath(hash.replace(/^#\/?/u, ""));

const agentsPath = ({
  at,
  machine,
  status,
}: Extract<Route, { kind: "agents" }>) => {
  const params = new URLSearchParams();

  if (at !== undefined) {
    params.set("at", at);
  }

  if (machine !== null) {
    params.set("machine", machine);
  }

  if (status !== undefined) {
    params.set("status", status);
  }

  const query = params.toString();

  return query === "" ? AGENTS : `${AGENTS}?${query}`;
};

const backupSetupPath = ({
  machine,
}: Extract<Route, { kind: "backup-setup" }>) =>
  machine === undefined
    ? BACKUP_SETUP
    : `${BACKUP_SETUP}?${new URLSearchParams({ machine }).toString()}`;

const setupFormPath = ({
  machines = [],
}: Extract<Route, { kind: "setup-form" }>) => {
  const form = `${SETUP}${PROVISION}`;
  const params = new URLSearchParams(machines.map((name) => ["machine", name]));

  return params.size === 0 ? form : `${form}?${params.toString()}`;
};

const setupPath = ({
  id,
  machine,
  part,
}: Extract<Route, { kind: "setup" }>) => {
  const page = [`${SETUP}${encodeURIComponent(id)}`, part]
    .filter((each) => each !== undefined)
    .join("/");

  return machine === undefined
    ? page
    : `${page}?${new URLSearchParams({ machine }).toString()}`;
};

const marketplacePath = ({
  entry,
  show,
}: Extract<Route, { kind: "marketplace" }>) => {
  const part = entry ?? show;

  return part === undefined ? MARKETPLACE : `${MARKET_PART}${part}`;
};

const databaseFormPath = ({
  machine,
  project,
  restore,
}: Extract<Route, { kind: "database-form" }>) => {
  const params = new URLSearchParams();

  if (machine !== undefined) {
    params.set("machine", machine);

    if (project !== undefined) {
      params.set("project", project);
    }
  }

  if (restore !== undefined) {
    const { dump, from, name, version, without } = restore;
    const said = { dump, name, version, without: without?.join(",") };
    params.set("from", from);

    for (const [key, value] of Object.entries(said)) {
      if (value !== undefined && value !== "") {
        params.set(key, value);
      }
    }
  }

  const form = `${DATABASE}${PROVISION}`;

  return params.size === 0 ? form : `${form}?${params.toString()}`;
};

const dotfilesPath = ({
  file,
  part,
  set,
  since,
  version,
}: Extract<Route, { kind: "dotfiles" }>) => {
  if (set === undefined) {
    return DOTFILES;
  }

  const params = new URLSearchParams();

  for (const [key, value] of Object.entries({ file, since, version })) {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  }

  const page = [`${SETUP}${encodeURIComponent(set)}/${FILES}`, part]
    .filter((each) => each !== undefined)
    .join("/");

  return params.size === 0 ? page : `${page}?${params.toString()}`;
};

const projectPath = ({ machine, name }: { machine: string; name: string }) =>
  `${PROJECT}${encodeURIComponent(machine)}/${encodeURIComponent(name)}`;

const projectFormPath = ({
  machine,
  of,
}: Extract<Route, { kind: "project-form" }>) => {
  if (of !== null) {
    return `${projectPath(of)}/${CHANGE}`;
  }

  return machine === undefined
    ? `${PROJECT}${PROVISION}`
    : `${PROJECT}${PROVISION}?${new URLSearchParams({ machine }).toString()}`;
};

const tabPath = (
  tab: DatabaseTab | MachineTab | ProjectTab,
  picked: Readonly<
    Partial<Record<typeof tab, Record<string, string | undefined>>>
  >
) => {
  if (tab === "overview") {
    return "";
  }

  const named = Object.entries(picked[tab] ?? {}).flatMap(([key, value]) =>
    value === undefined || value === "" ? [] : [[key, value]]
  );

  return named.length === 0
    ? `/${tab}`
    : `/${tab}?${new URLSearchParams(named).toString()}`;
};

const PLAIN_PATH = {
  backups: BACKUPS,
  domains: "domains",
  look: "look",
  overview: "",
  storage: STORAGE,
} satisfies Partial<Record<Route["kind"], string>>;

const topologyPath = ({ pick }: Extract<Route, { kind: "topology" }>) => {
  if (pick === undefined) {
    return TOPOLOGY;
  }

  if (!("machine" in pick)) {
    return `${TOPOLOGY_PICK}${pick.kind}`;
  }

  const { kind, machine, name } = pick;
  const parts = kind === "machine" ? [kind, machine] : [kind, machine, name];

  return `${TOPOLOGY_PICK}${parts.map(encodeURIComponent).join("/")}`;
};

const isPlain = (
  route: Route
): route is Extract<Route, { kind: keyof typeof PLAIN_PATH }> =>
  Object.hasOwn(PLAIN_PATH, route.kind);

const statePath = (page: string, state: string | undefined) =>
  state === undefined
    ? page
    : `${page}?${new URLSearchParams({ state }).toString()}`;

const settingsPath = ({ section }: Extract<Route, { kind: "settings" }>) =>
  section === "profile" ? SETTINGS : `${SETTINGS_PART}${section}`;

const databasesPath = (route: DatabasesRoute) => {
  if (route.kind === "databases") {
    return DATABASES;
  }

  return route.kind === "database"
    ? `${DATABASE}${encodeURIComponent(route.machine)}/${encodeURIComponent(route.name)}${tabPath(route.tab, {})}`
    : databaseFormPath(route);
};

const setupsPath = (route: SetupsRoute) => {
  switch (route.kind) {
    case "dotfiles": {
      return dotfilesPath(route);
    }

    case "setup": {
      return setupPath(route);
    }

    case "setup-form": {
      return setupFormPath(route);
    }

    case "setups": {
      return SETUPS;
    }

    default: {
      return route satisfies never;
    }
  }
};

const pathOf = (route: Route) => {
  if (isSetups(route)) {
    return setupsPath(route);
  }

  if (isDatabases(route)) {
    return databasesPath(route);
  }

  if (isPlain(route)) {
    return PLAIN_PATH[route.kind];
  }

  switch (route.kind) {
    case "activity": {
      return route.show === "all"
        ? ACTIVITY
        : `${ACTIVITY}?${new URLSearchParams({ show: route.show }).toString()}`;
    }

    case "agents": {
      return agentsPath(route);
    }

    case "backup-setup": {
      return backupSetupPath(route);
    }

    case "machine": {
      return `${MACHINE}${encodeURIComponent(route.name)}${tabPath(route.tab, { logs: { unit: route.unit }, users: { user: route.user } })}`;
    }

    case "machines": {
      return route.state === null ? MACHINES : `${STATE}${route.state}`;
    }

    case "marketplace": {
      return marketplacePath(route);
    }

    case "project": {
      return `${projectPath(route)}${tabPath(route.tab, { logs: { release: route.release } })}`;
    }

    case "projects": {
      return statePath(PROJECTS, route.state);
    }

    case "provision": {
      return [PROVISION, route.way, route.box]
        .filter((part) => part !== undefined)
        .join("/");
    }

    case "releases": {
      return statePath(RELEASES, route.state);
    }

    case "settings": {
      return settingsPath(route);
    }

    case "project-form": {
      return projectFormPath(route);
    }

    case "skills": {
      const { name, on, show } = route as { name?: string; on?: string; show?: string };
      const ask = new URLSearchParams(Object.entries({ on, show }).filter((each): each is [string, string] => each[1] !== undefined)).toString();
      return `skills${name === undefined ? "" : `/${tokenOf(name)}`}${ask === "" ? "" : `?${ask}`}`;
    }

    case "topology": {
      return topologyPath(route);
    }

    default: {
      return route satisfies never;
    }
  }
};

export const hrefOf = (route: Route) => `#/${pathOf(route)}`;

/** Where the map goes to pick `thing`. */
export const pickHref = (thing: Thing) =>
  hrefOf({ kind: "topology", pick: nameOf(thing) });

/** Where the map goes to pick a way in, or what else stands outside every machine. */
export const wayHref = (way: Outside | WayIn) =>
  hrefOf({ kind: "topology", pick: { kind: way } });

/** Whether a page has actions of its own in the top bar, which on a phone take the place of New. */
export const hasActions = ({ kind }: Route) =>
  kind === "machine" || kind === "project";

const TAB_KEYS = {
  ArrowLeft: (index: number, count: number) => (index - 1 + count) % count,
  ArrowRight: (index: number, count: number) => (index + 1) % count,
  End: (_: number, count: number) => count - 1,
  Home: () => 0,
} satisfies Record<string, (index: number, count: number) => number>;

const isTabKey = (key: string): key is keyof typeof TAB_KEYS =>
  Object.hasOwn(TAB_KEYS, key);

/**
 * The one of `tabs` a key moves to from `tab`, or null for a key that does not move. Left and Right
 * wrap around, and Home and End go to the first and the last tab.
 */
export const tabAfter = <Tab extends string>(
  key: string,
  tab: NoInfer<Tab>,
  tabs: readonly Tab[]
) =>
  isTabKey(key)
    ? (tabs[TAB_KEYS[key](tabs.indexOf(tab), tabs.length)] ?? null)
    : null;

type Change = "hashchange" | "popstate";

interface Place {
  addEventListener: (type: Change, listener: () => void) => void;
  location: { hash: string; replace: (url: string) => void };
  removeEventListener: (type: Change, listener: () => void) => void;
}

const CHANGES = ["popstate", "hashchange"] as const;

/**
 * The page's address as a store React can follow. `navigate` adds a history entry, or with
 * `replace` takes the place of the current one; either way subscribers hear the change. `tidy`
 * replaces an address that names the machine, the project or the database the page shows some other way, such as a
 * tab the page does not know, with its own. `getOutside` is where Settings was opened from, which its
 * way back leads to. What `stay` gives says later whether the person never left the address they
 * were at, also where they came back to it.
 */
export const createRouter = (place: () => Place) => {
  let hash: string | null = null;
  let route: Route = OVERVIEW;
  let outside: Route = OVERVIEW;
  let visits = 0;

  const getRoute = () => {
    const next = place().location.hash;

    if (next !== hash) {
      hash = next;
      route = parseRoute(next);
      visits += 1;
    }

    if (route.kind !== "settings") {
      outside = route;
    }

    return route;
  };

  const navigate = (to: Route, { replace = false } = {}) => {
    const { location } = place();

    if (replace) {
      location.replace(hrefOf(to));
    } else {
      location.hash = hrefOf(to);
    }
  };

  const stay = () => {
    getRoute();

    const visit = visits;

    return () => {
      getRoute();

      return visits === visit;
    };
  };

  return {
    getRoute,
    navigate,
    stay,
    getOutside: () => outside,
    getServerRoute: () => OVERVIEW,
    subscribe: (listener: () => void) => {
      for (const change of CHANGES) {
        place().addEventListener(change, listener);
      }

      return () => {
        for (const change of CHANGES) {
          place().removeEventListener(change, listener);
        }
      };
    },
    tidy: (shown: Route) => {
      if (
        ["database", "machine", "project"].includes(shown.kind) &&
        place().location.hash !== hrefOf(shown)
      ) {
        navigate(shown, { replace: true });
      }
    },
  };
};

export const router = createRouter(() => window);

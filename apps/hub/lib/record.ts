import { z } from "zod";

import { picksText } from "@/lib/activity";
import { listed } from "@/lib/count";
import { databasesOn } from "@/lib/databases";
import { roomText } from "@/lib/disk-size";
import { countWords } from "@/lib/host";
import { machineNamed, span } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { isProject } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";
import type { SignInFailure } from "@/lib/sign-in-ask";
import { upper, wentName } from "@/lib/storage-brief";

const OUTCOMES = [
  "done",
  "started",
  "under-way",
  "refused",
  "failed",
  "unknown",
] as const;

export type Outcome = (typeof OUTCOMES)[number];

const changeSchema = z.object({
  about: z.record(z.string(), z.string()),
  action: z.string(),
  at: z.string(),
  by: z.discriminatedUnion("kind", [
    z.object({ id: z.string(), kind: z.literal("person"), login: z.string() }),
    z.object({
      id: z.string().optional(),
      kind: z.literal("agent"),
      name: z.string().optional(),
    }),
  ]),
  id: z.number(),
  machine: z.string().nullable(),
  outcome: z.enum(OUTCOMES).catch("unknown"),
});

/** A page of the record, as `GET /api/record` answers it. */
export const recordSchema = z.object({
  next: z.number().nullable(),
  rows: z.array(changeSchema),
});

export type Change = z.infer<typeof changeSchema>;

export const OUTCOME_LABEL = {
  done: "Done",
  failed: "Failed",
  refused: "Refused",
  started: "Started",
  "under-way": "On its way",
  unknown: "Not known",
} satisfies Record<Outcome, string>;

type About = Change["about"];

const ROLE = new Map([
  ["member", "a member"],
  ["owner", "an owner"],
  ["viewer", "a viewer"],
]);

const roleIn = ({ role = "" }: About) => ROLE.get(role) ?? (role || "someone");

const DATABASE = new Map<string, (about: Required<About>) => string>([
  ["connect", ({ database, project }) => `Connect ${project} to ${database}`],
  [
    "disconnect",
    ({ database, project }) => `Disconnect ${project} from ${database}`,
  ],
  ["dump", ({ database }) => `Back up database ${database}`],
  ["make", ({ database }) => `Make database ${database}`],
  [
    "restore",
    ({ database, from }) => `Restore a backup of ${from} as ${database}`,
  ],
  ["update", ({ database }) => `Update database ${database}`],
]);

const onDatabase = ({ act = "", database, from, project }: About) =>
  DATABASE.get(act)?.({
    database: database ?? "one with no name",
    from: from ?? "a database",
    project: project ?? "a project",
  }) ?? `Change database ${database ?? "with no name"}`;

const MEMORY = new Map([
  ["restore", "Restore agent memory"],
  ["run", "Back up agent memory"],
  ["turn-off", "Turn off the backups of agent memory"],
  ["turn-on", "Turn on the backups of agent memory"],
]);

const projectIn = ({ project }: About) => project ?? "a project";

const personIn = ({ person }: About) => person ?? "someone";

const inviteIn = ({ invite }: About) => invite ?? "someone";

const allowedIn = ({ allowed }: About) => {
  if (allowed === undefined) {
    return "someone";
  }

  return allowed.includes(".") && !allowed.includes("@")
    ? `everyone at ${allowed}`
    : allowed;
};

const agentIn = ({ agent }: About) => agent ?? "an agent";

const placeIn = ({ place }: About) => place ?? "a place";

const dotfilesIn = ({ dotfiles, version }: About) => {
  const named = `dotfiles ${dotfiles ?? "with no name"}`;

  return version === undefined ? named : `version ${version} of ${named}`;
};

const cutList = (list: string) =>
  listed(list.replace(/,\+(?<more>\d+)$/u, ",$<more> more").split(","));

const setupIn = ({ setup }: About) => `setup ${setup ?? "with no name"}`;

const WHAT = new Map<string, (about: About) => string>([
  [
    "accept-request",
    (about) => `Let ${personIn(about)} join as ${roleIn(about)}`,
  ],
  ["add-agent-token", (about) => `Make a token for ${agentIn(about)}`],
  [
    "add-allowed",
    (about) => `Put ${allowedIn(about)} on the allow list as ${roleIn(about)}`,
  ],
  ["add-dotfiles", (about) => `Make ${dotfilesIn(about)}`],
  ["add-invite", (about) => `Invite ${inviteIn(about)} as ${roleIn(about)}`],
  ["add-notice-place", (about) => `Send notices to ${placeIn(about)}`],
  ["add-setup", (about) => `Make ${setupIn(about)}`],
  ["add-person", (about) => `Let ${personIn(about)} in as ${roleIn(about)}`],
  ["apply", () => "Change agents, apps, tools and skills"],
  [
    "aside",
    ({ act }) => (act === "back" ? "Put a skill back" : "Take a skill off"),
  ],
  ["ask-to-join", () => "Ask to join"],
  ["backup-database", onDatabase],
  [
    "backup-memory",
    ({ act = "" }) => MEMORY.get(act) ?? "Change the backups of agent memory",
  ],
  ["backup-project", (about) => `Back up ${projectIn(about)}`],
  ["cancel-wait", (about) => `Take back a press for ${setupIn(about)}`],
  [
    "change-agent-token",
    (about) => `Change what ${agentIn(about)} reads and deploys`,
  ],
  [
    "change-door",
    ({ door }) =>
      door === "requests"
        ? "Take requests to join"
        : "Take no more requests to join",
  ],
  ["change-notice-place", (about) => `Change the notices of ${placeIn(about)}`],
  ["change-setup", (about) => `Change ${setupIn(about)}`],
  ["change-role", (about) => `Make ${personIn(about)} ${roleIn(about)}`],
  [
    "code-for-dotfiles",
    (about) => `Make a one-time code for ${dotfilesIn(about)}`,
  ],
  [
    "come-in",
    (about) =>
      `Come in as ${roleIn(about)}, with ${allowedIn(about)} on the allow list`,
  ],
  ["clean", () => "Clear space"],
  ["connect-cloudflare", () => "Connect Cloudflare"],
  ["copy", () => "Add what another machine has"],
  ["database", onDatabase],
  [
    "deploy",
    (about) =>
      about.release === undefined
        ? `Deploy ${projectIn(about)}`
        : `Roll ${projectIn(about)} back to release ${about.release}`,
  ],
  ["disconnect-cloudflare", () => "Disconnect Cloudflare"],
  ["enroll", () => "Make a one-time code for it to join"],
  ["forget", () => "Remove the machine from the hub"],
  [
    "give",
    (about) =>
      `Give ${about.machines === undefined ? "machines" : cutList(about.machines)} what ${setupIn(about)} has`,
  ],
  ["given", (about) => `Get what waited in ${setupIn(about)}`],
  [
    "go-out",
    (about) => `Lose the way in by ${allowedIn(about)} on the allow list`,
  ],
  ["install", ({ name }) => `Install devbox on ${name ?? "another machine"}`],
  ["leave", () => "Leave the hub"],
  [
    "link",
    ({ act }) =>
      act === "unlink"
        ? "Take back linked skills"
        : "Link skills for more accounts",
  ],
  ["pair", () => "Pair a device with T3 Code"],
  ["project", (about) => `Save the settings of ${projectIn(about)}`],
  [
    "project-secret",
    (about) =>
      about.act === "remove"
        ? `Remove ${about.name ?? "a secret"} from ${projectIn(about)}`
        : `Set ${about.name ?? "a secret"} of ${projectIn(about)}`,
  ],
  ["reboot", () => "Reboot"],
  ["refuse-request", (about) => `Say no to ${personIn(about)}`],
  ["remove-agent-token", (about) => `Remove the token of ${agentIn(about)}`],
  ["remove-allowed", (about) => `Take ${allowedIn(about)} off the allow list`],
  [
    "remove-database",
    ({ database }) => `Remove database ${database ?? "with no name"}`,
  ],
  ["remove-dotfiles", (about) => `Remove ${dotfilesIn(about)}`],
  ["remove-invite", (about) => `Withdraw the invite for ${inviteIn(about)}`],
  ["remove-notice-place", (about) => `Stop notices to ${placeIn(about)}`],
  ["remove-person", (about) => `Remove ${personIn(about)} from the hub`],
  [
    "remove-project",
    ({ project }) => `Remove project ${project ?? "with no name"}`,
  ],
  ["remove-setup", (about) => `Stop sharing ${setupIn(about)}`],
  ["replace-agent-token", (about) => `Replace the token of ${agentIn(about)}`],
  ["restart-unit", ({ unit }) => `Restart ${unit ?? "a service"}`],
  ["save-dotfiles", (about) => `Save ${dotfilesIn(about)}`],
  ["sign-in", ({ account }) => `Sign in to ${account ?? "an agent account"}`],
  ["take-down", () => "Take its tunnel down"],
  [
    "take-dotfiles",
    (about) => `Give ${dotfilesIn(about)} to ${about.on ?? "a machine"}`,
  ],
  [
    "take-invite",
    (about) => `Take the invite for ${inviteIn(about)}, as ${roleIn(about)}`,
  ],
  ["test-notice-place", (about) => `Send a test to ${placeIn(about)}`],
  ["tunnel", () => "Publish T3 Code on the internet"],
  ["untunnel", () => "Take T3 Code off the internet"],
  ["update", () => "Update devbox"],
  ["updates", () => "Install system updates"],
]);

/** What `action` asks for, as an order, or null for one this page does not know. */
export const titleOfAction = (action: string, about: About) =>
  WHAT.get(action)?.(about) ?? null;

/**
 * What was asked for, as an order, since not all of it was done. An action this page does not know,
 * from a newer hub, is quoted as it came.
 */
export const changeTitle = ({ about, action }: Change) =>
  titleOfAction(action, about) ?? `Asked for “${action}”`;

const idsIn = (list = "none") =>
  list === "none" || list === "" ? [] : list.split(",");

const deploysText = (list: string) => {
  const deploys = idsIn(list).map((each) => {
    const [machine = "", project = ""] = each.split("/");

    return `${project} on ${machine}`;
  });

  return `May deploy ${deploys.length === 0 ? "nothing" : listed(deploys)}`;
};

const machinesText = (list: string) =>
  `Reads ${list === "all" ? "all machines" : listed(list.split(","))}`;

const daysText = (days: string) =>
  days === "none" ? "No end date" : `Ends after ${days} days`;

const tokenText = ({ days, deploys, machines }: About) =>
  [
    machines === undefined ? null : machinesText(machines),
    deploys === undefined ? null : deploysText(deploys),
    days === undefined ? null : daysText(days),
  ]
    .filter((part) => part !== null)
    .join(". ");

const SETUP_WORDS = [
  ["name", "Now called"],
  ["added", "Adds"],
  ["dropped", "Takes out"],
  ["kept", "Kept for one machine:"],
  ["joined", "Shared by"],
  ["left", "No longer shared by"],
] as const;

const givenText = ({ things = "", waited }: About) =>
  waited === undefined
    ? cutList(things)
    : `${cutList(things)}. ${span(countIn(waited))} after the press`;

const setupText = (about: About) => {
  const parts = SETUP_WORDS.flatMap(([key, words]) => {
    const said = about[key];

    return said === undefined ? [] : [`${words} ${cutList(said)}`];
  });

  return parts.length === 0 ? null : parts.join(". ");
};

const copiedText = (lists: Parameters<typeof picksText>[0], count: number) => {
  const accounts = countWords(count, "agent account");

  return Object.values(lists).every((ids) => ids.length === 0)
    ? accounts
    : `${picksText(lists)} · ${accounts}`;
};

const NOT_SIGNED_IN = new Map<string, string>([
  ["ended", "The agent stopped before anybody was signed in"],
  ["late", "Nobody finished it in time"],
  ["no-agent", "The agent is not installed there"],
  ["no-link", "The agent gave no link in time"],
  ["old-agent", "The agent there is too old for it"],
  ["stopped", "Taken back"],
  ["wrong-code", "The agent did not take the code"],
  ["wrong-link", "The agent’s link led somewhere else"],
] satisfies [SignInFailure, string][]);

const countIn = (text = "") => (/^\d{1,15}$/u.test(text) ? Number(text) : 0);

const clearedText = ({ back, stayed, went = "" }: About) => {
  if (back === undefined) {
    return null;
  }

  const kinds = went.split(",").flatMap((each) => {
    const [kind = "", count] = each.split(":");

    return countIn(count) === 0 ? [] : [wentName(kind, countIn(count))];
  });

  const came = roomText(countIn(back));
  const left = countIn(stayed);

  const gone =
    kinds.length === 0
      ? "Nothing went."
      : `${upper(came)} came back from ${listed(kinds)}.`;

  return left === 0 ? gone : `${gone} ${left} stayed.`;
};

const linkedText = ({ accounts, act, skills }: About) => {
  if (skills === undefined) {
    return null;
  }

  const count = countIn(skills);
  const done = countWords(count, "skill");
  const whose = countWords(countIn(accounts), "account");

  if (count === 0) {
    return "Nothing changed.";
  }

  return act === "unlink"
    ? `Took back ${done} from ${whose}.`
    : `Linked ${done} for ${whose}.`;
};

/** What a change was for beyond its title, or how it ended, or null when the title says it all. */
export const changeDetail = ({ about, action }: Change) => {
  if (action === "sign-in") {
    return NOT_SIGNED_IN.get(about.why ?? "") ?? null;
  }

  if (action === "clean") {
    return clearedText(about);
  }

  if (action === "link") {
    return linkedText(about);
  }

  if (action === "apply" || action === "copy") {
    const lists = {
      agents: idsIn(about.agents),
      apps: idsIn(about.apps),
      skills: idsIn(about.skills),
      tools: idsIn(about.tools),
    };

    return about.accounts === undefined
      ? picksText(lists)
      : copiedText(lists, idsIn(about.accounts).length);
  }

  if (about.deploys !== undefined || about.days !== undefined) {
    return tokenText(about);
  }

  if (about.things !== undefined) {
    return givenText(about);
  }

  if (about.setup !== undefined) {
    return setupText(about);
  }

  if (about.kinds !== undefined) {
    return `About ${listed(about.kinds.split(","))}`;
  }

  const backup = about.dump ?? about.snapshot;

  return backup === undefined ? null : `Backup ${backup}`;
};

/** An agent has no name in a row from before each had a token of its own. */
export const askerName = ({ by }: Change) => {
  if (by.kind === "agent") {
    return by.name ?? "An agent";
  }

  return by.login === "" ? `Account ${by.id}` : by.login;
};

export interface Known {
  readonly machines: readonly Machine[];
  readonly projects: readonly Project[];
}

const PEOPLE_PAGE = { kind: "settings", section: "people" } as const;

const CLOUDFLARE_PAGE = { entry: "cloudflare", kind: "marketplace" } as const;

const NOTICES_PAGE = { kind: "marketplace", show: "notices" } as const;

const DOTFILES_PAGE = { kind: "dotfiles" } as const;

const SETUPS_PAGE = { kind: "setups" } as const;

const HUB_PAGES = new Map<string, Route>([
  ["accept-request", PEOPLE_PAGE],
  ["add-agent-token", { kind: "settings", section: "agents" }],
  ["add-allowed", PEOPLE_PAGE],
  ["add-dotfiles", DOTFILES_PAGE],
  ["add-invite", PEOPLE_PAGE],
  ["add-notice-place", NOTICES_PAGE],
  ["add-person", PEOPLE_PAGE],
  ["add-setup", SETUPS_PAGE],
  ["ask-to-join", PEOPLE_PAGE],
  ["cancel-wait", SETUPS_PAGE],
  ["change-agent-token", { kind: "settings", section: "agents" }],
  ["change-notice-place", NOTICES_PAGE],
  ["change-door", PEOPLE_PAGE],
  ["change-role", PEOPLE_PAGE],
  ["change-setup", SETUPS_PAGE],
  ["code-for-dotfiles", DOTFILES_PAGE],
  ["come-in", PEOPLE_PAGE],
  ["connect-cloudflare", CLOUDFLARE_PAGE],
  ["disconnect-cloudflare", CLOUDFLARE_PAGE],
  ["give", SETUPS_PAGE],
  ["go-out", PEOPLE_PAGE],
  ["refuse-request", PEOPLE_PAGE],
  ["remove-agent-token", { kind: "settings", section: "agents" }],
  ["remove-allowed", PEOPLE_PAGE],
  ["remove-dotfiles", DOTFILES_PAGE],
  ["remove-invite", PEOPLE_PAGE],
  ["remove-notice-place", NOTICES_PAGE],
  ["remove-person", PEOPLE_PAGE],
  ["remove-setup", SETUPS_PAGE],
  ["replace-agent-token", { kind: "settings", section: "agents" }],
  ["save-dotfiles", DOTFILES_PAGE],
  ["take-dotfiles", DOTFILES_PAGE],
  ["take-invite", PEOPLE_PAGE],
  ["test-notice-place", NOTICES_PAGE],
]);

const RUNS: ReadonlySet<string> = new Set([
  "apply",
  "clean",
  "copy",
  "install",
  "tunnel",
  "untunnel",
  "update",
]);

/** Whether a machine sets itself up, or another one, for `action`, and says how that went. */
export const isRunAction = (action: string) => RUNS.has(action);

const onMachine = (
  { about, action }: Change,
  machine: Machine,
  projects: readonly Project[]
) => {
  const { name } = machine;

  const database = databasesOn(machine)?.find(
    (each) => each.name === about.database
  );

  if (database !== undefined) {
    return {
      kind: "database",
      machine: name,
      name: database.name,
      tab: "overview",
    } satisfies Route;
  }

  const project = projects.find((each) =>
    isProject(each, { machine: name, name: about.project ?? "" })
  );

  if (project !== undefined) {
    return {
      kind: "project",
      machine: name,
      name: project.name,
      tab: action === "deploy" ? "releases" : "overview",
    } satisfies Route;
  }

  if (action === "backup-memory") {
    return { kind: "backups" } satisfies Route;
  }

  if (action === "sign-in") {
    return { kind: "agents", machine: name } satisfies Route;
  }

  return isRunAction(action)
    ? ({ name, kind: "machine", tab: "activity" } satisfies Route)
    : null;
};

/** Where to see what a change was for, or null when it is gone or has no page. */
export const changeRoute = (change: Change, { machines, projects }: Known) => {
  const machine =
    change.machine === null ? null : machineNamed(machines, change.machine);

  return machine === null
    ? (HUB_PAGES.get(change.action) ?? null)
    : onMachine(change, machine, projects);
};

export const changeCount = (count: number) =>
  `${count} ${count === 1 ? "change" : "changes"}`;

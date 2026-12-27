import { z } from "zod";

import { inDays, picksText } from "@/lib/activity";
import { databasesOn } from "@/lib/databases";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { isProject } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";

const OUTCOMES = ["done", "started", "refused", "failed", "unknown"] as const;

/** How a change ended, as far as the hub knows. */
export type Outcome = (typeof OUTCOMES)[number];

const changeSchema = z.object({
  about: z.record(z.string(), z.string()),
  action: z.string(),
  at: z.string(),
  by: z.discriminatedUnion("kind", [
    z.object({ id: z.string(), kind: z.literal("person"), login: z.string() }),
    z.object({ kind: z.literal("agent") }),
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

/** One change someone asked the hub for. */
export type Change = z.infer<typeof changeSchema>;

/** What each way a change can end is called. */
export const OUTCOME_LABEL = {
  done: "Done",
  failed: "Failed",
  refused: "Refused",
  started: "Started",
  unknown: "Not known",
} satisfies Record<Outcome, string>;

/** The columns of the record's table. */
export const RECORD_HEADS = [
  "When",
  "Who",
  "What",
  "Machine",
  "Outcome",
] as const;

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

const projectIn = ({ project }: About) => project ?? "a project";

const personIn = ({ person }: About) => person ?? "someone";

const WHAT = new Map<string, (about: About) => string>([
  ["add-person", (about) => `Let ${personIn(about)} in as ${roleIn(about)}`],
  ["apply", () => "Change agents, apps, tools and skills"],
  ["backup-database", onDatabase],
  ["backup-project", (about) => `Back up ${projectIn(about)}`],
  ["change-role", (about) => `Make ${personIn(about)} ${roleIn(about)}`],
  ["connect-cloudflare", () => "Connect Cloudflare"],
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
  ["install", ({ name }) => `Install devbox on ${name ?? "another machine"}`],
  ["leave", () => "Leave the hub"],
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
  [
    "remove-database",
    ({ database }) => `Remove database ${database ?? "with no name"}`,
  ],
  ["remove-person", (about) => `Remove ${personIn(about)} from the hub`],
  [
    "remove-project",
    ({ project }) => `Remove project ${project ?? "with no name"}`,
  ],
  ["restart-unit", ({ unit }) => `Restart ${unit ?? "a service"}`],
  ["take-down", () => "Take its tunnel down"],
  ["tunnel", () => "Publish T3 Code on the internet"],
  ["untunnel", () => "Take T3 Code off the internet"],
  ["update", () => "Update devbox"],
  ["updates", () => "Install system updates"],
]);

/**
 * What was asked for, as an order, since not all of it was done. An action this page does not know,
 * from a newer hub, is quoted as it came.
 */
export const changeTitle = ({ about, action }: Change) =>
  WHAT.get(action)?.(about) ?? `Asked for “${action}”`;

const idsIn = (list = "none") =>
  list === "none" || list === "" ? [] : list.split(",");

/** What a change was for beyond its title, or null when the title says it all. */
export const changeDetail = ({ about, action }: Change) => {
  if (action === "apply") {
    return picksText({
      agents: idsIn(about.agents),
      apps: idsIn(about.apps),
      skills: idsIn(about.skills),
      tools: idsIn(about.tools),
    });
  }

  return about.dump === undefined ? null : `Backup ${about.dump}`;
};

/** Who asked, by their GitHub login, or by the id of an account the hub has no login of. */
export const askerName = ({ by }: Change) => {
  if (by.kind === "agent") {
    return "An agent";
  }

  return by.login === "" ? `Account ${by.id}` : by.login;
};

/** What the hub knows now, which says whether what a change was for is still there. */
export interface Known {
  readonly machines: readonly Machine[];
  readonly projects: readonly Project[];
}

const HUB_PAGES = new Map<string, Route>([
  ["add-person", { kind: "settings", section: "people" }],
  ["change-role", { kind: "settings", section: "people" }],
  ["connect-cloudflare", { integration: "cloudflare", kind: "integrations" }],
  [
    "disconnect-cloudflare",
    { integration: "cloudflare", kind: "integrations" },
  ],
  ["remove-person", { kind: "settings", section: "people" }],
]);

const RUNS: ReadonlySet<string> = new Set([
  "apply",
  "install",
  "tunnel",
  "untunnel",
  "update",
]);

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

  return RUNS.has(action)
    ? ({ name, kind: "machine", tab: "activity" } satisfies Route)
    : null;
};

/**
 * Where to see what a change was for: the project, the database, the machine's runs or the hub's own
 * page. Null for what is not there now, or has no page to show it.
 */
export const changeRoute = (change: Change, { machines, projects }: Known) => {
  const machine =
    change.machine === null ? null : machineNamed(machines, change.machine);

  return machine === null
    ? (HUB_PAGES.get(change.action) ?? null)
    : onMachine(change, machine, projects);
};

/**
 * The changes whose title, detail, asker, machine or outcome holds `query`, whatever its case and the
 * spaces around it. An empty query finds every change.
 */
export const changesFound = (rows: readonly Change[], query: string) => {
  const wanted = query.trim().toLocaleLowerCase("en");

  return rows.filter((change) =>
    [
      changeTitle(change),
      changeDetail(change) ?? "",
      askerName(change),
      change.machine ?? "",
      OUTCOME_LABEL[change.outcome],
    ].some((text) => text.toLocaleLowerCase("en").includes(wanted))
  );
};

/** Changes, newest first, cut into the days they were asked for on. */
export const changeDays = (rows: readonly Change[], now: number) =>
  inDays(rows, ({ at }) => at, now);

/** How many changes, in words, such as `7 changes`. */
export const changeCount = (count: number) =>
  `${count} ${count === 1 ? "change" : "changes"}`;

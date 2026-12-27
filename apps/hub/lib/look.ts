import { keyOf, staleText } from "@/lib/attention";
import type { Item, Severity } from "@/lib/attention";
import { allowedOps } from "@/lib/host";
import {
  ago,
  isTailscaleOnly,
  span,
  workedAt as workedAtOf,
} from "@/lib/machines";
import type { Machine, Snapshot } from "@/lib/machines";
import { actsOn, mendOf } from "@/lib/project-acts";
import type { Mend, ProjectAct, Trouble } from "@/lib/project-acts";
import { isProject, standingOf, visitorsGet, whyText } from "@/lib/projects";
import type { Project, ProjectName, Release } from "@/lib/projects";
import { hrefOf } from "@/lib/route";
import type { ProjectTab } from "@/lib/route";

type Troubles = NonNullable<Snapshot["projectTroubles"]>;

interface ProjectLook {
  readonly at: string | null;
  readonly detail: string;
  readonly kind: "project";
  readonly project: ProjectName;
  readonly sentence: string;
  readonly severity: Severity;
  readonly trouble: Trouble;
}

/** What can be done about a project from the row that says what is wrong with it. */
interface Mending {
  readonly acts: readonly ProjectAct[];
  /** Whether its machine lets this hub change it. */
  readonly canChange: boolean;
  /** The project itself, or null where the page has not read it. */
  readonly known: Project | null;
  /** What mends this trouble best, or null when nothing does now. */
  readonly mend: Mend | null;
}

/** Something that needs a look: an item a machine raises, or a project that stands badly. */
export type Look =
  | {
      readonly at: string | null;
      readonly item: Item;
      readonly kind: "machine";
      readonly machine: Machine;
      readonly severity: Severity;
    }
  | (Mending & ProjectLook);

const sentences = (...said: readonly (string | null)[]) =>
  said.flatMap((each) => (each === null ? [] : [whyText(each)])).join(" ");

const downLook = (project: Project, isRunning: boolean) => {
  const since = project.watch?.up === false ? project.watch.since : null;

  return {
    project,
    at: since,
    detail: sentences(
      isRunning ? (project.watch?.why ?? null) : null,
      visitorsGet(project)
    ),
    kind: "project",
    sentence: isRunning ? "Not answering." : "Not running.",
    severity: "urgent",
    trouble: "down",
  } satisfies ProjectLook;
};

const failedLook = (
  project: Project,
  { askedAt, endedAt, id, step, why }: Release,
  gets: string | null
) =>
  ({
    project,
    at: endedAt ?? askedAt,
    detail: sentences(why, gets),
    kind: "project",
    sentence:
      step === null
        ? `Release ${id} failed.`
        : `Release ${id} failed at ${step}.`,
    severity: "urgent",
    trouble: "failed",
  }) satisfies ProjectLook;

const lockedLook = (project: Project, { askedAt, endedAt }: Release) =>
  ({
    project,
    at: endedAt ?? askedAt,
    detail: "Add its deploy key to the repo, read only.",
    kind: "project",
    sentence: `${project.machine} cannot read its repo yet.`,
    severity: "warning",
    trouble: "locked",
  }) satisfies ProjectLook;

const journalHint = (machine: string) =>
  `Run sudo journalctl -u devboxd on ${machine} to see why.`;

interface FailedBackup {
  readonly at: string | null;
  readonly workedAt: string | null;
}

const backupLook = (
  { machine, name }: ProjectName,
  { at, workedAt }: FailedBackup,
  now: number
) =>
  ({
    at,
    project: { machine, name },
    detail: `${
      workedAt === null
        ? "None has worked yet."
        : `The last one that worked was ${ago(workedAt, now)}.`
    } ${journalHint(machine)}`,
    kind: "project",
    sentence: "Its last backup failed.",
    severity: "warning",
    trouble: "backup",
  }) satisfies ProjectLook;

const staleLook = (
  { machine, name }: ProjectName,
  workedAt: string | null,
  now: number
) =>
  ({
    at: null,
    detail: journalHint(machine),
    kind: "project",
    project: { machine, name },
    sentence: staleText(
      workedAt === null ? null : span(now - Date.parse(workedAt))
    ),
    severity: "warning",
    trouble: "stale",
  }) satisfies ProjectLook;

const outlives = (worked: string | null, workedAt: string | null) =>
  worked === null ||
  (workedAt !== null && Date.parse(worked) <= Date.parse(workedAt));

/**
 * Whether the hub says that no backup of `project` has worked for too long, which only it can tell,
 * and none has worked since it said so.
 */
export const isStale = (
  project: Project,
  troubles: Snapshot["projectTroubles"]
) => {
  const last = project.backup?.last;

  return (
    last !== undefined &&
    last.last !== "failed" &&
    project.data.length > 0 &&
    (troubles?.[project.machine] ?? []).some(
      (each) =>
        each.trouble === "stale" &&
        each.project === project.name &&
        outlives(workedAtOf(last), each.workedAt)
    )
  );
};

const backupLooks = (
  project: Project,
  troubles: Snapshot["projectTroubles"],
  now: number
) => {
  const last = project.backup?.last;

  if (last?.last === "failed" && project.data.length > 0) {
    return [backupLook(project, last, now)];
  }

  return last !== undefined && isStale(project, troubles)
    ? [staleLook(project, workedAtOf(last), now)]
    : [];
};

const standingLooks = (project: Project) => {
  const standing = standingOf(project);

  switch (standing.kind) {
    case "down":
    case "silent": {
      const last = project.releases.at(0);

      return [
        downLook(project, standing.kind === "silent"),
        ...(last?.outcome === "failed"
          ? [failedLook(project, last, null)]
          : []),
      ];
    }

    case "failed": {
      return [failedLook(project, standing.release, visitorsGet(project))];
    }

    case "locked": {
      return [lockedLook(project, standing.release)];
    }

    case "deploying":
    case "live":
    case "none": {
      return [];
    }

    default: {
      return standing satisfies never;
    }
  }
};

const projectLooks = (
  project: Project,
  troubles: Snapshot["projectTroubles"],
  now: number
) =>
  project.online
    ? [...standingLooks(project), ...backupLooks(project, troubles, now)]
    : [];

/** Whether Needs a look lists anything about `project`. */
export const needsALook = (
  project: Project,
  troubles: Snapshot["projectTroubles"]
) => projectLooks(project, troubles, 0).length > 0;

interface Heard {
  readonly items: readonly Item[];
  readonly machines: readonly Machine[];
  readonly now: number;
  readonly projects: readonly Project[];
  readonly troubles?: Snapshot["projectTroubles"];
}

const troubleLook = (
  machine: string,
  trouble: Troubles[string][number],
  now: number
) => {
  const project = { machine, name: trouble.project };

  switch (trouble.trouble) {
    case "backup": {
      return backupLook(project, trouble, now);
    }

    case "down": {
      return {
        project,
        at: trouble.since,
        detail: sentences(trouble.why, "Visitors may get an error"),
        kind: "project",
        sentence: "Not answering.",
        severity: "urgent",
        trouble: "down",
      } satisfies ProjectLook;
    }

    case "failed": {
      return {
        project,
        at: null,
        detail:
          trouble.live === null
            ? "Visitors get nothing. No release is live."
            : `Visitors still get release ${trouble.live}, as before.`,
        kind: "project",
        sentence: `Release ${trouble.release} failed.`,
        severity: "urgent",
        trouble: "failed",
      } satisfies ProjectLook;
    }

    case "stale": {
      return staleLook(project, trouble.workedAt, now);
    }

    default: {
      return trouble satisfies never;
    }
  }
};

const unreadLooks = (
  { now, projects, troubles }: Pick<Heard, "now" | "projects" | "troubles">,
  reporting: ReadonlyMap<string, Machine>
) =>
  Object.entries(troubles ?? {}).flatMap(([machine, each]) =>
    (reporting.get(machine)?.state ?? "offline") === "offline"
      ? []
      : each.flatMap((trouble) =>
          projects.some((project) =>
            isProject(project, { machine, name: trouble.project })
          )
            ? []
            : [troubleLook(machine, trouble, now)]
        )
  );

const UNREAD = {
  acts: [],
  canChange: false,
  known: null,
  mend: null,
} satisfies Mending;

const mended = (
  project: Project,
  machine: Machine | null,
  looks: readonly ProjectLook[]
) => {
  const acts = actsOn(project, machine);
  const isDown = looks.some(({ trouble }) => trouble === "down");

  return looks.map((look) => ({
    ...look,
    acts,
    canChange: machine !== null && allowedOps(machine).has("project"),
    known: project,
    mend:
      isDown && look.trouble === "failed"
        ? null
        : mendOf(look.trouble, acts, machine),
  }));
};

const timeOf = ({ at }: Look) => (at === null ? 0 : Date.parse(at));

/**
 * Everything that needs a look, newest first: what each machine raises, and every project that is
 * down, waits for its deploy key, or whose last deploy or backup failed. The hub finds project
 * `troubles` itself, and those stand for each project the page has not read, or could not. Backups
 * that stopped working are always its word. A device that is only on the tailnet raises nothing here,
 * as on Home, and a project on an offline machine is left to its machine, since what the hub knows
 * of it is old.
 */
export const looksOf = ({
  items,
  machines,
  now,
  projects,
  troubles,
}: Heard) => {
  const reporting = new Map(
    machines.flatMap((machine) =>
      isTailscaleOnly(machine) ? [] : [[machine.name, machine] as const]
    )
  );

  return [
    ...projects.flatMap<Look>((project) =>
      mended(
        project,
        reporting.get(project.machine) ?? null,
        projectLooks(project, troubles, now)
      )
    ),
    ...unreadLooks({ now, projects, troubles }, reporting).map<Look>(
      (look) => ({ ...look, ...UNREAD })
    ),
    ...items.flatMap<Look>((item) => {
      const machine = reporting.get(item.machine);

      return machine === undefined
        ? []
        : [
            {
              at: item.at,
              kind: "machine",
              severity: item.severity,
              item,
              machine,
            },
          ];
    }),
  ].toSorted((a, b) => timeOf(b) - timeOf(a));
};

const TAB_OF = {
  backup: "data",
  down: "overview",
  failed: "overview",
  locked: "overview",
  stale: "data",
} as const satisfies Record<Trouble, ProjectTab>;

/** The tab of a project's page that says the most about `trouble`. */
export const tabFor = (trouble: Trouble) => TAB_OF[trouble];

/** The three parts of the page, in the order it shows them. */
export const LOOK_BANDS = [
  { severity: "urgent", title: "Needs you now" },
  { severity: "warning", title: "When you have a moment" },
  { severity: "info", title: "For your information" },
] as const satisfies readonly { severity: Severity; title: string }[];

/** How many of `looks` need the person now, which is what the sidebar counts. */
export const urgentCount = (looks: readonly Look[]) =>
  looks.filter(({ severity }) => severity === "urgent").length;

/** What tells one thing that needs a look from the others, for as long as it does. */
export const idOf = (look: Look) =>
  look.kind === "machine"
    ? keyOf(look.item)
    : `${look.trouble} ${hrefOf({
        kind: "project",
        machine: look.project.machine,
        name: look.project.name,
        tab: "overview",
      })}`;

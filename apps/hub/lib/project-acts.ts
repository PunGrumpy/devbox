import { allowedOps, withheldOf } from "@/lib/host";
import type { RootOp } from "@/lib/host";
import type { Machine, Snapshot } from "@/lib/machines";
import type { Project } from "@/lib/projects";

/** What a person can do to a project from any row that names it. */
export type ProjectAct = "back-up" | "deploy" | "roll-back";

/** What each act is called, on its own page as in a row. */
export const ACT_WORDS = {
  "back-up": { busy: "Backing up…", idle: "Back up now" },
  deploy: { busy: "Asking…", idle: "Deploy" },
  "roll-back": { busy: "Asking…", idle: "Roll back" },
} as const satisfies Record<ProjectAct, { busy: string; idle: string }>;

/**
 * What `machine` lets this hub do to `project` now, in the order a menu lists it. A deploy waits
 * for the one on its way, and only a project that keeps folders has something to back up.
 */
export const actsOn = (project: Project, machine: Machine | null) => {
  if (machine === null) {
    return [];
  }

  const allowed = allowedOps(machine);
  const { kept, next } = project.deployment;
  const free = next === null && allowed.has("deploy");

  return [
    ...(free ? (["deploy"] as const) : []),
    ...(free && kept !== null ? (["roll-back"] as const) : []),
    ...(allowed.has("backup-project") &&
    project.backup !== null &&
    project.data.length > 0
      ? (["back-up"] as const)
      : []),
  ] satisfies readonly ProjectAct[];
};

/** What can be wrong with a project: what the hub finds, and a repo that waits for its deploy key. */
export type Trouble =
  | "locked"
  | NonNullable<Snapshot["projectTroubles"]>[string][number]["trouble"];

/** What mends a trouble from its row: an act, or the page that says what only a person can do. */
export type Mend = ProjectAct | "add-key" | "allow";

const MENDS = {
  backup: ["back-up"],
  down: ["roll-back", "deploy"],
  failed: ["deploy"],
  locked: [],
  stale: ["back-up"],
} as const satisfies Record<Trouble, readonly ProjectAct[]>;

const OP_OF = {
  "back-up": "backup-project",
  deploy: "deploy",
  "roll-back": "deploy",
} as const satisfies Record<ProjectAct, RootOp>;

/**
 * What mends `trouble` best on `machine`, among the `acts` that can be done. A project that is down
 * goes back to a release that worked before it tries a new one, and a repo that waits for its key
 * needs the key. Where the machine does not let the hub do any of it, what mends it is to allow
 * that. Null while the act waits for something else, such as the deploy on its way.
 */
export const mendOf = (
  trouble: Trouble,
  acts: readonly ProjectAct[],
  machine: Machine | null
) => {
  if (trouble === "locked") {
    return "add-key" as const;
  }

  const can = new Set(acts);
  const wanted: readonly ProjectAct[] = MENDS[trouble];
  const act = wanted.find((each) => can.has(each));

  if (act !== undefined || machine === null) {
    return act ?? null;
  }

  const withheld = withheldOf(
    machine,
    wanted.map((each) => OP_OF[each])
  );

  return withheld === null || withheld.why === "role"
    ? null
    : ("allow" as const);
};

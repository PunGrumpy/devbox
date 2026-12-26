import { needsALook } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import type { ProjectRow } from "@/lib/projects";
import type { ProjectFilter } from "@/lib/route";

/** The tabs of the list of projects, in order. */
export const PROJECT_LIST_TABS = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "offline", label: "Offline" },
  { key: "look", label: "Needs a look" },
] as const satisfies readonly {
  key: ProjectFilter | "all";
  label: string;
}[];

type Troubles = Snapshot["projectTroubles"];

const IS_IN = {
  live: ({ project, standing }) => project.online && standing.kind === "live",
  look: ({ project }, troubles) => needsALook(project, troubles),
  offline: ({ project }) => !project.online,
} satisfies Record<
  ProjectFilter,
  (row: ProjectRow, troubles: Troubles) => boolean
>;

/** The projects one tab lists, or every one of them for null. */
export const projectsUnder = (
  rows: readonly ProjectRow[],
  filter: ProjectFilter | null,
  troubles: Troubles
) =>
  filter === null ? rows : rows.filter((row) => IS_IN[filter](row, troubles));

/** How many projects each tab holds. */
export const projectCounts = (
  rows: readonly ProjectRow[],
  troubles: Troubles
) => {
  const count = (filter: ProjectFilter | null) =>
    projectsUnder(rows, filter, troubles).length;

  return {
    all: count(null),
    live: count("live"),
    look: count("look"),
    offline: count("offline"),
  } satisfies Record<ProjectFilter | "all", number>;
};

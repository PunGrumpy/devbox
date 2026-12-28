import { roleOf, shortOf } from "@/lib/projects";
import type { Project, Release } from "@/lib/projects";
import type { ReleaseFilter } from "@/lib/route";
import { remember } from "@/lib/same";

/** The columns of the list of releases. */
export const RELEASE_HEADS = [
  "Project",
  "State",
  "Built from",
  "Asked by",
  "When",
] as const;

/** The tabs of the list of releases, in order. */
export const RELEASE_LIST_TABS = [
  { key: "all", label: "All" },
  { key: "live", label: "Live" },
  { key: "failed", label: "Failed" },
] as const satisfies readonly {
  key: ReleaseFilter | "all";
  label: string;
}[];

/** One release of one project, as the list shows it. */
export interface ReleaseRow {
  readonly project: Project;
  readonly release: Release;
}

const releaseRow = remember(
  (release: Release, project: Project) =>
    ({ project, release }) satisfies ReleaseRow
);

/** Every release every machine remembers, newest first. */
export const releaseRows = (projects: readonly Project[]) =>
  projects
    .flatMap((project) =>
      project.releases.map((release) => releaseRow(release, project))
    )
    .toSorted(
      (a, b) => Date.parse(b.release.askedAt) - Date.parse(a.release.askedAt)
    );

/** Whether a release is what its project runs or moves to, on a machine that is away. */
export const isAway = ({ project, release }: ReleaseRow) => {
  const { live, next } = project.deployment;

  return !project.online && (release.id === live || release.id === next);
};

const IS_IN = {
  failed: ({ release }) => release.outcome === "failed",
  live: ({ project, release }) => release.id === project.deployment.live,
} satisfies Record<ReleaseFilter, (row: ReleaseRow) => boolean>;

/** The releases one tab lists, or every one of them for null. */
export const releasesUnder = (
  rows: readonly ReleaseRow[],
  filter: ReleaseFilter | null
) => (filter === null ? rows : rows.filter(IS_IN[filter]));

/** How many releases each tab holds. */
export const releaseCounts = (rows: readonly ReleaseRow[]) =>
  ({
    all: rows.length,
    failed: releasesUnder(rows, "failed").length,
    live: releasesUnder(rows, "live").length,
  }) satisfies Record<ReleaseFilter | "all", number>;

/** What a row of the list says of a release in words. */
export const releaseWords = (row: ReleaseRow) => {
  const { project, release } = row;

  return [
    project.name,
    project.machine,
    release.askedBy,
    release.of ?? "",
    shortOf(release) ?? "",
    isAway(row) ? "Offline" : roleOf(release, project),
  ];
};

/** The rows whose project, machine, state, commit or asker holds `query`. */
export const releasesFound = (rows: readonly ReleaseRow[], query: string) => {
  const wanted = query.trim().toLowerCase();

  return rows.filter((row) =>
    releaseWords(row).some((text) => text.toLowerCase().includes(wanted))
  );
};

import { memo, useMemo } from "react";

import { EmptyCard } from "@/components/frame";
import { Line, LineGroup, LineName, Lines } from "@/components/lines";
import { ListBar, NoneShown, TEXT_LINK, ToolSearch } from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Role } from "@/components/project-releases";
import { Offline } from "@/components/standing";
import { ProjectMark } from "@/components/subject-mark";
import { When } from "@/components/when";
import { inDays } from "@/lib/activity";
import { useFilled } from "@/lib/filled";
import { allowedOps } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import type { Machine } from "@/lib/machines";
import { ago } from "@/lib/machines";
import { shortOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import {
  isAway,
  RELEASE_LIST_TABS,
  releaseCounts,
  releaseRows,
  releasesFound,
  releasesUnder,
} from "@/lib/releases";
import type { ReleaseRow } from "@/lib/releases";
import { hrefOf } from "@/lib/route";
import type { ReleaseFilter } from "@/lib/route";
import { saysTheSame } from "@/lib/same";

const NEWEST = 100;

const ALL = hrefOf({ kind: "releases" });

const NONE_IN = {
  failed: "No release failed.",
  live: "No release is live.",
} satisfies Record<ReleaseFilter, string>;

const releaseKey = ({ project, release }: ReleaseRow) =>
  `${project.machine}/${project.name}/${release.id}`;

const builtFrom = ({ release }: ReleaseRow) => {
  const from = [
    release.back === null ? null : `Back to release ${release.back}`,
    shortOf(release),
  ].filter((each) => each !== null);

  return from.length === 0 ? "Not read yet" : from.join(", ");
};

interface RowProps {
  now: number;
  readable: boolean;
  row: ReleaseRow;
}

const RowView = ({ now, readable, row }: RowProps) => {
  const { project, release } = row;
  const { machine, name } = project;

  const to = readable
    ? {
        machine,
        name,
        kind: "project" as const,
        release: release.id,
        tab: "logs" as const,
      }
    : { machine, name, kind: "project" as const, tab: "releases" as const };

  return (
    <Line
      about={`Release ${release.id} on ${machine}`}
      end={<When at={release.askedAt} now={now} />}
      id={releaseKey(row)}
      mark={<ProjectMark project={project} />}
      name={<LineName href={hrefOf(to)}>{name}</LineName>}
      words={
        <>
          <span className="shrink-0">
            {isAway(row) ? (
              <Offline />
            ) : (
              <Role project={project} release={release} />
            )}
          </span>
          <Clipped className="text-muted" under=".line">
            {`${builtFrom(row)}, asked by ${release.askedBy}`}
          </Clipped>
        </>
      }
    />
  );
};

const Row = memo(
  RowView,
  saysTheSame(({ now, row: { release } }) => [ago(release.askedAt, now)])
);

interface FleetReleasesProps {
  machines: readonly Machine[];
  now: number;
  projects: readonly Project[];
  state: ReleaseFilter | null;
}

/**
 * Every release of every project, newest first, so a person can see what changed and who asked. A
 * row leads to what that deploy said. It draws the newest hundred, and the search looks through all.
 */
export const FleetReleases = ({
  machines,
  now,
  projects,
  state,
}: FleetReleasesProps) => {
  const [query, setQuery] = useKeptWords("search", "");
  const rows = useMemo(() => releaseRows(projects), [projects]);
  const counts = releaseCounts(rows);
  const found = releasesFound(releasesUnder(rows, state), query);

  const newest = found.slice(0, NEWEST);
  const fill = useFilled(newest);

  const draw = (row: ReleaseRow) => (
    <Row
      key={releaseKey(row)}
      now={now}
      readable={readable.has(row.project.machine)}
      row={row}
    />
  );

  const readable = new Set(
    machines.flatMap((machine) =>
      allowedOps(machine).has("project-log") ? [machine.name] : []
    )
  );

  if (rows.length === 0) {
    return (
      <EmptyCard>
        No releases yet. Each deploy of a project makes one, and they all show
        here.{" "}
        <PageLink className={TEXT_LINK} href={hrefOf({ kind: "projects" })}>
          See your projects
        </PageLink>
      </EmptyCard>
    );
  }

  return (
    <>
      <ListBar
        tabs={{
          current: state ?? "all",
          label: "State",
          tabs: RELEASE_LIST_TABS.map(({ key, label }) => ({
            count: counts[key],
            href:
              key === "all" ? ALL : hrefOf({ kind: "releases", state: key }),
            key,
            label,
          })),
        }}
      >
        <ToolSearch label="Search releases" onChange={setQuery} value={query} />
      </ListBar>
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="release’s project, machine, commit or asker"
        >
          {state === null ? "No releases." : NONE_IN[state]}
          <a className={TEXT_LINK} href={ALL}>
            See all releases
          </a>
        </NoneShown>
      ) : (
        <Lines show={fill.show}>
          {inDays(newest, ({ release }) => release.askedAt, now).map((day) => (
            <LineGroup
              fill={fill}
              key={day.key}
              of={day.rows}
              title={day.label}
            >
              {draw}
            </LineGroup>
          ))}
        </Lines>
      )}
      {found.length > NEWEST ? (
        <p className="text-muted text-sm tabular-nums">
          {`The newest ${NEWEST} of ${found.length}. Search to find an older one.`}
        </p>
      ) : null}
    </>
  );
};

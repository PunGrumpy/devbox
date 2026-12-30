import { memo, useMemo } from "react";

import { EmptyCard } from "@/components/frame";
import {
  FlushHead,
  FlushTable,
  NoneShown,
  RowName,
  TEXT_LINK,
  ToolSearch,
  ListRows,
  WidestRows,
  ListBar,
} from "@/components/list";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Back, Of, Role } from "@/components/project-releases";
import { Offline } from "@/components/standing";
import { ProjectMark } from "@/components/subject-mark";
import { When } from "@/components/when";
import { useFilled } from "@/lib/filled";
import { allowedOps } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import type { Machine } from "@/lib/machines";
import { ago } from "@/lib/machines";
import { shortOf } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import {
  isAway,
  RELEASE_HEADS,
  RELEASE_LIST_TABS,
  releaseCounts,
  releaseRows,
  releasesFound,
  releasesUnder,
  releaseWords,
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

interface RowProps {
  now: number;
  readable: boolean;
  row: ReleaseRow;
}

const RowView = ({ now, readable, row }: RowProps) => {
  const { project, release } = row;
  const { machine, name } = project;

  return (
    <tr className="hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
      <td data-narrow="name">
        <RowName
          about={`Release ${release.id} on ${machine}`}
          href={hrefOf(
            readable
              ? {
                  machine,
                  name,
                  kind: "project",
                  release: release.id,
                  tab: "logs",
                }
              : { machine, name, kind: "project", tab: "releases" }
          )}
          mark={<ProjectMark project={project} />}
          name={name}
        />
      </td>
      <td data-narrow="state">
        {isAway(row) ? (
          <Offline />
        ) : (
          <Role project={project} release={release} />
        )}
      </td>
      <td>
        <span className="flex max-w-48 items-center gap-2">
          <Back release={release} />
          {release.of === null && release.back === null ? (
            <span className="text-muted">Not read yet</span>
          ) : (
            <Of release={release} />
          )}
        </span>
      </td>
      <td className="text-muted">
        <Clipped className="max-w-48">{release.askedBy}</Clipped>
      </td>
      <td className="text-muted @min-[40rem]:w-full" data-narrow="fact">
        <When at={release.askedAt} now={now} />
      </td>
    </tr>
  );
};

const Row = memo(
  RowView,
  saysTheSame(({ now, row: { release } }) => [ago(release.askedAt, now)])
);

const builtFrom = ({ release }: ReleaseRow) => [
  ...(release.back === null ? [] : [`Back to release ${release.back}`]),
  shortOf(release) ?? "Not read yet",
];

const widthWords = (row: ReleaseRow) => [
  builtFrom(row).join(" "),
  `Release ${row.release.id} on ${row.project.machine}`,
  ...releaseWords(row),
];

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

  const fill = useFilled(found.slice(0, NEWEST), { words: widthWords });

  const draw = (row: ReleaseRow) => (
    <Row
      key={`${row.project.machine}/${row.project.name}/${row.release.id}`}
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
        <FlushTable label="Releases">
          <FlushHead heads={RELEASE_HEADS} />
          <ListRows fill={fill}>{draw}</ListRows>
          <WidestRows of={fill.widest}>{draw}</WidestRows>
        </FlushTable>
      )}
      {found.length > NEWEST ? (
        <p className="text-muted text-sm tabular-nums">
          {`The newest ${NEWEST} of ${found.length}. Search to find an older one.`}
        </p>
      ) : null}
    </>
  );
};

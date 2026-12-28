import { memo, useMemo } from "react";
import type { ReactNode } from "react";

import { DatabaseMending } from "@/components/database-acts";
import { UNDERLINED_LINK } from "@/components/frame";
import {
  AnswerRow,
  FlushHead,
  FlushTable,
  MenuCell,
  NoneShown,
  Retry,
  RowName,
  Toolbar,
  ToolSearch,
  ListRows,
  WidestRows,
} from "@/components/list";
import { RunMark, SeverityMark } from "@/components/mark";
import {
  Mending,
  ProjectMenu,
  Refused,
  useProjectActs,
} from "@/components/project-acts";
import { When } from "@/components/project-releases";
import { BackupsSkeleton } from "@/components/skeleton-projects";
import { Away } from "@/components/standing";
import { SubjectMark } from "@/components/subject-mark";
import {
  BACKUP_HEADS,
  BACKUP_TEXT,
  backupRows,
  backupsFound,
  troubleIn,
  backupWords,
} from "@/lib/backups";
import type { BackupRow, BackupState } from "@/lib/backups";
import type { FleetDatabase } from "@/lib/databases";
import { useFilled } from "@/lib/filled";
import { allowedOps } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import { databaseMendOf } from "@/lib/look";
import type { Snapshot } from "@/lib/machines";
import { ago } from "@/lib/machines";
import { actsOn, mendOf } from "@/lib/project-acts";
import type { Project } from "@/lib/projects";
import { releaseNamed } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { hrefOf } from "@/lib/route";
import { saysTheSame } from "@/lib/same";

const DOCS = "https://github.com/PunGrumpy/devbox/blob/main/docs";

const isTrouble = (state: BackupState) =>
  state === "failed" || state === "stale";

const StateMark = ({ state }: { state: BackupState }) => {
  if (state === "offline") {
    return <Away />;
  }

  return state === "running" ? (
    <RunMark status="running" />
  ) : (
    <SeverityMark severity={isTrouble(state) ? "warning" : "info"} />
  );
};

interface ShellProps {
  act?: ReactNode;
  menu?: ReactNode;
  now: number;
  row: BackupRow;
}

const Standing = ({
  act,
  state,
}: Pick<ShellProps, "act"> & Pick<BackupRow, "state">) => (
  <span className="flex items-center gap-4">
    <span
      className={`flex items-center gap-2 ${isTrouble(state) ? "text-fg" : "text-muted"}`}
    >
      <StateMark state={state} />
      {BACKUP_TEXT[state]}
    </span>
    <span className="relative z-1 flex empty:hidden">{act}</span>
  </span>
);

const Shell = ({ act, menu, now, row }: ShellProps) => (
  <tr className="group hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
    <td>
      <RowName
        about={row.about}
        href={hrefOf(row.to)}
        mark={<SubjectMark subject={row.subject} />}
        name={row.name}
      />
    </td>
    <td>
      <Standing act={act} state={row.state} />
    </td>
    <td className="text-muted w-full">
      {row.worked === null ? "None" : <When at={row.worked} now={now} />}
    </td>
    <MenuCell>{menu}</MenuCell>
  </tr>
);

interface ProjectRowProps extends Pick<ShellProps, "now" | "row"> {
  project: Project;
}

const ProjectRow = ({ now, project, row }: ProjectRowProps) => {
  const control = useProjectActs(project);
  const acts = actsOn(project, row.machine);
  const trouble = troubleIn(row);
  const mend = trouble === null ? null : mendOf(trouble, acts, row.machine);

  return (
    <>
      <Shell
        act={
          <Mending control={control} mend={mend} now={now} project={project} />
        }
        menu={
          <ProjectMenu
            acts={acts}
            canChange={
              row.machine !== null && allowedOps(row.machine).has("project")
            }
            control={control}
            now={now}
            project={project}
            shown={acts.find((act) => act === mend)}
          />
        }
        now={now}
        row={row}
      />
      {control.refused === null ? null : (
        <AnswerRow columns={BACKUP_HEADS.length + 1}>
          <Refused control={control} />
        </AnswerRow>
      )}
    </>
  );
};

interface DatabaseRowProps extends Pick<ShellProps, "now" | "row"> {
  database: FleetDatabase;
}

const DatabaseRow = ({ database, now, row }: DatabaseRowProps) => (
  <Shell
    act={
      row.state === "failed" || row.state === "never" ? (
        <DatabaseMending
          className="flex"
          database={database}
          mend={databaseMendOf("backup", database, row.machine)}
          tab="backups"
        />
      ) : null
    }
    now={now}
    row={row}
  />
);

const KeptView = ({ now, row }: Pick<ShellProps, "now" | "row">) => {
  if (row.project !== null) {
    return <ProjectRow now={now} project={row.project} row={row} />;
  }

  return row.database === null ? (
    <Shell now={now} row={row} />
  ) : (
    <DatabaseRow database={row.database} now={now} row={row} />
  );
};

const Kept = memo(
  KeptView,
  saysTheSame(({ now, row: { project, worked } }) => {
    const kept =
      project === null ? null : releaseNamed(project, project.deployment.kept);

    return [worked, kept?.askedAt ?? null].map((at) =>
      at === null ? null : ago(at, now)
    );
  })
);

interface FleetBackupsProps {
  now: number;
  /** Asks the hub for its projects again. */
  onRetry: () => void;
  projects: ProjectsState;
  snapshot: Pick<Snapshot, "backupTroubles" | "machines" | "projectTroubles">;
}

/**
 * Everything the machines keep and how its backups stand, what failed first: the folders of each
 * project and each database, which can be backed up from here, and what a machine's agents remember, which only the
 * machine itself backs up.
 */
export const FleetBackups = ({
  now,
  onRetry,
  projects,
  snapshot,
}: FleetBackupsProps) => {
  const [query, setQuery] = useKeptWords("search", "");

  const rows = useMemo(
    () => backupRows(projects.projects ?? [], snapshot),
    [projects.projects, snapshot]
  );

  const found = backupsFound(rows, query);
  const fill = useFilled(found, { words: backupWords });

  const draw = (row: BackupRow) => (
    <Kept key={hrefOf(row.to)} now={now} row={row} />
  );

  if (projects.phase === "asking") {
    return (
      <div aria-busy="true" className="flex flex-col gap-4" inert>
        <BackupsSkeleton />
      </div>
    );
  }

  return (
    <>
      {projects.phase === "failed" ? (
        <Retry onRetry={onRetry}>
          {projects.projects === null
            ? "The hub did not say what it deploys, so no project shows here."
            : "The hub stopped saying what it deploys. This is what it last said."}
        </Retry>
      ) : null}
      <Toolbar>
        <ToolSearch label="Search backups" onChange={setQuery} value={query} />
      </Toolbar>
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="project, database, machine or state"
        >
          Nothing here to back up yet.
        </NoneShown>
      ) : (
        <FlushTable label="Backups">
          <FlushHead heads={BACKUP_HEADS} menu />
          <ListRows fill={fill}>{draw}</ListRows>
          <WidestRows of={fill.widest}>{draw}</WidestRows>
        </FlushTable>
      )}
      <p className="text-muted max-w-(--measure) text-sm">
        Backups are set up once, on the machine, for{" "}
        <a
          className={UNDERLINED_LINK}
          href={`${DOCS}/backup.md#set-it-up`}
          rel="noreferrer"
          target="_blank"
        >
          agent memory
        </a>{" "}
        and for{" "}
        <a
          className={UNDERLINED_LINK}
          href={`${DOCS}/projects.md#set-it-up`}
          rel="noreferrer"
          target="_blank"
        >
          the folders of projects and databases
        </a>
        .
      </p>
    </>
  );
};

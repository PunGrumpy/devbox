import { memo, useMemo } from "react";
import type { ReactNode } from "react";

import { DatabaseMending, RefusedOr } from "@/components/database-acts";
import { DocsLink } from "@/components/docs-link";
import { EmptyCard, PILL, PRIMARY } from "@/components/frame";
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
  MemoryMending,
  MemoryMenu,
  useMemoryActs,
  useMemoryRestore,
  useTurnings,
} from "@/components/memory-acts";
import { PageLink } from "@/components/page-link";
import {
  Mending,
  ProjectMenu,
  Refused,
  useProjectActs,
} from "@/components/project-acts";
import { RoleNote } from "@/components/role";
import { BackupsSkeleton } from "@/components/skeleton-projects";
import { Away } from "@/components/standing";
import { SubjectMark } from "@/components/subject-mark";
import { When } from "@/components/when";
import { addingStore } from "@/lib/adding";
import {
  BACKUP_HEADS,
  BACKUP_TEXT,
  backupRows,
  backupsFound,
  memoryMendOf,
  troubleIn,
  backupWords,
} from "@/lib/backups";
import type { BackupRow, BackupState } from "@/lib/backups";
import type { FleetDatabase } from "@/lib/databases";
import { useFilled } from "@/lib/filled";
import { allowedOps } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import { databaseMendOf } from "@/lib/look";
import type { Machine, Snapshot } from "@/lib/machines";
import { ago } from "@/lib/machines";
import { isNoneSetUp } from "@/lib/memory-backups";
import { useMay } from "@/lib/my-role";
import { actsOn, mendOf } from "@/lib/project-acts";
import type { Project } from "@/lib/projects";
import { releaseNamed, whyText } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { hrefOf } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import { isTurning, turningShown } from "@/lib/turning-on";
import type { Turning } from "@/lib/turning-on";

const SETUP = hrefOf({ kind: "backup-setup" });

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
  said?: string;
}

const Standing = ({
  act,
  said,
  state,
}: Pick<ShellProps, "act" | "said"> & Pick<BackupRow, "state">) => (
  <span className="flex items-center gap-4 @max-[40rem]:contents">
    <span
      className={`flex items-center gap-2 ${isTrouble(state) ? "text-fg" : "text-muted"}`}
    >
      <StateMark state={state} />
      {said ?? BACKUP_TEXT[state]}
    </span>
    <span className="row-act relative z-1 flex empty:hidden">{act}</span>
  </span>
);

const Shell = ({ act, menu, now, row, said }: ShellProps) => (
  <tr className="group hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
    <td data-narrow="name">
      <RowName
        about={row.about}
        href={hrefOf(row.to)}
        mark={<SubjectMark subject={row.subject} />}
        name={row.name}
      />
    </td>
    <td data-narrow="state">
      <Standing act={act} said={said} state={row.state} />
    </td>
    <td className="text-muted @min-[40rem]:w-full" data-narrow="fact">
      {row.worked === null ? (
        <span className="@max-[40rem]:after:content-['_worked_yet']">None</span>
      ) : (
        <span className="@max-[40rem]:before:content-['Worked_']">
          <When at={row.worked} now={now} />
        </span>
      )}
      {row.size === undefined || row.size === null ? null : (
        <span className="tabular-nums">{`, ${row.size}`}</span>
      )}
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
            canChange={allowedOps(row.machine).has("project")}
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

const whyOf = ({ backup, backupSetup, name }: Machine) => {
  if (backup?.last !== "failed") {
    return null;
  }

  const why = backupSetup?.why ?? null;

  return {
    at: backup.at,
    why:
      why === null
        ? `Run devbox backup run on ${name} to see why.`
        : whyText(why),
  };
};

interface MemoryAnswerProps {
  machine: Machine;
  now: number;
  refused: string | null;
  row: BackupRow;
  turning: Turning | undefined;
}

const MemoryAnswer = ({
  machine,
  now,
  refused,
  row,
  turning,
}: MemoryAnswerProps) => {
  const isStopped =
    turning?.phase === "refused" || turning?.phase === "stopped";

  const trouble =
    isStopped && row.state !== "running"
      ? turningShown(turning, machine).trouble
      : null;

  const failed = row.state === "failed" ? whyOf(machine) : null;

  if (refused !== null) {
    return (
      <p className="text-sm">
        <RefusedOr refused={refused}>{null}</RefusedOr>
      </p>
    );
  }

  if (trouble !== null) {
    return (
      <p className="text-sm">
        <RefusedOr
          refused={[
            ...(turning?.phase === "stopped" ? ["The setup stopped."] : []),
            trouble.why,
            trouble.next,
          ]
            .join(" ")
            .trim()}
        >
          {null}
        </RefusedOr>
      </p>
    );
  }

  return failed === null ? null : (
    <p className="text-muted text-sm leading-normal wrap-anywhere">
      It failed <When at={failed.at} now={now} />
      {`. ${failed.why}`}
    </p>
  );
};

interface MachineRowProps extends Pick<ShellProps, "now" | "row"> {
  machine: Machine;
}

const MachineRow = ({ machine, now, row }: MachineRowProps) => {
  const acts = useMemoryActs(machine);
  const turning = useTurnings().get(machine.name);
  const { open: handleRestore, panel } = useMemoryRestore(machine);
  const isGoing = isTurning(turning);
  const mend = memoryMendOf(row.state, machine);

  const hasAnswer =
    acts.refused !== null ||
    turning?.phase === "refused" ||
    turning?.phase === "stopped" ||
    row.state === "failed";

  return (
    <>
      <Shell
        act={
          <MemoryMending
            acts={acts}
            machine={machine}
            mend={isGoing ? null : mend}
          />
        }
        menu={
          <MemoryMenu
            acts={acts}
            isAnswering={panel !== null}
            machine={machine}
            onRestore={handleRestore}
            shown={mend}
          />
        }
        now={now}
        row={isGoing ? { ...row, state: "running" } : row}
        said={
          turning !== undefined && isGoing
            ? turningShown(turning, machine).said
            : undefined
        }
      />
      {hasAnswer && !isGoing ? (
        <AnswerRow columns={BACKUP_HEADS.length + 1}>
          <MemoryAnswer
            machine={machine}
            now={now}
            refused={acts.refused}
            row={row}
            turning={turning}
          />
        </AnswerRow>
      ) : null}
      {panel === null ? null : (
        <AnswerRow columns={BACKUP_HEADS.length + 1}>{panel}</AnswerRow>
      )}
    </>
  );
};

const KeptView = ({ now, row }: Pick<ShellProps, "now" | "row">) => {
  if (row.project !== null) {
    return <ProjectRow now={now} project={row.project} row={row} />;
  }

  if (row.database !== null) {
    return <DatabaseRow database={row.database} now={now} row={row} />;
  }

  return row.machine === null ? null : (
    <MachineRow machine={row.machine} now={now} row={row} />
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

interface BackupListProps {
  now: number;
  onClear: () => void;
  query: string;
  rows: readonly BackupRow[];
}

const BackupList = ({ now, onClear, query, rows }: BackupListProps) => {
  const found = backupsFound(rows, query);
  const fill = useFilled(found, { words: backupWords });

  const draw = (row: BackupRow) => (
    <Kept key={hrefOf(row.to)} now={now} row={row} />
  );

  if (rows.length === 0) {
    return null;
  }

  return found.length === 0 ? (
    <NoneShown
      onClear={onClear}
      query={query}
      searched="project, database, machine or state"
    />
  ) : (
    <FlushTable label="Backups">
      <FlushHead heads={BACKUP_HEADS} menu />
      <ListRows fill={fill}>{draw}</ListRows>
      <WidestRows of={fill.widest}>{draw}</WidestRows>
    </FlushTable>
  );
};

const NoneSetUp = () => {
  const may = useMay();

  return may("backup-memory") ? (
    <EmptyCard>
      <span className="min-w-0 flex-[1_1_20rem] pr-3">
        No machine backs up what its agents remember: their threads, memory and
        settings. Each can copy them to storage of yours every night.
      </span>
      <button
        className={PRIMARY}
        onClick={() => {
          addingStore.open("r2");
        }}
        type="button"
      >
        Set up backups
      </button>
    </EmptyCard>
  ) : (
    <RoleNote ask="backup-memory" what="Setting up backups">
      No machine backs up what its agents remember yet.
    </RoleNote>
  );
};

/**
 * Everything the machines keep and how its backups stand, what failed first: the folders of each
 * project, each database, and what a machine's agents remember. A card stands for the last of these
 * while no machine backs that up.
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

  const isNone = isNoneSetUp(snapshot.machines);
  const may = useMay();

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
      <Toolbar
        end={
          isNone || !may("backup-memory") ? undefined : (
            <PageLink className={PILL} href={SETUP}>
              Set up backups
            </PageLink>
          )
        }
      >
        <ToolSearch label="Search backups" onChange={setQuery} value={query} />
      </Toolbar>
      {isNone ? <NoneSetUp /> : null}
      <BackupList
        now={now}
        onClear={() => {
          setQuery("");
        }}
        query={query}
        rows={rows}
      />
      <p className="text-muted max-w-(--measure) text-sm">
        Where the folders of projects and databases go is still set up on each
        machine. <DocsLink to="projects.md#set-it-up">Set that up</DocsLink>
      </p>
    </>
  );
};

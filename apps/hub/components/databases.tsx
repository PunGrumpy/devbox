import { memo, useMemo } from "react";

import { AddLink } from "@/components/adding";
import { SystemMark } from "@/components/brand";
import { DatabasePage } from "@/components/database";
import { DatabaseForm } from "@/components/database-form";
import { DatabaseStandingText, LastBackup } from "@/components/database-parts";
import { DocsLink } from "@/components/docs-link";
import { EmptyCard, UNDERLINED_LINK, Unknown } from "@/components/frame";
import {
  FlushHead,
  FlushTable,
  NoneShown,
  Retry,
  RowName,
  TEXT_LINK,
  ToolSearch,
  ListRows,
  WidestRows,
  ListBar,
} from "@/components/list";
import { NoSuch } from "@/components/no-such";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { RoleNote } from "@/components/role";
import { SubjectMark } from "@/components/subject-mark";
import type { DaemonHub } from "@/lib/commands";
import {
  DATABASE_HEADS,
  databaseNamed,
  databasesFound,
  databasesIn,
  databasesOn,
  databaseWords,
  databaseWorkedAt,
  engineText,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { useFilled } from "@/lib/filled";
import { foundWords } from "@/lib/found-words";
import { useKeptWords } from "@/lib/kept";
import { ago, machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import type { ProjectsState } from "@/lib/projects-store";
import { hrefOf } from "@/lib/route";
import type { DatabasesRoute } from "@/lib/route";
import { saysTheSame } from "@/lib/same";
import { databaseStandingText, lastBackupText } from "@/lib/standing";

const Projects = ({ projects }: Pick<FleetDatabase, "projects">) => {
  if (projects === undefined) {
    return <Unknown />;
  }

  const [first] = projects;

  return first === undefined ? (
    <span className="text-muted">None</span>
  ) : (
    <span className="flex items-center gap-2">
      <Clipped className="max-w-[max(7rem,min(14rem,16cqw))]">
        {first.project}
      </Clipped>
      {projects.length === 1 ? null : (
        <span className="text-muted tabular-nums">
          {`+${projects.length - 1}`}
          <span className="sr-only"> more</span>
        </span>
      )}
    </span>
  );
};

interface RowProps {
  database: FleetDatabase;
  machine: Machine | null;
  now: number;
}

const RowView = ({ database, machine, now }: RowProps) => (
  <tr className="group hover:bg-fg/6 relative transition-[background-color] duration-(--speed-quick)">
    <td data-narrow="name">
      <RowName
        href={hrefOf({
          kind: "database",
          machine: database.machine,
          name: database.name,
          tab: "overview",
        })}
        mark={<SubjectMark subject={{ database, kind: "database" }} />}
        name={database.name}
      />
    </td>
    <td data-narrow="state">
      <DatabaseStandingText database={database} />
    </td>
    <td className="@max-[40rem]:pl-7" data-narrow="about">
      <Clipped className="max-w-40">{engineText(database)}</Clipped>
    </td>
    <td>
      <LastBackup database={database} now={now} />
    </td>
    <td>
      <Projects projects={database.projects} />
    </td>
    <td className="@min-[40rem]:w-full" data-narrow="fact">
      <span className="flex items-center gap-2">
        {machine === null ? null : <SystemMark machine={machine} />}
        <Clipped className="max-w-[max(7rem,min(12rem,14cqw))]">
          {database.machine}
        </Clipped>
      </span>
    </td>
  </tr>
);

const Row = memo(
  RowView,
  saysTheSame(({ database, now }) => {
    const worked = databaseWorkedAt(database);

    return [worked === null ? null : ago(worked, now)];
  })
);

const widthWords = (database: FleetDatabase, now: number) => {
  const [first, ...more] = database.projects ?? [];

  return [
    databaseStandingText(database),
    lastBackupText(database, now),
    [
      first?.project ?? "None",
      ...(more.length === 0 ? [] : [`+${more.length}`]),
    ].join(" "),
    ...databaseWords(database),
  ];
};

const WaysToMake = () => (
  <>
    <AddLink id="postgres">Make one</AddLink>, or{" "}
    <PageLink
      className={TEXT_LINK}
      href={hrefOf({ kind: "database-form", restore: { from: "" } })}
    >
      bring one back from a dump
    </PageLink>
    .
  </>
);

const NoneYet = ({ machines }: { machines: readonly Machine[] }) => {
  const may = useMay();

  return (
    <EmptyCard>
      {machines.some((machine) => databasesOn(machine) !== null) ? (
        <>
          No databases yet. One is PostgreSQL on one of your machines, for the
          projects there. {may("database") ? <WaysToMake /> : null}
        </>
      ) : (
        <>
          No machine here makes databases yet. One needs a newer devboxd than
          any that reports to this hub.{" "}
          <DocsLink to="daemon.md#update-it-or-change-what-it-allows">
            Update devboxd
          </DocsLink>
        </>
      )}
    </EmptyCard>
  );
};

interface ListProps {
  machines: readonly Machine[];
  now: number;
}

const DatabaseList = ({ machines, now }: ListProps) => {
  const [query, setQuery] = useKeptWords("search", "");
  const databases = useMemo(() => databasesIn(machines), [machines]);
  const found = databasesFound(databases, query);

  const fill = useFilled(found, {
    words: (database) => widthWords(database, now),
  });

  const draw = (database: FleetDatabase) => (
    <Row
      database={database}
      key={`${database.machine}/${database.name}`}
      machine={machineNamed(machines, database.machine)}
      now={now}
    />
  );

  if (databases.length === 0) {
    return <NoneYet machines={machines} />;
  }

  return (
    <>
      <ListBar said={foundWords(found, databases, "database")}>
        <ToolSearch
          label="Search databases"
          onChange={setQuery}
          value={query}
        />
      </ListBar>
      {found.length === 0 ? (
        <NoneShown
          onClear={() => {
            setQuery("");
          }}
          query={query}
          searched="database’s name, version, machine or project"
        >
          No databases.
        </NoneShown>
      ) : (
        <FlushTable label="Databases" show={fill.show}>
          <FlushHead heads={DATABASE_HEADS} />
          <ListRows fill={fill}>{draw}</ListRows>
          <WidestRows of={fill.widest}>{draw}</WidestRows>
        </FlushTable>
      )}
    </>
  );
};

interface DatabasesProps extends ListProps {
  /** The hub as a command on a machine names it, or null where the page cannot write one. */
  hub: DaemonHub | null;
  /** Asks the hub for its projects again. */
  onRetry: () => void;
  route: DatabasesRoute;
  state: ProjectsState;
}

const NoSuchDatabase = ({
  machine,
  name,
}: Pick<FleetDatabase, "machine" | "name">) => {
  const may = useMay();

  return (
    <NoSuch
      list={{ href: hrefOf({ kind: "databases" }), label: "See all databases" }}
      title="No such database"
    >
      {`The hub knows no database named ${name} on ${machine}. If it ran there once, its dumps may still be in the repository`}
      {may("database") ? (
        <>
          :{" "}
          <PageLink
            className={UNDERLINED_LINK}
            href={hrefOf({
              machine,
              kind: "database-form",
              restore: { from: name },
            })}
          >
            bring it back from a dump
          </PageLink>
        </>
      ) : null}
      .
    </NoSuch>
  );
};

const Page = ({
  hub,
  machines,
  now,
  route,
  state: { projects },
}: Omit<DatabasesProps, "onRetry">) => {
  const may = useMay();

  if (route.kind === "databases") {
    return <DatabaseList machines={machines} now={now} />;
  }

  if (route.kind === "database-form") {
    return may("database") ? (
      <DatabaseForm
        hub={hub}
        key={hrefOf(route)}
        machines={machines}
        projects={projects}
        route={route}
      />
    ) : (
      <RoleNote ask="database" what="Making a database" />
    );
  }

  const database = databaseNamed(machines, route);

  return database === null ? (
    <NoSuchDatabase machine={route.machine} name={route.name} />
  ) : (
    <DatabasePage
      database={database}
      hub={hub}
      key={`${route.machine}/${route.name}`}
      machines={machines}
      now={now}
      projects={projects}
      tab={route.tab}
    />
  );
};

/**
 * What the machines keep in databases: every one in one table flush to the page, the one the address
 * names, or the form that makes one. The machines report their databases, and the hub's projects are
 * only who can connect, so a hub that did not say those still shows the rest.
 */
export const Databases = ({ onRetry, ...page }: DatabasesProps) => (
  <>
    {page.state.phase === "failed" && page.route.kind !== "databases" ? (
      <Retry onRetry={onRetry}>
        The hub did not say what it deploys, so what can connect may be old.
      </Retry>
    ) : null}
    <Page {...page} />
  </>
);

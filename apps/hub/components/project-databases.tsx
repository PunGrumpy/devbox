"use client";

import { useState } from "react";

import {
  ConnectForm,
  ConnectionRow,
  ConnectNote,
  useConnectsTo,
} from "@/components/database-connect";
import { DatabaseStandingText } from "@/components/database-parts";
import { ACTION, CardFoot, Panel, UNDERLINED_LINK } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { SubjectMark } from "@/components/subject-mark";
import { isGoing } from "@/lib/connects";
import {
  databasesIn,
  databasesOf,
  databasesOn,
  databaseStanding,
  engineText,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { hrefOf } from "@/lib/route";

interface ProjectDatabasesProps {
  /** Whether the machine lets the hub connect its databases. */
  allowed: boolean;
  machine: Machine;
  project: Project;
}

const takes = (database: FleetDatabase) =>
  database.projects !== undefined &&
  ["held", "up"].includes(databaseStanding(database));

const noteOf = (here: readonly FleetDatabase[], left: number, on: string) => {
  if (here.length === 0) {
    return `${on} has no database yet.`;
  }

  return left === 0
    ? "It has no other database here to connect to now."
    : "It gets a database, a user and a password of its own.";
};

/**
 * The databases a project is connected to, on its own machine, and the way to connect it to another
 * or to make one for it. Nothing where the machine's devboxd makes none.
 */
export const ProjectDatabases = ({
  allowed,
  machine,
  project,
}: ProjectDatabasesProps) => {
  const [open, setOpen] = useState(false);
  const connects = useConnectsTo(project);

  if (databasesOn(machine) === null) {
    return null;
  }

  const here = databasesIn([machine]);
  const held = databasesOf(here, project);
  const names = new Set(held.map(({ database }) => database.name));

  const going = new Set(
    connects.flatMap((each) => (isGoing(each) ? [each.database.name] : []))
  );

  const left = here.filter(
    (each) => takes(each) && !names.has(each.name) && !going.has(each.name)
  );

  const canConnect = allowed && left.length > 0;

  return (
    <Panel
      flush
      foot={
        open && canConnect ? undefined : (
          <CardFoot note={noteOf(here, left.length, machine.name)}>
            {allowed ? (
              <>
                <PageLink
                  className={ACTION}
                  href={hrefOf({
                    kind: "database-form",
                    machine: machine.name,
                    project: project.name,
                  })}
                >
                  New database
                </PageLink>
                {canConnect ? (
                  <button
                    className={ACTION}
                    onClick={() => {
                      setOpen(true);
                    }}
                    type="button"
                  >
                    Connect
                  </button>
                ) : null}
              </>
            ) : undefined}
          </CardFoot>
        )
      }
      meta={String(held.length)}
      title="Databases"
    >
      {held.length === 0 ? (
        <p className="text-muted p-4 text-sm">It is connected to none.</p>
      ) : (
        <ul className="divide-line flex flex-col divide-y">
          {held.map(({ connection, database }) => (
            <ConnectionRow
              allowed={allowed}
              connection={connection}
              database={database}
              key={database.name}
            >
              <SubjectMark subject={{ database, kind: "database" }} />
              <PageLink
                className={`${UNDERLINED_LINK} min-w-0`}
                href={hrefOf({
                  kind: "database",
                  machine: database.machine,
                  name: database.name,
                  tab: "overview",
                })}
              >
                <Clipped>{database.name}</Clipped>
              </PageLink>
              <Clipped className="text-muted max-sm:hidden">
                {engineText(database)}
              </Clipped>
              <span className="shrink-0">
                <DatabaseStandingText alone database={database} />
              </span>
            </ConnectionRow>
          ))}
        </ul>
      )}
      {connects.length === 0 ? null : (
        <div className="border-line flex flex-col gap-3 border-t p-4 empty:hidden">
          {connects.map((connect) => (
            <ConnectNote
              connect={connect}
              key={connect.database.name}
              machine={machine}
              projects={[project]}
            />
          ))}
        </div>
      )}
      {open && canConnect ? (
        <ConnectForm
          databases={here}
          from={{ left, project }}
          onDone={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </Panel>
  );
};

"use client";

import { useId, useState } from "react";

import { Command } from "@/components/command";
import {
  ActButton,
  RefusedOr,
  useAct,
  useUpdate,
} from "@/components/database-acts";
import { DatabaseBackups } from "@/components/database-backups";
import {
  ConnectForm,
  ConnectionRow,
  ConnectNote,
  useConnectsOf,
} from "@/components/database-connect";
import { DatabaseStandingText } from "@/components/database-parts";
import { DocsLink } from "@/components/docs-link";
import { Fact, Facts, RunsOn } from "@/components/facts";
import {
  ACTION,
  Card,
  CardFoot,
  Frame,
  Panel,
  PRIMARY,
  UNDERLINED_LINK,
} from "@/components/frame";
import { OpsNote } from "@/components/host";
import { STATE_PILL } from "@/components/machine-view";
import { RunMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import {
  Failed,
  Going,
  PageTabs,
  PageTop,
  TabPanel,
  Waiting,
} from "@/components/page-tabs";
import { Clipped } from "@/components/popover";
import { ProjectBody, ProjectHead } from "@/components/project-frame";
import { Steps } from "@/components/steps";
import { SubjectMark } from "@/components/subject-mark";
import { Notice } from "@/components/tab-parts";
import { When } from "@/components/when";
import { isGoing } from "@/lib/connects";
import { listed } from "@/lib/count";
import { requestDatabaseRemoval } from "@/lib/database-ops";
import {
  DATABASE_STEP_WORDS,
  databaseFailure,
  databaseNamed,
  databasesIn,
  databasesOn,
  databaseStanding,
  databaseSteps,
  databaseTitle,
  engineText,
  isBackupFailed,
  isDumpMissing,
  isFailedRestore,
  isFromDump,
  projectsLeft,
  unreadIn,
  volumeCommand,
} from "@/lib/databases";
import type { DatabaseStep, FleetDatabase } from "@/lib/databases";
import type { StepState } from "@/lib/deploy";
import {
  dumpTime,
  opsToName,
  restoreAgain,
  restoreText,
} from "@/lib/from-dump";
import { allowedOps, canDump, unmetOps, withheldOf } from "@/lib/host";
import type { DaemonHub, RootOp } from "@/lib/host";
import type { Machine, Snapshot } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { DATABASE_TAB_LABEL, DATABASE_TABS, hrefOf, router } from "@/lib/route";
import type { DatabaseTab, Route } from "@/lib/route";
import { until } from "@/lib/store";
import { projectSubject } from "@/lib/subject";

const PASSED: ReadonlySet<DatabaseStep> = new Set([
  "find",
  "pull",
  "start",
  "stop",
]);

const wordOf = (step: DatabaseStep, state: StepState, isUpdate: boolean) =>
  isUpdate && state === "done" && PASSED.has(step) ? "Passed" : undefined;

const useIsRestore = (database: FleetDatabase) => {
  const { last } = database;
  const [seen, setSeen] = useState<string | null>(null);
  const isKnown = isFromDump(database);

  if (isKnown && seen !== last.askedAt) {
    setSeen(last.askedAt);
  }

  return isKnown || seen === last.askedAt;
};

const useFollowed = ({ image, last: { askedAt, outcome } }: FleetDatabase) => {
  const [seen, setSeen] = useState({ askedAt: "", isUpdate: false });
  const isSettling = outcome === "settling";
  const isSeen = seen.askedAt === askedAt;

  if (isSettling && !isSeen) {
    setSeen({ askedAt, isUpdate: image !== null });
  }

  return {
    isFollowed: isSettling || isSeen,
    isUpdate: isSeen ? seen.isUpdate : image !== null,
  };
};

const meanwhileOf = (database: FleetDatabase) => {
  const { image, last, running } = database;

  if (last.outcome === "settling") {
    return image === null
      ? "A project can connect once it is up."
      : "Its projects lose it for some seconds if there is a newer image, and not at all if there is none.";
  }

  if (last.outcome !== "failed") {
    return running ? "It takes connections." : "It is not running now.";
  }

  if (image === null) {
    return "Nothing runs, and no project was changed.";
  }

  return running
    ? "It runs on the image from before, so its projects still have it."
    : "It is not running, so its projects have no database.";
};

interface PanelProps {
  allowed: boolean;
  database: FleetDatabase;
  now: number;
}

const TryAgain = ({
  database,
  idle,
  isSecond = false,
  note,
}: {
  database: FleetDatabase;
  idle: string;
  isSecond?: boolean;
  note: string;
}) => {
  const { busy, refused, start } = useUpdate(database);

  return (
    <CardFoot note={<RefusedOr refused={refused}>{note}</RefusedOr>}>
      <ActButton
        busy={busy}
        className={isSecond ? ACTION : PRIMARY}
        disabled={database.backup?.running === true}
        idle={idle}
        onAct={start}
        working="Asking…"
      />
    </CardFoot>
  );
};

const againNote = ({ image }: FleetDatabase, isRestore: boolean) => {
  if (image !== null) {
    return "It looks for the newest image again.";
  }

  return isRestore
    ? "It starts over, from the same dump."
    : "It starts over, with the same name and version.";
};

const againWords = ({ from, last, machine }: FleetDatabase) => {
  const left = unreadIn(last);

  if (left.length > 0) {
    const without = [...new Set([...(from?.without ?? []), ...left])];

    return {
      says: `Restore again without ${listed(without)}? The rest comes back, and what is left out keeps its dumps.`,
      to: restoreText(without),
    };
  }

  return isDumpMissing(last)
    ? {
        says: `The name has to be the one the old database had. On a new machine, RESTIC_HOST in the backup settings of ${machine} also has to be the old machine’s name.`,
        to: "Correct the name",
      }
    : {
        says: "Restore again with another dump, version or name?",
        to: "Change the restore",
      };
};

const RestoreAgain = ({
  allowed,
  database,
}: {
  allowed: ReadonlySet<RootOp>;
  database: FleetDatabase;
}) => {
  const { says, to } = againWords(database);

  return (
    <CardFoot note={<span className="wrap-anywhere">{says}</span>}>
      <PageLink
        className={PRIMARY}
        href={hrefOf({
          kind: "database-form",
          machine: database.machine,
          restore: restoreAgain(database, allowed),
        })}
      >
        {to}
      </PageLink>
    </CardFoot>
  );
};

interface StepsPanelProps extends Omit<PanelProps, "allowed"> {
  allowed: ReadonlySet<RootOp>;
  isRestore: boolean;
  isUpdate: boolean;
}

const StepsPanel = ({
  allowed,
  database,
  isRestore,
  isUpdate,
  now,
}: StepsPanelProps) => {
  const { last } = database;
  const hasFailed = last.outcome === "failed";
  const { detail, sentence } = databaseFailure(last);
  const canAgain = allowed.has("backup-database") && isFailedRestore(database);

  return (
    <Frame
      meta={
        <span className="wrap-anywhere">
          {`${last.askedBy}, `}
          <When at={last.askedAt} now={now} />
        </span>
      }
      title={databaseTitle(database, isRestore)}
    >
      <Card flush>
        <div className="p-4">
          <Steps
            steps={databaseSteps(database, { isRestore, isUpdate }).map(
              ({ state, step }) => ({
                ...DATABASE_STEP_WORDS[step],
                state,
                word: wordOf(step, state, isUpdate),
              })
            )}
          />
          <div
            aria-live="polite"
            className="mt-4 flex flex-col gap-1 text-sm wrap-anywhere"
          >
            {hasFailed ? <p>{sentence}</p> : null}
            {hasFailed && detail !== null ? <p>{detail}</p> : null}
            <p className={hasFailed ? "text-muted" : ""}>
              {meanwhileOf(database)}
            </p>
          </div>
        </div>
        {canAgain ? (
          <RestoreAgain allowed={allowed} database={database} />
        ) : null}
        {hasFailed && allowed.has("database") ? (
          <TryAgain
            database={database}
            idle="Try again"
            isSecond={canAgain}
            note={againNote(database, isRestore)}
          />
        ) : null}
      </Card>
    </Frame>
  );
};

const StandingPanel = ({ allowed, database, now }: PanelProps) => {
  const { last } = database;
  const isDown = databaseStanding(database) === "down";

  return (
    <Panel
      foot={
        isDown && allowed ? (
          <TryAgain
            database={database}
            idle="Start it"
            note="It starts again on its own volume, and on the newest image of its version."
          />
        ) : undefined
      }
      title="What runs"
    >
      <p className="text-lg">{engineText(database)}</p>
      <p className="text-muted mt-1 text-sm wrap-anywhere">
        {`Last asked for by ${last.askedBy}, `}
        <When at={last.askedAt} now={now} />
      </p>
      {isDown ? (
        <p className="mt-3 flex items-start gap-2 text-sm">
          <RunMark status="failed" />
          <span className="min-w-0">
            Its container is not running, so its projects have no database.
          </span>
        </p>
      ) : null}
    </Panel>
  );
};

interface ConnectedProps extends PanelProps {
  machine: Machine | null;
  machines: readonly Machine[];
  projects: readonly Project[] | null;
}

const connectNote = (database: FleetDatabase, left: number | null) => {
  if (left === null) {
    return "The hub did not say what it deploys, so none can be connected now.";
  }

  if (databaseStanding(database) === "settling") {
    return "A project can connect once this one is up.";
  }

  if (!database.running) {
    return "A project can connect once this one runs.";
  }

  return left === 0
    ? `${database.machine} has no other project to connect.`
    : "Each project gets a database, a user and a password of its own in it.";
};

const Connected = ({
  allowed,
  database,
  machine,
  machines,
  projects,
}: ConnectedProps) => {
  const [open, setOpen] = useState(false);
  const connects = useConnectsOf(database);
  const { machine: on, name } = database;

  const going = new Set(
    connects.flatMap((each) => (isGoing(each) ? [each.asked.project] : []))
  );

  const left =
    projects === null
      ? []
      : projectsLeft(database, projects).filter(
          (each) => !going.has(each.name)
        );

  const canConnect =
    allowed &&
    left.length > 0 &&
    ["held", "up"].includes(databaseStanding(database));

  if (database.projects === undefined) {
    return (
      <Panel title="Projects">
        <p className="text-muted text-sm wrap-anywhere">
          {`The devboxd on ${on} is from before it connected projects, so it cannot tell which use this one. Update devboxd there first. `}
          <DocsLink to="daemon.md">devboxd in the docs</DocsLink>
        </p>
      </Panel>
    );
  }

  return (
    <Panel
      flush
      foot={
        open && canConnect ? undefined : (
          <CardFoot
            note={connectNote(database, projects === null ? null : left.length)}
          >
            {allowed ? (
              <button
                className={ACTION}
                disabled={!canConnect}
                onClick={() => {
                  setOpen(true);
                }}
                type="button"
              >
                Connect a project
              </button>
            ) : undefined}
          </CardFoot>
        )
      }
      meta={String(database.projects.length)}
      title="Projects"
    >
      {database.projects.length === 0 ? (
        <p className="text-muted p-4 text-sm">No project uses it yet.</p>
      ) : (
        <ul className="divide-line flex flex-col divide-y">
          {database.projects.map((connection) => (
            <ConnectionRow
              allowed={allowed}
              connection={connection}
              database={database}
              key={connection.project}
            >
              <SubjectMark
                subject={projectSubject(
                  { projects },
                  { machine: on, name: connection.project }
                )}
              />
              <PageLink
                className={`${UNDERLINED_LINK} min-w-0`}
                href={hrefOf({
                  kind: "project",
                  machine: on,
                  name: connection.project,
                  tab: "overview",
                })}
              >
                <Clipped>{connection.project}</Clipped>
              </PageLink>
            </ConnectionRow>
          ))}
        </ul>
      )}
      {connects.length === 0 ? null : (
        <div className="border-line flex flex-col gap-3 border-t p-4 empty:hidden">
          {connects.map((connect) => (
            <ConnectNote
              connect={connect}
              key={connect.asked.project}
              machine={machine}
              projects={projects}
            />
          ))}
        </div>
      )}
      {open && canConnect ? (
        <ConnectForm
          databases={databasesIn(machines)}
          from={{ database, left }}
          key={name}
          onDone={() => {
            setOpen(false);
          }}
        />
      ) : null}
    </Panel>
  );
};

const UpdatePanel = ({ database }: { database: FleetDatabase }) => {
  const note = useId();
  const { busy, refused, start } = useUpdate(database);
  const { last, machine, name } = database;
  const isSettling = last.outcome === "settling";
  const isBacking = database.backup?.running === true;

  const said = () => {
    if (isSettling) {
      return "It is on its way already.";
    }

    return isBacking
      ? "A backup is on its way. An update can start once that ends."
      : "When it runs the newest already, nothing stops.";
  };

  return (
    <Panel
      foot={
        <CardFoot
          note={
            <RefusedOr id={note} refused={refused}>
              {said()}
            </RefusedOr>
          }
        >
          <ActButton
            busy={busy}
            describedBy={note}
            disabled={isSettling || isBacking}
            idle="Update"
            onAct={start}
            question={`Update ${name} on ${machine}? If there is a newer image, its projects lose it for some seconds.`}
            working="Asking…"
          />
        </CardFoot>
      }
      title="Update"
    >
      <p className="text-muted max-w-(--measure) text-sm leading-normal wrap-anywhere">
        {`${machine} brings it to the newest image of ${engineText(database)}. A new major version is never an update: `}
        <PageLink
          className={UNDERLINED_LINK}
          href={hrefOf({ machine, name, kind: "database", tab: "backups" })}
        >
          restore a dump
        </PageLink>
        {" into a new database of that version instead."}
      </p>
    </Panel>
  );
};

const heldBack = ({ backup, last, projects }: FleetDatabase) => {
  if ((projects ?? []).length > 0) {
    return "A project is connected to it. Disconnect every one first.";
  }

  if (last.outcome === "settling") {
    return "It is on its way. It can go once that ends.";
  }

  return backup?.running === true
    ? "A backup is on its way. It can go once that ends."
    : null;
};

const RemovePanel = ({ database }: { database: FleetDatabase }) => {
  const note = useId();
  const { act, busy, refused } = useAct();
  const { machine, name, volume } = database;
  const waits = heldBack(database);
  const neverWorked = database.image === null;

  const shows = ({ machines }: Snapshot) =>
    databaseNamed(machines, database) === null;

  const remove = async () => {
    const isHere = router.stay();

    const done = await act({
      ask: async () => await requestDatabaseRemoval(database),
      of: "remove",
      shows,
    });

    const isGone = done !== "refused" || (await until(shows, 1));

    if (isGone && isHere()) {
      router.navigate({ kind: "databases" });
    }
  };

  return (
    <Panel
      foot={
        <CardFoot
          note={
            <RefusedOr id={note} refused={refused}>
              {waits ?? "It can take a minute."}
            </RefusedOr>
          }
        >
          <ActButton
            busy={busy !== null}
            describedBy={note}
            disabled={waits !== null}
            idle="Remove"
            onAct={() => {
              void remove();
            }}
            question={
              neverWorked
                ? `Remove ${name} from ${machine}? It never worked, so no data goes with it.`
                : `Remove ${name} from ${machine}? Its data stays in its volume there, and its dumps in the repository.`
            }
            working="Removing…"
          />
        </CardFoot>
      }
      title="Remove this database"
    >
      {neverWorked ? (
        <p className="text-muted max-w-(--measure) text-sm leading-normal wrap-anywhere">
          {`${machine} forgets it, and its name is free again.`}
        </p>
      ) : (
        <div className="flex max-w-(--measure) flex-col gap-3">
          <p className="text-muted text-sm leading-normal wrap-anywhere">
            {`${machine} stops it. Its data stays in the volume `}
            <code className="text-fg font-mono text-xs">{volume}</code>, and its
            dumps stay in the repository. A new database of the same name and
            version there has the data again.
          </p>
          <p className="text-muted text-sm leading-normal">
            To delete the data for good, run this on the machine once the
            database is gone. This page shows it only until then.
          </p>
          <Command
            label="Copy the command that deletes its data"
            text={volumeCommand(database)}
          />
        </div>
      )}
    </Panel>
  );
};

const OPS_ON = {
  backups: ["backup-database"],
  overview: ["database", "backup-database", "remove-database"],
  settings: ["database", "remove-database"],
} as const satisfies Record<DatabaseTab, readonly RootOp[]>;

const NOTHING_ALLOWED: ReadonlySet<RootOp> = new Set();

interface WithheldProps {
  hub: DaemonHub | null;
  machine: Machine | null;
  tab: DatabaseTab;
}

const Withheld = ({ hub, machine, tab }: WithheldProps) => {
  if (machine === null) {
    return null;
  }

  const ops = opsToName(
    databasesOn(machine) ?? [],
    unmetOps(machine, OPS_ON[tab])
  );

  const isQuiet =
    tab === "overview" && withheldOf(machine, ops)?.why === "role";

  return ops.length === 0 || isQuiet ? null : (
    <Notice>
      <OpsNote hub={hub} machine={machine} ops={ops} />
    </Notice>
  );
};

interface TabMarkProps {
  database: FleetDatabase;
  shown: DatabaseTab;
  tab: DatabaseTab;
}

const TabMark = ({ database, shown, tab }: TabMarkProps) => {
  if (!database.online || tab === "settings") {
    return null;
  }

  if (tab === "backups") {
    return isBackupFailed(database) ? (
      <Waiting said="its last backup failed" />
    ) : null;
  }

  const standing = databaseStanding(database);

  if (shown === "overview" || standing === "up") {
    return null;
  }

  return standing === "settling" ? (
    <Going said="something is on its way" />
  ) : (
    <Failed said="it needs a look" />
  );
};

const MadeFrom = ({
  database: { from, machine },
  machines,
}: {
  database: FleetDatabase;
  machines: readonly Machine[];
}) => {
  if (from === null || from === undefined) {
    return null;
  }

  const { database, dump, without } = from;
  const at = dumpTime(machines, machine, dump);

  return (
    <Fact label="Made from">
      <span className="flex min-w-0 flex-col">
        <Clipped>{at === null ? database : `${database}, ${at}`}</Clipped>
        {without.length === 0 ? null : (
          <Clipped className="text-muted">{`Without ${listed(without)}`}</Clipped>
        )}
      </span>
    </Fact>
  );
};

interface DatabasePageProps {
  database: FleetDatabase;
  hub: DaemonHub | null;
  machines: readonly Machine[];
  now: number;
  projects: readonly Project[] | null;
  tab: DatabaseTab;
}

/**
 * One database's own page: its name and how it stands, and three tabs under it. Overview follows
 * what was last asked of it step by step, or says what runs, over the projects it is connected to.
 * Backups holds its dumps and the way back from each, and Settings its update and its removal.
 */
export const DatabasePage = ({
  database,
  hub,
  machines,
  now,
  projects,
  tab,
}: DatabasePageProps) => {
  const base = useId();
  const { image, machine: on, name, volume } = database;
  const machine = machines.find((each) => each.name === on) ?? null;
  const allowed = machine === null ? NOTHING_ALLOWED : allowedOps(machine);
  const canChange = allowed.has("database");
  const canRestore = allowed.has("backup-database");
  const isRestore = useIsRestore(database);
  const { isFollowed, isUpdate } = useFollowed(database);
  const showsSteps = isFollowed || database.last.outcome === "failed";

  const routeOf = (to: DatabaseTab) =>
    ({ name, kind: "database", machine: on, tab: to }) satisfies Route;

  return (
    <>
      <PageTop
        base={base}
        current={tab}
        head={
          <div>
            <ProjectHead
              mark={
                <SubjectMark
                  className="size-5"
                  subject={{ database, kind: "database" }}
                />
              }
              name={name}
            >
              <span className={`${STATE_PILL} bg-fg/4 px-3`}>
                <DatabaseStandingText alone database={database} />
              </span>
            </ProjectHead>
            <p className="text-muted mt-2 flex text-sm leading-normal">
              <Clipped>{`${engineText(database)}, on ${on}`}</Clipped>
            </p>
          </div>
        }
        tabs={
          <PageTabs
            base={base}
            current={tab}
            label={name}
            tabs={DATABASE_TABS.map((key) => ({
              key,
              label: DATABASE_TAB_LABEL[key],
              mark: <TabMark database={database} shown={tab} tab={key} />,
              to: routeOf(key),
            }))}
          />
        }
      />
      <TabPanel base={base} current={tab} tab="overview">
        <ProjectBody
          facts={
            <Facts>
              <Fact label="Runs on">
                <RunsOn machine={machine} name={on} online={database.online} />
              </Fact>
              <Fact label="Version">{engineText(database)}</Fact>
              <Fact label="Image">
                {image === null ? (
                  <span className="text-muted">None yet</span>
                ) : (
                  <Clipped className="font-mono text-xs leading-5">
                    {image}
                  </Clipped>
                )}
              </Fact>
              <MadeFrom database={database} machines={machines} />
              <Fact label="Volume">
                <Clipped className="font-mono text-xs leading-5">
                  {volume}
                </Clipped>
              </Fact>
            </Facts>
          }
        >
          <Withheld hub={hub} machine={machine} tab="overview" />
          {showsSteps ? (
            <StepsPanel
              allowed={allowed}
              database={database}
              isRestore={isRestore}
              isUpdate={isUpdate}
              now={now}
            />
          ) : (
            <StandingPanel allowed={canChange} database={database} now={now} />
          )}
          <Connected
            allowed={canChange}
            database={database}
            machine={machine}
            machines={machines}
            now={now}
            projects={projects}
          />
        </ProjectBody>
      </TabPanel>
      <TabPanel base={base} current={tab} tab="backups">
        <Withheld hub={hub} machine={machine} tab="backups" />
        <DatabaseBackups
          canDump={machine !== null && canDump(machine)}
          canRestore={canRestore}
          database={database}
          machines={machines}
          now={now}
        />
      </TabPanel>
      <TabPanel base={base} current={tab} tab="settings">
        <Withheld hub={hub} machine={machine} tab="settings" />
        {canChange ? <UpdatePanel database={database} /> : null}
        {allowed.has("remove-database") ? (
          <RemovePanel database={database} />
        ) : null}
      </TabPanel>
    </>
  );
};

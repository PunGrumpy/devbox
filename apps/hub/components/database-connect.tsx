"use client";

import { useEffect, useId, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { ActButton, RefusedOr, useAct } from "@/components/database-acts";
import { DatabaseStandingText } from "@/components/database-parts";
import { useDeploy } from "@/components/deploy";
import { ActionRow, ARRIVE, Input, Tick } from "@/components/form";
import { ACTION, PRIMARY, SMALL_ACTION } from "@/components/frame";
import { RunMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { Select } from "@/components/select";
import { ProjectMark, SubjectMark } from "@/components/subject-mark";
import { TOOL_SELECT } from "@/components/tab-parts";
import { connectsStore, getServerConnects, isGoing } from "@/lib/connects";
import type { Connect } from "@/lib/connects";
import { requestDisconnect } from "@/lib/database-ops";
import {
  canWrite,
  databaseNamed,
  freeEnv,
  engineText,
  envStand,
  hasDeployedSince,
  isDatabase,
  USUAL_ENV,
} from "@/lib/databases";
import type {
  Connection,
  DatabaseName,
  EnvDraft,
  EnvStand,
  FleetDatabase,
} from "@/lib/databases";
import { allowedOps } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import { isProject, secretsFile } from "@/lib/projects";
import type { Project } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";

const envProblem = (stand: EnvStand, project: string) => {
  if (stand.kind === "invalid") {
    return "Letters, digits and underscores, 64 at most, and no digit first.";
  }

  return stand.kind === "held"
    ? `${project} gets the address of ${stand.by} under this name. Choose another.`
    : undefined;
};

interface EnvFieldProps {
  draft: EnvDraft;
  machine: string;
  onChange: (draft: EnvDraft) => void;
  project: string;
  readOnly?: boolean;
  stand: EnvStand;
}

/**
 * The name a project gets a database's address under, and what its machine writes where. One the
 * project set itself is replaced only when the person says so, since its value is kept nowhere.
 */
export const EnvField = ({
  draft,
  machine,
  onChange,
  project,
  readOnly = false,
  stand,
}: EnvFieldProps) => (
  <>
    <Input
      hint={
        <p>
          {`${machine} writes the address, with a password of its own, as `}
          <code className="text-fg font-mono">{draft.env}</code>
          {" in "}
          <code className="text-fg font-mono">
            {secretsFile({ name: project })}
          </code>
          . This hub never sees either.
        </p>
      }
      id={useId()}
      label="Name it gets the address under"
      onChange={(env) => {
        onChange({ env: env.trim(), replace: false });
      }}
      placeholder={USUAL_ENV}
      problem={envProblem(stand, project)}
      readOnly={readOnly}
      shown
      value={draft.env}
    />
    {stand.kind === "set" ? (
      <div className={`grid grid-cols-1 ${ARRIVE}`}>
        <Tick
          label={`Replace the ${draft.env} that ${project} has`}
          on={draft.replace}
          onPress={() => {
            onChange({ ...draft, replace: !draft.replace });
          }}
          why="Its value is kept nowhere, so nothing can bring it back. Or choose another name above."
        />
      </div>
    ) : null}
  </>
);

const useConnects = () =>
  useSyncExternalStore(
    connectsStore.subscribe,
    connectsStore.getConnects,
    getServerConnects
  );

/** What this page connects to `database`, each until its project deploys. */
export const useConnectsOf = (database: DatabaseName) =>
  useConnects().filter((connect) => isDatabase(connect.database, database));

/** What this page connects to `project`, each until it deploys. */
export const useConnectsTo = ({
  machine,
  name,
}: Pick<Project, "machine" | "name">) =>
  useConnects().filter(
    ({ asked, database }) =>
      asked.project === name && database.machine === machine
  );

interface OfferProps {
  connect: Connect;
  machine: Machine | null;
  project: Project;
}

const Offer = ({ connect, machine, project }: OfferProps) => {
  const { asking, send } = useDeploy(project);
  const { deployment, name } = project;
  const isDeploying = deployment.next !== null;
  const canDeploy = allowedOps(machine).has("deploy");

  const said = () => {
    if (isDeploying) {
      return `A deploy of ${name} is on its way. The one after it brings ${connect.asked.env} in.`;
    }

    return `${name} gets ${connect.asked.env} with its next deploy, not before.`;
  };

  return (
    <div className={`flex flex-wrap items-center gap-x-4 gap-y-2 ${ARRIVE}`}>
      <p className="min-w-0 flex-[1_1_14rem] text-sm">
        <RefusedOr
          refused={asking?.phase === "refused" ? asking.message : null}
        >
          {said()}
        </RefusedOr>
      </p>
      {canDeploy ? (
        <ActButton
          busy={asking?.phase === "sending"}
          className={SMALL_ACTION}
          disabled={isDeploying}
          idle="Deploy"
          label={`Deploy ${name}`}
          onAct={() => {
            send(null);
          }}
          working="Asking…"
        />
      ) : null}
    </div>
  );
};

interface ConnectNoteProps {
  connect: Connect;
  machine: Machine | null;
  /** What the hub deploys, or null where it has not said. */
  projects: readonly Project[] | null;
}

/**
 * How a connection this page asked for goes: that it waits, why its machine refused it, or that the
 * project's next deploy brings the address in, which it says until one has started.
 */
export const ConnectNote = ({
  connect,
  machine,
  projects,
}: ConnectNoteProps) => {
  const { asked, database, message, newest, phase } = connect;
  const named = { machine: database.machine, name: asked.project };
  const project = projects?.find((each) => isProject(each, named));

  const isOver =
    phase === "sent" &&
    projects !== null &&
    (project === undefined || hasDeployedSince(projects, named, newest));

  useEffect(() => {
    if (isOver) {
      connectsStore.forget(connect);
    }
  }, [connect, isOver]);

  if (phase === "waiting" || phase === "sending") {
    return (
      <output className="text-muted flex items-start gap-2 text-sm">
        <RunMark status="running" />
        <span className="min-w-0 wrap-anywhere">
          {phase === "sending"
            ? `Connecting ${asked.project} to ${database.name}.`
            : `${asked.project} is connected once ${database.name} is up. Keep the hub open until then, since this page asks for it.`}
        </span>
      </output>
    );
  }

  if (phase === "refused") {
    return (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <div className="min-w-0 flex-[1_1_14rem]">
          <RefusedOr refused={`${asked.project}: ${message ?? ""}`}>
            {null}
          </RefusedOr>
        </div>
        <button
          className={SMALL_ACTION}
          onClick={() => {
            connectsStore.forget(connect);
          }}
          type="button"
        >
          Dismiss
        </button>
      </div>
    );
  }

  return project === undefined || isOver ? null : (
    <Offer connect={connect} machine={machine} project={project} />
  );
};

interface ConnectNotesProps extends Omit<ConnectNoteProps, "connect"> {
  connects: readonly Connect[];
}

/** How each connection this page asked for goes, under the list they join. */
export const ConnectNotes = ({ connects, ...rest }: ConnectNotesProps) =>
  connects.length === 0 ? null : (
    <div className="border-line flex flex-col gap-3 border-t p-4 empty:hidden">
      {connects.map((connect) => (
        <ConnectNote
          {...rest}
          connect={connect}
          key={`${connect.asked.project}/${connect.database.name}`}
        />
      ))}
    </div>
  );

interface ConnectionActsProps {
  connection: Connection;
  database: FleetDatabase;
}

const ConnectionActs = ({
  connection: { connected, env, project },
  database,
}: ConnectionActsProps) => {
  const { act, busy, refused } = useAct();
  const { machine, name } = database;

  const isConnecting = useConnectsOf(database).some(
    ({ asked, phase }) => asked.project === project && isGoing({ phase })
  );

  const disconnect = async () => {
    const done = await act({
      ask: async () => await requestDisconnect(database, project),
      of: project,
      shows: ({ machines }) =>
        databaseNamed(machines, database)?.projects?.some(
          (each) => each.project === project
        ) !== true,
    });

    if (done !== "refused") {
      void projectsStore.refresh();
    }
  };

  return (
    <>
      <div className="flex shrink-0 items-center gap-2">
        {connected ? null : (
          <ActButton
            busy={isConnecting}
            className={SMALL_ACTION}
            disabled={busy !== null}
            idle="Finish"
            label={`Finish connecting ${project} to ${name}`}
            onAct={() => {
              connectsStore.connect(database, { env, project, replace: false });
            }}
            working="Asking…"
          />
        )}
        <ActButton
          busy={busy !== null}
          className={SMALL_ACTION}
          disabled={isConnecting}
          idle="Disconnect"
          label={`Disconnect ${project} from ${name}`}
          onAct={() => {
            void disconnect();
          }}
          question={`Disconnect ${project} from ${name}? It loses the database at once, and ${machine} takes ${env} out of its env file. What it stored stays in ${name}.`}
          working="Asking…"
        />
      </div>
      {refused === null ? null : (
        <p className="w-full text-sm">
          <RefusedOr refused={refused}>{null}</RefusedOr>
        </p>
      )}
    </>
  );
};

interface ConnectionRowProps extends ConnectionActsProps {
  /** Whether the machine lets the hub change its databases. */
  allowed: boolean;
  /** The other end of the connection: the project on a database's page, and the database on a project's. */
  children: ReactNode;
}

/** One project a database is connected to, by its other end, with the name it has the address under. */
export const ConnectionRow = ({
  allowed,
  children,
  connection,
  database,
}: ConnectionRowProps) => (
  <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 text-sm">
    <span className="flex max-w-full min-w-0 flex-1 basis-72 items-center gap-3">
      {children}
    </span>
    <span className="text-muted flex max-w-full min-w-0 items-center gap-3">
      {connection.connected ? null : (
        <span className="text-fg flex shrink-0 items-center gap-2">
          <RunMark status="failed" />
          Not finished
        </span>
      )}
      <Clipped className="font-mono text-xs">{connection.env}</Clipped>
    </span>
    {allowed ? (
      <ConnectionActs connection={connection} database={database} />
    ) : null}
  </li>
);

interface ConnectFormProps {
  databases: readonly FleetDatabase[];
  /** What the person picks between, by what they came from. */
  from:
    | { readonly database: FleetDatabase; readonly left: readonly Project[] }
    | { readonly left: readonly FleetDatabase[]; readonly project: Project };
  onDone: () => void;
}

const optionsOf = (from: ConnectFormProps["from"]) =>
  "database" in from
    ? from.left.map((project) => ({
        label: project.name,
        mark: <ProjectMark project={project} />,
        value: project.name,
      }))
    : from.left.map((database) => ({
        label: `${database.name}, ${engineText(database)}`,
        mark: <SubjectMark subject={{ database, kind: "database" }} />,
        value: database.name,
      }));

const pairOf = (from: ConnectFormProps["from"], chosen: string) =>
  "database" in from
    ? {
        database: from.database,
        project: from.left.find(({ name }) => name === chosen),
      }
    : {
        database: from.left.find(({ name }) => name === chosen),
        project: from.project,
      };

/** Connects a project to a database: the other end, and the name the project gets the address under. */
export const ConnectForm = ({ databases, from, onDone }: ConnectFormProps) => {
  const options = optionsOf(from);
  const [picked, setPicked] = useState("");
  const [typed, setTyped] = useState<EnvDraft | null>(null);

  const chosen = options.some(({ value }) => value === picked)
    ? picked
    : (options.at(0)?.value ?? "");

  const { database, project } = pairOf(from, chosen);

  if (database === undefined || project === undefined) {
    return null;
  }

  const draft = typed ?? {
    env: freeEnv(project, databases, database.name),
    replace: false,
  };

  const stand = envStand(draft.env, project, databases, database.name);
  const ready = canWrite(stand, draft);

  return (
    <form
      className={`border-line flex flex-col gap-3 border-t p-4 first:border-t-0 ${ARRIVE}`}
      onSubmit={(event) => {
        event.preventDefault();

        if (ready) {
          connectsStore.connect(database, {
            env: draft.env,
            project: project.name,
            replace: draft.replace,
          });
          onDone();
        }
      }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <Select
          className={TOOL_SELECT}
          label={"database" in from ? "Project" : "Database"}
          labelShown
          onChoose={(next) => {
            setPicked(next);
            setTyped(typed === null ? null : { ...typed, replace: false });
          }}
          options={options}
          value={chosen}
        />
        {"database" in from ? null : (
          <span className="text-sm">
            <DatabaseStandingText alone database={database} />
          </span>
        )}
      </div>
      <EnvField
        draft={draft}
        machine={database.machine}
        onChange={setTyped}
        project={project.name}
        stand={stand}
      />
      <ActionRow>
        <button className={ACTION} onClick={onDone} type="button">
          Cancel
        </button>
        <button className={PRIMARY} disabled={!ready} type="submit">
          Connect
        </button>
      </ActionRow>
    </form>
  );
};

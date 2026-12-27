"use client";

import { useId, useState } from "react";

import { DocsLink, RefusedOr, useAct } from "@/components/database-acts";
import { EnvField } from "@/components/database-connect";
import { ActionRow, ARRIVE, Input, Step } from "@/components/form";
import { BusyLabel, EmptyCard, PRIMARY } from "@/components/frame";
import { OpsNote } from "@/components/host";
import { StateMark } from "@/components/mark";
import { Select } from "@/components/select";
import { Notice, TOOL_SELECT } from "@/components/tab-parts";
import { connectsStore } from "@/lib/connects";
import { requestDatabase } from "@/lib/database-ops";
import {
  canWrite,
  DATABASE_FORM_STEPS,
  DATABASE_VERSIONS,
  databaseNamed,
  databasesIn,
  databasesOn,
  EMPTY_ENV,
  envStand,
  nameProblem,
  USUAL_VERSION,
} from "@/lib/databases";
import type { DatabaseVersion, EnvDraft, EnvStand } from "@/lib/databases";
import { allowedOps, withheldOf } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { router } from "@/lib/route";
import type { Route } from "@/lib/route";

const NO_PROJECT = "";

const makesDatabases = (machine: Machine) =>
  databasesOn(machine) !== null && withheldOf(machine, ["database"]) === null;

interface DatabaseFormProps {
  hub: DaemonHub | null;
  machines: readonly Machine[];
  /** What the hub deploys, or null where it has not said. */
  projects: readonly Project[] | null;
  route: Extract<Route, { kind: "database-form" }>;
}

const Unable = ({
  hub,
  machine,
}: {
  hub: DaemonHub | null;
  machine: Machine;
}) => {
  if (databasesOn(machine) === null) {
    return (
      <Notice>
        <p className="text-sm wrap-anywhere">
          {`The devboxd on ${machine.name} is from before it made databases. Update devboxd there first. `}
          <DocsLink to="daemon.md">devboxd in the docs</DocsLink>
        </p>
      </Notice>
    );
  }

  return allowedOps(machine).has("database") ? null : (
    <Notice>
      <OpsNote
        hub={hub}
        machine={machine}
        ops={["database", "backup-database", "remove-database"]}
      />
    </Notice>
  );
};

const firstOn = (machines: readonly Machine[], asked: string | undefined) =>
  machines.find(({ name }) => name === asked) ??
  machines.find(makesDatabases) ??
  machines.at(0);

interface VersionSelectProps {
  onChange: (version: DatabaseVersion) => void;
  version: DatabaseVersion;
}

const VersionSelect = ({ onChange, version }: VersionSelectProps) => (
  <Select
    className={TOOL_SELECT}
    label="Version"
    labelShown={false}
    onChoose={(next) => {
      const picked = DATABASE_VERSIONS.find((each) => each === next);

      if (picked !== undefined) {
        onChange(picked);
      }
    }}
    options={DATABASE_VERSIONS.map((each) => ({
      label: `PostgreSQL ${each}`,
      value: each,
    }))}
    value={version}
  />
);

interface WhoProps {
  draft: EnvDraft;
  on: string;
  onChoose: (project: string) => void;
  onDraft: (draft: EnvDraft) => void;
  project: Project | undefined;
  stand: EnvStand | null;
  there: readonly Project[];
}

const Who = ({
  draft,
  on,
  onChoose,
  onDraft,
  project,
  stand,
  there,
}: WhoProps) => (
  <>
    <div className="flex">
      <Select
        className={TOOL_SELECT}
        disabled={there.length === 0}
        label="Project"
        labelShown={false}
        onChoose={onChoose}
        options={[
          { label: "No project yet", value: NO_PROJECT },
          ...there.map((each) => ({
            label: each.name,
            value: each.name,
          })),
        ]}
        value={project?.name ?? NO_PROJECT}
      />
    </div>
    {project === undefined || stand === null ? (
      <p className="text-muted text-xs leading-normal wrap-anywhere">
        {there.length === 0
          ? `${on} has no project the hub knows of. One can connect from the database's page later.`
          : "Any project on that machine can connect later, from the database's page or its own."}
      </p>
    ) : (
      <div className={`flex flex-col gap-3 ${ARRIVE}`}>
        <EnvField
          draft={draft}
          machine={on}
          onChange={onDraft}
          project={project.name}
          stand={stand}
        />
      </div>
    )}
  </>
);

const Form = ({ hub, machines, projects, route }: DatabaseFormProps) => {
  const field = useId();
  const { act, busy, refused } = useAct();

  const [on, setOn] = useState(
    () => firstOn(machines, route.machine)?.name ?? ""
  );

  const [name, setName] = useState("");
  const [tried, setTried] = useState(false);
  const [version, setVersion] = useState<DatabaseVersion>(USUAL_VERSION);
  const [chosen, setChosen] = useState(route.project ?? NO_PROJECT);
  const [draft, setDraft] = useState<EnvDraft>(EMPTY_ENV);

  const machine = machines.find((each) => each.name === on) ?? null;
  const databases = databasesIn(machines);
  const here = databases.filter((each) => each.machine === on);
  const there = (projects ?? []).filter((each) => each.machine === on);
  const project = there.find((each) => each.name === chosen);
  const isSending = busy !== null;
  const problem = isSending ? null : nameProblem(name, here);

  const stand =
    project === undefined
      ? null
      : envStand(draft.env, project, databases, name);

  const isReady = stand === null || canWrite(stand, draft);

  const send = async () => {
    const database = { machine: on, name };
    const address = window.location.hash;

    const taken = await act({
      ask: async () => await requestDatabase(database, version),
      of: name,
      shows: (snapshot) => databaseNamed(snapshot.machines, database) !== null,
    });

    if (!taken) {
      return;
    }

    if (project !== undefined) {
      connectsStore.connect(database, {
        env: draft.env,
        project: project.name,
        replace: draft.replace,
      });
    }

    if (window.location.hash === address) {
      router.navigate({ ...database, kind: "database", tab: "overview" });
    }
  };

  return (
    <form
      className="@container flex max-w-(--measure) flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();

        if (problem !== null) {
          setTried(true);
          document.querySelector<HTMLElement>(`#${CSS.escape(field)}`)?.focus();
        } else if (isReady && !isSending) {
          void send();
        }
      }}
    >
      <ol className="flex flex-col gap-8">
        <Step heading="h2" number={1} title={DATABASE_FORM_STEPS[0]}>
          <div className="flex flex-wrap items-center gap-3">
            <Select
              className={TOOL_SELECT}
              label="Machine"
              labelShown={false}
              onChoose={(next) => {
                setOn(next);
                setChosen(NO_PROJECT);
                setDraft(EMPTY_ENV);
              }}
              options={machines.map((each) => ({
                label: each.name,
                mark: <StateMark state={each.state} />,
                value: each.name,
              }))}
              value={on}
            />
            <VersionSelect onChange={setVersion} version={version} />
          </div>
          <Input
            id={field}
            label="Name"
            onChange={(next) => {
              setName(next.trim());
            }}
            placeholder="shop-db"
            problem={problem ?? undefined}
            shown={tried || name !== ""}
            value={name}
          />
          <p className="text-muted -mt-2 text-xs leading-normal">
            The name of one you removed, on the version it had, brings its data
            back.
          </p>
          {machine === null ? null : <Unable hub={hub} machine={machine} />}
        </Step>
        <Step heading="h2" number={2} title={DATABASE_FORM_STEPS[1]}>
          <Who
            draft={draft}
            on={on}
            onChoose={(next) => {
              setChosen(next);
              setDraft(({ env }) => ({ env, replace: false }));
            }}
            onDraft={setDraft}
            project={project}
            stand={stand}
            there={there}
          />
        </Step>
      </ol>
      <ActionRow
        note={
          <RefusedOr refused={refused}>
            {project === undefined
              ? "Its page shows each step until it is up."
              : `Its page shows each step. Keep the hub open until it is up, since only then ${project.name} can be connected.`}
          </RefusedOr>
        }
      >
        <button
          aria-busy={isSending}
          className={PRIMARY}
          disabled={
            isSending ||
            !isReady ||
            machine === null ||
            !makesDatabases(machine)
          }
          type="submit"
        >
          <BusyLabel busy={isSending} idle="Make it" working="Asking…" />
        </button>
      </ActionRow>
    </form>
  );
};

/**
 * Making a database: where it runs, and the project that gets its address, with the name it is
 * written under before anything runs. The page goes on to the database's own, which follows it.
 */
export const DatabaseForm = ({ machines, ...rest }: DatabaseFormProps) => {
  const able = machines.filter(({ host }) => host !== undefined);

  return able.length === 0 ? (
    <EmptyCard>
      No machine here can run a database yet. One needs devboxd and Docker.{" "}
      <DocsLink to="projects.md#get-a-machine-ready">
        Get a machine ready
      </DocsLink>
    </EmptyCard>
  ) : (
    <Form {...rest} machines={able} />
  );
};

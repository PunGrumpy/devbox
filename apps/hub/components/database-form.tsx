"use client";

import { use, useId, useState } from "react";
import { flushSync } from "react-dom";

import { useFocusBack } from "@/components/actions";
import { RefusedOr, useAct } from "@/components/database-acts";
import { EnvField } from "@/components/database-connect";
import {
  BackupsStand,
  FromDumpFields,
  VersionSelect,
} from "@/components/database-from-dump";
import { DocsLink } from "@/components/docs-link";
import { ActionRow, ARRIVE, Input, Step } from "@/components/form";
import { BusyLabel, Choice, EmptyCard, PRIMARY } from "@/components/frame";
import { OpsNote } from "@/components/host";
import { TEXT_LINK } from "@/components/list";
import { MachineSelect } from "@/components/machine-select";
import { Select } from "@/components/select";
import { ProjectMark } from "@/components/subject-mark";
import { Notice, SEGMENT, TOOL_SELECT } from "@/components/tab-parts";
import { AroundContext, phaseOf, useAddPhase } from "@/lib/around";
import type { DaemonHub } from "@/lib/commands";
import { connectsStore } from "@/lib/connects";
import {
  requestDatabase,
  requestDatabaseRemoval,
  requestRestore,
} from "@/lib/database-ops";
import {
  canWrite,
  DATABASE_FORM_STEPS,
  databaseNamed,
  databasesIn,
  databasesOn,
  freeEnv,
  USUAL_ENV,
  envStand,
  nameProblem,
  sentName,
  unseenText,
  USUAL_VERSION,
} from "@/lib/databases";
import type {
  DatabaseVersion,
  EnvDraft,
  EnvStand,
  FleetDatabase,
} from "@/lib/databases";
import {
  backupsOn,
  isNotSetUp,
  mayHaveBackups,
  opsToName,
  restoringOf,
  restoreText,
} from "@/lib/from-dump";
import type { RestoreChoice } from "@/lib/from-dump";
import { allowedOps, withheldOf } from "@/lib/host";
import type { RootOp } from "@/lib/host";
import { createKept } from "@/lib/kept";
import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import { router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { nameIn } from "@/lib/typed-name";

const NO_PROJECT = "";

type Start = "dump" | "empty";

interface Draft {
  readonly choice: RestoreChoice;
  readonly env: EnvDraft | null;
  readonly name: string;
  readonly on: string;
  readonly project: string;
  readonly start: Start;
  readonly version: DatabaseVersion;
}

const useKeptDraft = createKept<Draft>();

const STARTS = [
  { key: "empty", label: "Empty" },
  { key: "dump", label: "From a dump" },
] as const satisfies readonly { key: Start; label: string }[];

const OP_OF = {
  dump: "backup-database",
  empty: "database",
} as const satisfies Record<Start, RootOp>;

const DATABASE_OPS = [
  "database",
  "backup-database",
  "remove-database",
] as const satisfies readonly RootOp[];

const takes = (machine: Machine | null, start: Start) =>
  machine !== null &&
  databasesOn(machine) !== null &&
  withheldOf(machine, [OP_OF[start]]) === null;

interface DatabaseFormProps {
  /** `h3` in the add dialog, whose title is the `h2`. */
  heading?: "h2" | "h3";
  hub: DaemonHub | null;
  machines: readonly Machine[];
  /** What the hub deploys, or null where it has not said. */
  projects: readonly Project[] | null;
  route: Extract<Route, { kind: "database-form" }>;
}

interface UnableProps {
  hub: DaemonHub | null;
  machine: Machine;
  start: Start;
}

const Unable = ({ hub, machine, start }: UnableProps) => {
  const there = databasesOn(machine);

  if (there === null) {
    return (
      <Notice>
        <p className="text-sm wrap-anywhere">
          {`The devboxd on ${machine.name} is from before it made databases. `}
          {start === "dump" ? (
            "A restore needs a newer one than that."
          ) : (
            <>
              Update devboxd there first.{" "}
              <DocsLink to="daemon.md">devboxd in the docs</DocsLink>
            </>
          )}
        </p>
      </Notice>
    );
  }

  const allowed = allowedOps(machine);
  const stand = backupsOn(there);

  if (allowed.has(OP_OF[start]) || (start === "dump" && stand === "old")) {
    return null;
  }

  const missing = DATABASE_OPS.filter((op) => !allowed.has(op));
  const isAsking = withheldOf(machine, missing)?.why === "not-allowed";

  return (
    <Notice>
      <div className="flex flex-col gap-3">
        <OpsNote
          hub={hub}
          machine={machine}
          ops={start === "dump" ? missing : opsToName(there, missing)}
        />
        {start === "dump" && stand === "unknown" && isAsking ? (
          <p className="text-sm leading-normal wrap-anywhere">
            If enroll says that backup-database is not an op devboxd does, the
            devboxd there is from before it backed databases up. A restore needs
            a newer one than that.
          </p>
        ) : null}
      </div>
    </Notice>
  );
};

const Gone = ({ machine }: { machine: string }) => (
  <Notice>
    <p className="text-sm wrap-anywhere">
      {`${machine} is no longer on this hub. Choose another machine.`}
    </p>
  </Notice>
);

const firstOn = (
  machines: readonly Machine[],
  asked: string | undefined,
  start: Start
) =>
  machines.find(({ name }) => name === asked) ??
  machines.find((machine) => takes(machine, start)) ??
  machines.at(0);

const draftFor = (
  machines: readonly Machine[],
  { machine, project, restore }: DatabaseFormProps["route"]
) => {
  const start = restore === undefined ? "empty" : "dump";

  return {
    choice: {
      dump: null,
      from: restore?.from ?? "",
      name: null,
      version: null,
    },
    env: null,
    name: "",
    on: firstOn(machines, machine, start)?.name ?? "",
    project: project ?? NO_PROJECT,
    version: USUAL_VERSION,
    start,
  } satisfies Draft;
};

interface WhoProps {
  draft: EnvDraft;
  isSending: boolean;
  on: string;
  onChoose: (project: string) => void;
  onDraft: (draft: EnvDraft) => void;
  project: Project | undefined;
  stand: EnvStand | null;
  there: readonly Project[];
}

const Who = ({
  draft,
  isSending,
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
            mark: <ProjectMark project={each} />,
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
          : "You can connect a project later."}
      </p>
    ) : (
      <div className={`flex flex-col gap-3 ${ARRIVE}`}>
        <EnvField
          draft={draft}
          machine={on}
          onChange={onDraft}
          project={project.name}
          readOnly={isSending}
          stand={stand}
        />
      </div>
    )}
  </>
);

const emptyNote = (project: Project | undefined) =>
  project === undefined
    ? null
    : `Keep the hub open until it is up, since only then ${project.name} can be connected.`;

interface EmptyFieldsProps {
  id: string;
  machine: string;
  name: string;
  onFromDump: () => void;
  isSending: boolean;
  onName: (name: string) => void;
  onVersion: (version: DatabaseVersion) => void;
  problem: string | null;
  shown: boolean;
  version: DatabaseVersion;
}

const EmptyFields = ({
  id,
  isSending,
  machine,
  name,
  onFromDump,
  onName,
  onVersion,
  problem,
  shown,
  version,
}: EmptyFieldsProps) => (
  <div className={`flex flex-col gap-3 ${ARRIVE}`}>
    <div className="flex">
      <VersionSelect onChange={onVersion} version={version} />
    </div>
    <Input
      hint={
        <p>
          {`If one of this name and version was removed from ${machine}, its data stays there until root deletes it, and this opens it again. On a machine set up anew it starts empty, and no project there is backed up while the repository has its older dumps. `}
          <button className={TEXT_LINK} onClick={onFromDump} type="button">
            Start from a dump
          </button>{" "}
          to get those back.
        </p>
      }
      id={id}
      label="Name"
      onChange={onName}
      placeholder="shop-db"
      problem={problem ?? undefined}
      readOnly={isSending}
      sent={sentName(name)}
      shown={shown}
      value={name}
    />
  </div>
);

const RESTORE_NOTE =
  "Look at the data once it is up, then connect your projects on its page.";

interface SendRowProps {
  idle: string;
  isOff: boolean;
  isSending: boolean;
  note: string | null;
  refused: string | null;
}

const SendRow = ({ idle, isOff, isSending, note, refused }: SendRowProps) => {
  useFocusBack(isSending);

  return (
    <ActionRow
      note={
        <>
          <RefusedOr refused={refused}>{note}</RefusedOr>
          {isNotSetUp(refused) ? (
            <span className="shrink-0">
              <DocsLink to="projects.md#set-it-up">Set it up</DocsLink>
            </span>
          ) : null}
        </>
      }
    >
      <button
        aria-busy={isSending}
        className={PRIMARY}
        disabled={isSending || isOff}
        type="submit"
      >
        <BusyLabel busy={isSending} idle={idle} working="Asking…" />
      </button>
    </ActionRow>
  );
};

const envIn = (
  { env }: Pick<Draft, "env">,
  project: Project | undefined,
  databases: readonly FleetDatabase[],
  name: string
) =>
  env ?? {
    env: project === undefined ? USUAL_ENV : freeEnv(project, databases, name),
    replace: false,
  };

const focusOn = (id: string) => {
  document.querySelector<HTMLElement>(`#${CSS.escape(id)}`)?.focus();
};

const Form = ({
  heading = "h2",
  hub,
  machines,
  projects,
  route,
}: DatabaseFormProps) => {
  const field = useId();
  const old = useId();
  const { act, busy, forget, standOf } = useAct();

  const [draft, setDraft, letGo] = useKeptDraft(
    "database",
    draftFor(machines, route)
  );

  const { choice, on, start, version } = draft;
  const name = nameIn(draft.name);
  const [tried, setTried] = useState(false);

  const change = (over: Partial<Draft>) => {
    setDraft((before) => ({ ...before, ...over }));
  };

  const machine = machines.find((each) => each.name === on) ?? null;
  const databases = databasesIn(machines);
  const here = databases.filter((each) => each.machine === on);
  const there = (projects ?? []).filter((each) => each.machine === on);
  const project = there.find((each) => each.name === draft.project);
  const env = envIn(draft, project, databases, name);
  const isSending = busy !== null;

  const restoring = restoringOf({
    choice,
    machine,
    onChoice: (next) => {
      change({ choice: next });
    },
    opened: route.restore ?? null,
    there: here,
  });

  const { plan } = restoring;
  const isEmpty = start === "empty";
  const problem = isSending ? null : nameProblem(name, here);

  const stand =
    project === undefined ? null : envStand(env.env, project, databases, name);

  const { isTaken, refused } = standOf(`${on}/${isEmpty ? name : plan.name}`);
  const around = use(AroundContext);

  useAddPhase(phaseOf(isSending, refused !== null));

  const isReady =
    !isTaken &&
    (isEmpty ? stand === null || canWrite(stand, env) : mayHaveBackups(here));

  const choose = (next: Start) => {
    if (next === "dump" && choice.from === "" && name !== "") {
      restoring.change({ from: name });
    }

    change({ start: next });
    setTried(false);
    forget();
  };

  const follow = async (
    called: string,
    ask: () => ReturnType<typeof requestRestore>
  ) => {
    const database = { machine: on, name: called };
    const before = databaseNamed(machines, database)?.last.askedAt;
    const isHere = router.stay();

    const done = await act({
      ask: async () => {
        const outcome = await ask();

        if (outcome.ok) {
          letGo();
        }

        return outcome;
      },
      of: `${on}/${called}`,
      shows: (snapshot) => {
        const now = databaseNamed(snapshot.machines, database);

        return now !== null && now.last.askedAt !== before;
      },
      unseen: unseenText(database),
    });

    return {
      taken: done !== "refused",
      lead: () => {
        if (done === "shown" && isHere() && around?.isShown() !== false) {
          router.navigate({ ...database, kind: "database", tab: "overview" });
        }
      },
    };
  };

  const make = async () => {
    const database = { machine: on, name };

    const { lead, taken } = await follow(
      name,
      async () => await requestDatabase(database, version)
    );

    if (!taken) {
      return;
    }

    if (project !== undefined) {
      connectsStore.connect(database, {
        env: env.env,
        project: project.name,
        replace: env.replace,
      });
    }

    lead();
  };

  const restore = async () => {
    const database = { machine: on, name: plan.name };

    const { lead, taken } = await follow(plan.name, async () => {
      if (plan.replaces !== null) {
        const gone = await requestDatabaseRemoval(plan.replaces);

        if (!gone.ok) {
          return gone;
        }
      }

      return await requestRestore(database, {
        dump: plan.dump,
        from: choice.from,
        version: plan.version,
        without: plan.without,
      });
    });

    if (taken) {
      lead();
    }
  };

  const submit = () => {
    if (isEmpty) {
      if (problem === null) {
        return make;
      }

      focusOn(field);

      return null;
    }

    if (plan.fromProblem === null && plan.nameProblem === null) {
      return restore;
    }

    focusOn(plan.fromProblem === null ? field : old);

    return null;
  };

  return (
    <form
      className="@container flex max-w-(--measure) flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();

        if (isSending || !isReady) {
          return;
        }

        const send = submit();
        setTried(send === null);
        void send?.();
      }}
    >
      <ol className="flex flex-col gap-8">
        <Step heading={heading} number={1} title={DATABASE_FORM_STEPS[0]}>
          <div className="flex">
            <MachineSelect
              disabled={isSending}
              machines={machines}
              onChoose={(next) => {
                change({ env: null, on: next, project: NO_PROJECT });
                forget();
              }}
              value={on}
            />
          </div>
          {machine === null ? (
            <Gone machine={on} />
          ) : (
            <Unable hub={hub} machine={machine} start={start} />
          )}
        </Step>
        <Step heading={heading} number={2} title={DATABASE_FORM_STEPS[1]}>
          <div className="flex">
            <Choice
              className={SEGMENT}
              label={DATABASE_FORM_STEPS[1]}
              onChoose={choose}
              options={STARTS}
              value={start}
            />
          </div>
          {isEmpty ? (
            <EmptyFields
              id={field}
              isSending={isSending}
              machine={on}
              name={draft.name}
              onFromDump={() => {
                flushSync(() => {
                  choose("dump");
                });
                focusOn(old);
              }}
              onName={(next) => {
                change({ name: next });
              }}
              onVersion={(next) => {
                change({ version: next });
              }}
              problem={problem}
              shown={tried || name !== ""}
              version={version}
            />
          ) : (
            <>
              {takes(machine, "dump") || backupsOn(here) === "old" ? (
                <BackupsStand machine={on} there={here} />
              ) : null}
              <FromDumpFields
                ids={{ from: old, name: field }}
                isSending={isSending}
                machine={on}
                restoring={restoring}
                there={here}
                tried={tried}
              />
            </>
          )}
        </Step>
        {isEmpty ? (
          <Step heading={heading} number={3} title={DATABASE_FORM_STEPS[2]}>
            <Who
              draft={env}
              isSending={isSending}
              on={on}
              onChoose={(next) => {
                change({
                  env: draft.env === null ? null : { ...env, replace: false },
                  project: next,
                });
              }}
              onDraft={(next) => {
                change({ env: next });
              }}
              project={project}
              stand={stand}
              there={there}
            />
          </Step>
        ) : null}
      </ol>
      <SendRow
        idle={isEmpty ? "Make it" : restoreText(plan.without)}
        isOff={!isReady || !takes(machine, start)}
        isSending={isSending}
        note={isEmpty ? emptyNote(project) : RESTORE_NOTE}
        refused={refused}
      />
    </form>
  );
};

/**
 * Making a database: where it runs, whether it starts empty or from a dump of one that may be gone,
 * and the project that gets its address, with the name it is written under before anything runs. The
 * page goes on to the database's own, which follows it.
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

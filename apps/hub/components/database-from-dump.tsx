"use client";

import { useId, useState } from "react";

import { DocsLink } from "@/components/database-acts";
import { ARRIVE, Input } from "@/components/form";
import { Select } from "@/components/select";
import { Notice, TOOL_SELECT } from "@/components/tab-parts";
import { listed } from "@/lib/count";
import { DATABASE_VERSIONS } from "@/lib/databases";
import type { DatabaseVersion, FleetDatabase } from "@/lib/databases";
import { backupsOn, restorePlan, sourcesIn } from "@/lib/from-dump";
import type { RestoreChoice } from "@/lib/from-dump";
import { allowedOps } from "@/lib/host";
import type { RootOp } from "@/lib/host";
import type { Machine } from "@/lib/machines";
import type { RestoreDraft } from "@/lib/route";

interface VersionSelectProps {
  onChange: (version: DatabaseVersion) => void;
  version: DatabaseVersion;
  versions?: readonly DatabaseVersion[];
}

/** The version of a new database, among `versions` or all a machine makes. */
export const VersionSelect = ({
  onChange,
  version,
  versions = DATABASE_VERSIONS,
}: VersionSelectProps) => (
  <Select
    className={TOOL_SELECT}
    label="Version"
    labelShown={false}
    onChoose={(next) => {
      const picked = versions.find((each) => each === next);

      if (picked !== undefined) {
        onChange(picked);
      }
    }}
    options={versions.map((each) => ({
      label: `PostgreSQL ${each}`,
      value: each,
    }))}
    value={version}
  />
);

const NOTHING_ALLOWED: ReadonlySet<RootOp> = new Set();

interface Around {
  /** The machine it runs on, or null while none is chosen. */
  machine: Machine | null;
  /** The restore the form was opened with, or null when it was opened with none. */
  opened: RestoreDraft | null;
  /** The databases on the machine it runs on. */
  there: readonly FleetDatabase[];
}

/** What a restore makes, as the person changes it and as the machine it runs on allows. */
export const useRestoring = ({ machine, opened, there }: Around) => {
  const allowed = machine === null ? NOTHING_ALLOWED : allowedOps(machine);

  const [choice, setChoice] = useState<RestoreChoice>({
    dump: null,
    from: opened?.from ?? "",
    name: null,
    version: null,
  });

  return {
    choice,
    plan: restorePlan(choice, { allowed, opened, there }),
    change: (next: Partial<RestoreChoice>) => {
      setChoice((before) => ({ ...before, ...next }));
    },
  };
};

type Restoring = ReturnType<typeof useRestoring>;

interface StandProps {
  machine: string;
  there: readonly FleetDatabase[];
}

/**
 * What the hub knows of the backups on `machine` before it asks for one: none are set up, or, where
 * it runs no database, what root does there first. One whose devboxd is too old to back any up is
 * told so without a way to a newer one, which may not be out.
 */
export const BackupsStand = ({ machine, there }: StandProps) => {
  const stand = backupsOn(there);

  if (stand === "ready") {
    return null;
  }

  return (
    <Notice>
      <p className="text-sm leading-normal wrap-anywhere">
        {stand === "none" ? (
          <>
            {`${machine} has no backups set up, so it finds no dump. Root sets them up there once, with the repository the dumps are in. `}
            <DocsLink to="projects.md#set-it-up">Set it up</DocsLink>
          </>
        ) : null}
        {stand === "old"
          ? `The devboxd on ${machine} is from before it backed databases up. A restore needs a newer one than that.`
          : null}
        {stand === "unknown" ? (
          <>
            {`${machine} runs no database, so the hub cannot tell whether it has backups set up. On a new machine, root first writes the backup settings and password of the old one there, with RESTIC_HOST set to the old machine’s name. `}
            <DocsLink to="databases.md#bring-it-back">
              Each step on a new machine
            </DocsLink>
          </>
        ) : null}
      </p>
    </Notice>
  );
};

interface FieldsProps extends StandProps {
  ids: { readonly from: string; readonly name: string };
  isSending: boolean;
  restoring: Restoring;
  tried: boolean;
}

const NameNote = ({
  machine,
  plan,
}: Pick<StandProps, "machine"> & { plan: Restoring["plan"] }) => {
  const { isThere, name, nameProblem, replaces, without } = plan;

  return (
    <>
      {replaces === null || nameProblem !== null ? null : (
        <p>
          {`${name} is there already, from a restore that failed. It holds no data, so ${machine} removes it first.`}
        </p>
      )}
      {isThere ? null : (
        <p>
          Under the name the old database had, its nightly dumps go on from
          these. Under another, they begin anew.
        </p>
      )}
      {without.length === 0 ? null : (
        <p>
          {`This leaves out ${listed(without)}. That data is not in the new database, and its dumps stay in the repository. `}
          <DocsLink to="databases.md#by-hand">Bring it back by hand</DocsLink>
        </p>
      )}
    </>
  );
};

/** What a new database is made from and called, where it starts from a dump. */
export const FromDumpFields = ({
  ids,
  isSending,
  machine,
  restoring: { change, choice, plan },
  there,
  tried,
}: FieldsProps) => {
  const list = useId();
  const sources = sourcesIn(there);

  return (
    <div className={`flex flex-col gap-4 ${ARRIVE}`}>
      <div>
        <Input
          hint={
            plan.isThere
              ? `${choice.from} is still on ${machine}, and stays as it is.`
              : `${machine} cannot list the names of databases it does not run, so type it as it was. It looks for the name among the dumps, and says when there is none.`
          }
          id={ids.from}
          label="Name the old database had"
          list={sources.length === 0 ? undefined : list}
          onChange={(next) => {
            change({ dump: null, from: next.trim() });
          }}
          placeholder="shop-db"
          problem={plan.fromProblem ?? undefined}
          readOnly={isSending}
          shown={tried || choice.from !== ""}
          value={choice.from}
        />
        {sources.length === 0 ? null : (
          <datalist id={list}>
            {sources.map(({ name }) => (
              <option key={name} value={name}>
                {name}
              </option>
            ))}
          </datalist>
        )}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-3">
          {plan.options.length < 2 ? null : (
            <Select
              className={TOOL_SELECT}
              label="Dump"
              labelShown
              onChoose={(dump) => {
                change({ dump });
              }}
              options={plan.options.map(({ id, text }) => ({
                label: text,
                value: id,
              }))}
              value={plan.dump}
            />
          )}
          <VersionSelect
            onChange={(version) => {
              change({ version });
            }}
            version={plan.version}
            versions={plan.versions}
          />
        </div>
        <p className="text-muted text-xs leading-normal wrap-anywhere">
          {plan.options.length < 2 ? "It takes the newest dump. " : null}
          The version is the one the old database had, or a newer one.
        </p>
      </div>
      <Input
        hint={<NameNote machine={machine} plan={plan} />}
        id={ids.name}
        label="Name of the new database"
        onChange={(next) => {
          change({ name: next.trim() });
        }}
        placeholder="shop-db"
        problem={isSending ? undefined : (plan.nameProblem ?? undefined)}
        readOnly={isSending}
        shown={tried || plan.name !== ""}
        value={plan.name}
      />
    </div>
  );
};

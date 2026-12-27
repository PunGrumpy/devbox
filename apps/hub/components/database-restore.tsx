"use client";

import { useId, useState } from "react";

import { RefusedOr, useAct } from "@/components/database-acts";
import { ActionRow, ARRIVE, Input } from "@/components/form";
import { ACTION, BusyLabel, PRIMARY } from "@/components/frame";
import { Select } from "@/components/select";
import { TOOL_SELECT } from "@/components/tab-parts";
import { exactTime } from "@/lib/activity";
import { requestRestore } from "@/lib/database-ops";
import {
  canRestore,
  DATABASE_VERSIONS,
  databaseNamed,
  databasesIn,
  nameProblem,
  unreadIn,
} from "@/lib/databases";
import type { DatabaseVersion, FleetDatabase } from "@/lib/databases";
import type { Machine } from "@/lib/machines";
import { rememberRestore, restoreOf } from "@/lib/restores";
import { router } from "@/lib/route";

const NAME_LENGTH = 32;

const freeName = (from: string, there: readonly FleetDatabase[]) => {
  const taken = new Set(there.map(({ name }) => name));

  const nameAt = (turn: number) => {
    const end = turn === 1 ? "-restored" : `-restored-${turn}`;
    const start = from.slice(0, NAME_LENGTH - end.length).replace(/-$/u, "");

    return `${start}${end}`;
  };

  let turn = 1;

  while (taken.has(nameAt(turn))) {
    turn += 1;
  }

  return nameAt(turn);
};

const versionsFrom = (version: string) => {
  const known = DATABASE_VERSIONS.find((each) => each === version);

  return known === undefined
    ? DATABASE_VERSIONS
    : DATABASE_VERSIONS.slice(DATABASE_VERSIONS.indexOf(known));
};

const NO_PROJECTS: readonly string[] = [];

const restoreText = (without: readonly string[]) => {
  if (without.length === 0) {
    return "Restore";
  }

  return without.length === 1
    ? `Restore without ${without[0]}`
    : `Restore without ${without.length} projects`;
};

interface RestoreFormProps {
  dump: string;
  from: Pick<FleetDatabase, "machine" | "name" | "version">;
  machines: readonly Machine[];
  onCancel?: () => void;
  /** The version to start from, or the dump's own. */
  version?: DatabaseVersion;
  /** The projects to leave out of the dump, which come back empty. */
  without?: readonly string[];
}

/**
 * Makes a new database from a dump of `from`, under a name the person picks, on the dump's version
 * or a newer one. Then it leads to the new database's page, which shows how that goes.
 */
export const RestoreForm = ({
  dump,
  from,
  machines,
  onCancel,
  version: first,
  without = NO_PROJECTS,
}: RestoreFormProps) => {
  const id = useId();
  const { act, busy, refused } = useAct();
  const { machine } = from;

  const there = databasesIn(machines).filter(
    (each) => each.machine === machine
  );

  const [name, setName] = useState(() => freeName(from.name, there));
  const versions = versionsFrom(from.version);

  const [version, setVersion] = useState<DatabaseVersion>(
    first ?? versions[0] ?? DATABASE_VERSIONS[0]
  );

  const isSending = busy !== null;
  const problem = isSending ? null : nameProblem(name, there);

  const send = async () => {
    const database = { machine, name };
    const asked = { dump, version, without, from: from.name };
    const here = window.location.hash;

    const taken = await act({
      ask: async () => {
        rememberRestore(database, asked);

        return await requestRestore(database, asked);
      },
      of: name,
      shows: (snapshot) => databaseNamed(snapshot.machines, database) !== null,
    });

    if (taken && window.location.hash === here) {
      router.navigate({ ...database, kind: "database", tab: "overview" });
    }
  };

  return (
    <form
      className={`flex flex-col gap-3 ${ARRIVE}`}
      onSubmit={(event) => {
        event.preventDefault();

        if (problem === null && !isSending) {
          void send();
        }
      }}
    >
      <Input
        id={id}
        label="Name of the new database"
        onChange={(next) => {
          setName(next.trim());
        }}
        placeholder={`${from.name}-restored`}
        problem={problem ?? undefined}
        shown
        value={name}
      />
      {versions.length < 2 ? null : (
        <div className="flex flex-wrap items-center gap-3">
          <Select
            className={TOOL_SELECT}
            label="Version"
            labelShown
            onChoose={(next) => {
              const chosen = versions.find((each) => each === next);

              if (chosen !== undefined) {
                setVersion(chosen);
              }
            }}
            options={versions.map((each) => ({
              label: `PostgreSQL ${each}`,
              value: each,
            }))}
            value={version}
          />
        </div>
      )}
      <ActionRow
        note={
          <RefusedOr refused={refused}>
            {`Nothing that runs is changed. ${from.name} and its projects stay as they are, and you connect projects to the new one when it is up.`}
          </RefusedOr>
        }
      >
        {onCancel === undefined ? null : (
          <button
            className={ACTION}
            disabled={isSending}
            onClick={onCancel}
            type="button"
          >
            Cancel
          </button>
        )}
        <button
          aria-busy={isSending}
          className={PRIMARY}
          disabled={isSending || problem !== null}
          type="submit"
        >
          <BusyLabel
            busy={isSending}
            idle={restoreText(without)}
            working="Asking…"
          />
        </button>
      </ActionRow>
    </form>
  );
};

const listed = (names: readonly string[]) =>
  names.length < 2
    ? names.join("")
    : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;

interface LeaveOutProps {
  database: FleetDatabase;
  machines: readonly Machine[];
}

const sourcesOf = (database: FleetDatabase, machines: readonly Machine[]) =>
  databasesIn(machines).flatMap((each) => {
    const { backup, machine, name, version } = each;
    const dumps = backup?.dumps ?? [];

    const isOther = machine === database.machine && name !== database.name;

    return isOther && canRestore(each) && dumps.length > 0
      ? [{ dumps, name, version }]
      : [];
  });

interface PickSourceProps extends LeaveOutProps {
  sources: ReturnType<typeof sourcesOf>;
  without: readonly string[];
}

const PickSource = ({
  database,
  machines,
  sources,
  without,
}: PickSourceProps) => {
  const [picked, setPicked] = useState("");
  const [pickedDump, setPickedDump] = useState("");
  const source = sources.find(({ name }) => name === picked) ?? sources.at(0);
  const dumps = source?.dumps ?? [];
  const dump = dumps.find(({ id }) => id === pickedDump) ?? dumps.at(0);

  if (source === undefined || dump === undefined) {
    return null;
  }

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <Select
          className={TOOL_SELECT}
          label="Dump of"
          labelShown
          onChoose={setPicked}
          options={sources.map(({ name }) => ({ label: name, value: name }))}
          value={source.name}
        />
        <Select
          className={TOOL_SELECT}
          label="From"
          labelShown
          onChoose={setPickedDump}
          options={dumps.map(({ at, id }) => ({
            label: exactTime(at),
            value: id,
          }))}
          value={dump.id}
        />
      </div>
      <RestoreForm
        dump={dump.id}
        from={{ ...source, machine: database.machine }}
        key={source.name}
        machines={machines}
        without={without}
      />
    </>
  );
};

/**
 * A restore again without the projects whose dumps the machine could not read, under a new name.
 * The machine does not report which dump a database was made from, so after the page was loaded
 * anew the person says it.
 */
export const LeaveOut = ({ database, machines }: LeaveOutProps) => {
  const known = restoreOf(database);
  const left = unreadIn(database.last);
  const without = [...new Set([...(known?.without ?? []), ...left])];
  const sources = known === null ? sourcesOf(database, machines) : [];

  const source =
    known === null
      ? null
      : databaseNamed(machines, {
          machine: database.machine,
          name: known.from,
        });

  if (known === null && sources.length === 0) {
    return null;
  }

  const those =
    without.length === 1 ? "that project starts" : "those projects start";

  return (
    <div className="border-line flex flex-col gap-3 border-t p-4">
      <p className="max-w-(--measure) text-sm wrap-anywhere">
        {`Restore again without ${listed(without)}? The rest comes back, and ${those} empty in it. It needs another name, or this one removed first.`}
      </p>
      {known === null ? (
        <PickSource
          database={database}
          machines={machines}
          sources={sources}
          without={without}
        />
      ) : (
        <RestoreForm
          dump={known.dump}
          from={{
            machine: database.machine,
            name: known.from,
            version: source?.version ?? database.version,
          }}
          key={known.from}
          machines={machines}
          version={known.version}
          without={without}
        />
      )}
    </div>
  );
};

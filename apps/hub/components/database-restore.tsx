"use client";

import { useId, useRef, useState } from "react";

import { useFocusBack } from "@/components/actions";
import { RefusedOr, useAct } from "@/components/database-acts";
import { ActionRow, ARRIVE, Input } from "@/components/form";
import { ACTION, BusyLabel, PRIMARY } from "@/components/frame";
import { Select } from "@/components/select";
import { TOOL_SELECT } from "@/components/tab-parts";
import { requestRestore } from "@/lib/database-ops";
import {
  DATABASE_VERSIONS,
  databaseNamed,
  databasesIn,
  nameProblem,
  sentName,
} from "@/lib/databases";
import type { DatabaseVersion, FleetDatabase } from "@/lib/databases";
import { freeName, versionsFrom } from "@/lib/from-dump";
import type { Machine } from "@/lib/machines";
import { router } from "@/lib/route";
import { nameIn } from "@/lib/typed-name";

interface RestoreFormProps {
  dump: string;
  from: Pick<FleetDatabase, "machine" | "name" | "version">;
  machines: readonly Machine[];
  onCancel: () => void;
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
}: RestoreFormProps) => {
  const id = useId();
  const { act, busy, refused } = useAct();
  const { machine } = from;

  const there = databasesIn(machines).filter(
    (each) => each.machine === machine
  );

  const [typed, setTyped] = useState(() => freeName(from.name, there));
  const versions = versionsFrom(from.version);

  const [version, setVersion] = useState<DatabaseVersion>(
    versions[0] ?? DATABASE_VERSIONS[0]
  );

  const isSending = busy !== null;
  const button = useRef<HTMLButtonElement>(null);

  useFocusBack(button, isSending);

  const name = nameIn(typed);
  const problem = isSending ? null : nameProblem(name, there);

  const send = async () => {
    const database = { machine, name };
    const here = window.location.hash;

    const taken = await act({
      ask: async () =>
        await requestRestore(database, {
          dump,
          version,
          from: from.name,
          without: [],
        }),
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
        onChange={setTyped}
        placeholder={`${from.name}-restored`}
        problem={problem ?? undefined}
        sent={sentName(typed)}
        shown
        value={typed}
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
        <button
          className={ACTION}
          disabled={isSending}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button
          aria-busy={isSending}
          className={PRIMARY}
          disabled={isSending || problem !== null}
          ref={button}
          type="submit"
        >
          <BusyLabel busy={isSending} idle="Restore" working="Asking…" />
        </button>
      </ActionRow>
    </form>
  );
};

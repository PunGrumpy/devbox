"use client";

import { useId } from "react";

import { useFocusBack } from "@/components/actions";
import { RefusedOr } from "@/components/database-acts";
import type { useAct } from "@/components/database-acts";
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
  unseenText,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { freeName, versionsFrom } from "@/lib/from-dump";
import type { DumpDraft } from "@/lib/from-dump";
import type { Machine } from "@/lib/machines";
import { router } from "@/lib/route";
import { nameIn } from "@/lib/typed-name";

interface RestoreFormProps {
  /** Held by what opens the form, which outlives it: its machine can go offline and come back. */
  acts: ReturnType<typeof useAct>;
  draft: DumpDraft;
  dump: string;
  from: Pick<FleetDatabase, "machine" | "name" | "version">;
  machines: readonly Machine[];
  onCancel: () => void;
  onDraft: (draft: DumpDraft) => void;
}

/**
 * Makes a new database from a dump of `from`, under a name the person picks, on the dump's version
 * or a newer one. Then it leads to the new database's page, which shows how that goes.
 */
export const RestoreForm = ({
  acts: { act, busy, standOf },
  draft,
  dump,
  from,
  machines,
  onCancel,
  onDraft,
}: RestoreFormProps) => {
  const id = useId();
  const { machine } = from;

  const there = databasesIn(machines).filter(
    (each) => each.machine === machine
  );

  const typed = draft.name ?? freeName(from.name, there);
  const versions = versionsFrom(from.version);
  const version = draft.version ?? versions[0] ?? DATABASE_VERSIONS[0];

  const isSending = busy !== null;

  useFocusBack(isSending);

  const name = nameIn(typed);
  const problem = isSending ? null : nameProblem(name, there);
  const { isTaken, refused } = standOf(name);
  const isOff = isSending || problem !== null || isTaken;

  const send = async () => {
    const database = { machine, name };
    const isHere = router.stay();

    const done = await act({
      ask: async () =>
        await requestRestore(database, {
          dump,
          version,
          from: from.name,
          without: [],
        }),
      of: name,
      shows: (snapshot) => databaseNamed(snapshot.machines, database) !== null,
      unseen: unseenText(database),
    });

    if (done === "shown" && isHere()) {
      router.navigate({ ...database, kind: "database", tab: "overview" });
    }
  };

  return (
    <form
      className={`flex flex-col gap-3 ${ARRIVE}`}
      onSubmit={(event) => {
        event.preventDefault();

        if (!isOff) {
          void send();
        }
      }}
    >
      <Input
        id={id}
        label="Name of the new database"
        onChange={(next) => {
          onDraft({ ...draft, name: next });
        }}
        placeholder={`${from.name}-restored`}
        problem={problem ?? undefined}
        readOnly={isSending}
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
                onDraft({ ...draft, version: chosen });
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
          disabled={isOff}
          type="submit"
        >
          <BusyLabel busy={isSending} idle="Restore" working="Asking…" />
        </button>
      </ActionRow>
    </form>
  );
};

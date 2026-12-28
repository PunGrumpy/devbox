"use client";

import { useRef, useState } from "react";

import { useFocusNext } from "@/components/actions";
import {
  ActButton,
  RefusedOr,
  useAct,
  useDump,
} from "@/components/database-acts";
import { RestoreForm } from "@/components/database-restore";
import { DocsLink } from "@/components/docs-link";
import { CardFoot, Panel, SMALL_ACTION } from "@/components/frame";
import { RunMark, SeverityMark } from "@/components/mark";
import { Clipped } from "@/components/popover";
import { When } from "@/components/when";
import { exactTime } from "@/lib/activity";
import {
  backupKind,
  canRestore as hasRestore,
  databaseWorkedAt,
  isFree,
} from "@/lib/databases";
import type { FleetDatabase } from "@/lib/databases";
import { NO_DUMP_DRAFT } from "@/lib/from-dump";
import type { Machine } from "@/lib/machines";
import { ACT_WORDS } from "@/lib/project-acts";

interface BackupsProps {
  canDump: boolean;
  canRestore: boolean;
  database: FleetDatabase;
  machines: readonly Machine[];
  now: number;
}

const Failed = ({ database, now }: Pick<BackupsProps, "database" | "now">) => {
  const worked = databaseWorkedAt(database);
  const last = database.backup?.last;

  return (
    <span className="text-fg flex items-start gap-2">
      <SeverityMark severity="warning" />
      <span className="min-w-0 wrap-anywhere">
        The last backup failed
        {last?.last === "failed" ? (
          <>
            {" "}
            <When at={last.at} now={now} />
          </>
        ) : null}
        .{" "}
        {worked === null ? (
          "None has worked yet."
        ) : (
          <>
            The last one that worked was <When at={worked} now={now} />.
          </>
        )}{" "}
        Run{" "}
        <code className="font-mono text-xs">sudo journalctl -u devboxd</code>
        {` on ${database.machine} to see why.`}
      </span>
    </span>
  );
};

const Last = ({ database, now }: Pick<BackupsProps, "database" | "now">) => {
  const { backup } = database;

  if (backup?.running === true) {
    return (
      <span className="flex items-center gap-2">
        <RunMark status="running" />
        Backing up now.
      </span>
    );
  }

  if (backup?.last.last === "failed") {
    return <Failed database={database} now={now} />;
  }

  return backup?.last.last === "ok" ? (
    <>
      Backed up <When at={backup.last.at} now={now} />.
    </>
  ) : (
    "Not backed up yet. The first backup starts by itself within minutes."
  );
};

const DumpRow = ({
  canRestore,
  database,
  dump: { at, id },
  machines,
  now,
}: Omit<BackupsProps, "canDump"> & {
  dump: { readonly at: string; readonly id: string };
}) => {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(NO_DUMP_DRAFT);
  const acts = useAct();
  const restore = useRef<HTMLButtonElement>(null);

  useFocusNext(restore, open);

  const close = () => {
    setOpen(false);
    setDraft(NO_DUMP_DRAFT);
    acts.forget();
  };

  return (
    <li className="flex flex-col gap-4 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        <span className="min-w-0 flex-1 basis-40">
          <time className="tabular-nums" dateTime={at}>
            {exactTime(at)}
          </time>
        </span>
        <span className="text-muted flex min-w-0 items-center gap-4">
          <When at={at} now={now} />
          <Clipped className="max-w-24 font-mono text-xs">{id}</Clipped>
        </span>
        {canRestore && hasRestore(database) ? (
          <button
            aria-expanded={open}
            aria-label={`Restore the dump of ${exactTime(at)}`}
            className={`${SMALL_ACTION} ml-auto`}
            disabled={acts.busy !== null}
            onClick={() => {
              if (open) {
                close();
              } else {
                setOpen(true);
              }
            }}
            ref={restore}
            type="button"
          >
            Restore
          </button>
        ) : null}
      </div>
      {open && canRestore ? (
        <RestoreForm
          acts={acts}
          draft={draft}
          dump={id}
          from={database}
          machines={machines}
          onCancel={close}
          onDraft={setDraft}
        />
      ) : null}
    </li>
  );
};

const Ready = ({
  canDump,
  canRestore,
  database,
  machines,
  now,
}: BackupsProps) => {
  const { busy, refused, start } = useDump(database);
  const dumps = database.backup?.dumps ?? [];

  return (
    <>
      <Panel
        flush
        foot={
          <CardFoot
            note={
              <RefusedOr refused={refused}>
                <Last database={database} now={now} />
              </RefusedOr>
            }
          >
            {canDump ? (
              <ActButton
                busy={busy}
                disabled={!isFree(database)}
                idle={ACT_WORDS["back-up"].idle}
                onAct={start}
                working={ACT_WORDS["back-up"].busy}
              />
            ) : undefined}
          </CardFoot>
        }
        meta={String(dumps.length)}
        title="Dumps"
      >
        {dumps.length === 0 ? (
          <p className="text-muted p-4 text-sm">
            No dump yet. One that no project was ever connected to has nothing
            to dump.
          </p>
        ) : (
          <ul className="divide-line flex flex-col divide-y">
            {dumps
              .toSorted((a, b) => Date.parse(b.at) - Date.parse(a.at))
              .map((dump) => (
                <DumpRow
                  canRestore={canRestore}
                  database={database}
                  dump={dump}
                  key={dump.id}
                  machines={machines}
                  now={now}
                />
              ))}
          </ul>
        )}
      </Panel>
      <p className="text-muted max-w-(--measure) text-sm">
        {database.machine} makes a dump each night, so a restore can lose up to
        a day of changes. Every restore makes a new database, and changes
        nothing that runs.{" "}
        <DocsLink to="databases.md#back-it-up">How long each is kept</DocsLink>
      </p>
    </>
  );
};

/**
 * How a database is backed up: the dumps its machine can restore, how the last backup went, and the
 * way to make one now. A machine that backs none up says whether it is too old or was never set up.
 */
export const DatabaseBackups = (props: BackupsProps) => {
  const { database } = props;
  const kind = backupKind(database);

  if (kind === "ready") {
    return <Ready {...props} />;
  }

  return (
    <Panel title="Dumps">
      <p className="text-muted max-w-(--measure) text-sm leading-normal wrap-anywhere">
        {kind === "old" ? (
          `The devboxd on ${database.machine} is from before it backed databases up, so this one has no backup. Backups need a newer one than that.`
        ) : (
          <>
            {`${database.machine} backs no database up. Root sets backups up once, on the machine, and then each database is backed up every night. `}
            <DocsLink to="projects.md#set-it-up">Set it up</DocsLink>
          </>
        )}
      </p>
    </Panel>
  );
};

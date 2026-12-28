"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";

import { Ask, useAnchor, useFocusNext } from "@/components/actions";
import { ActButton, RefusedOr, useAct } from "@/components/database-acts";
import { DocsLink } from "@/components/docs-link";
import { ActionRow, ARRIVE } from "@/components/form";
import {
  ACTION,
  PRIMARY,
  SMALL_ACTION,
  SMALL_ACTION_LINK,
} from "@/components/frame";
import { RunMark, SeverityMark } from "@/components/mark";
import { MoreMenu } from "@/components/more-menu";
import { PageLink } from "@/components/page-link";
import { RunLog } from "@/components/run-log";
import { Select } from "@/components/select";
import { TOOL_SELECT } from "@/components/tab-parts";
import { exactTime } from "@/lib/activity";
import { formatBytes, machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import {
  lastRunAt,
  MEMORY_ACTS,
  memoryActsOn,
  restoredFolder,
  turnOffQuestion,
} from "@/lib/memory-backups";
import type { MemoryAct } from "@/lib/memory-backups";
import { requestMemoryBackup, requestTurnOff } from "@/lib/memory-ops";
import {
  getServerRestorings,
  isRestoring,
  restoringStore,
} from "@/lib/restoring";
import type { Restoring } from "@/lib/restoring";
import { hrefOf, router } from "@/lib/route";
import { getServerTurnings, isTurning, turningOnStore } from "@/lib/turning-on";

/** What this page turns on, by machine. */
export const useTurnings = () =>
  useSyncExternalStore(
    turningOnStore.subscribe,
    turningOnStore.getTurnings,
    getServerTurnings
  );

const useRestoring = (machine: string) =>
  useSyncExternalStore(
    restoringStore.subscribe,
    restoringStore.getRestorings,
    getServerRestorings
  ).get(machine);

/**
 * What a row can have `machine` do about the backups of what its agents remember, one act at a time:
 * which is on its way, and why the machine did not do the last one.
 */
export const useMemoryActs = (machine: Machine) => {
  const { act, busy, forget, refused } = useAct();
  const turning = useTurnings().get(machine.name);
  const { backupSetup, name } = machine;
  const was = lastRunAt(machine);
  const isRunning = backupSetup?.running === true;

  const isOn = (which: MemoryAct) =>
    busy === which || (which === "turn-on" && isTurning(turning));

  return {
    backUp: () => {
      void act({
        ask: async () => await requestMemoryBackup(name),
        of: "back-up",
        shows: ({ machines }) => {
          const now = machineNamed(machines, name);

          return (
            now?.backupSetup?.running === true ||
            (now !== null && lastRunAt(now) !== was)
          );
        },
      });
    },
    busy:
      (["back-up", "turn-off", "turn-on"] as const).find((which) =>
        isOn(which)
      ) ?? null,
    refused: isRunning ? null : refused,
    turnOff: () => {
      void act({
        ask: async () => await requestTurnOff(name),
        of: "turn-off",
        shows: ({ machines }) =>
          machineNamed(machines, name)?.backupSetup?.off === true,
      });
    },
    turnOn: () => {
      forget();
      turningOnStore.turnOn([{ machine: { name }, place: null, was }]);
    },
  };
};

type MemoryActs = ReturnType<typeof useMemoryActs>;

const setupHref = (machine: string) =>
  hrefOf({ kind: "backup-setup", machine });

interface MemoryMendingProps {
  acts: MemoryActs;
  machine: Machine;
  mend: MemoryAct | null;
}

/** What mends what a row says of these backups, as the row's one button. */
export const MemoryMending = ({ acts, machine, mend }: MemoryMendingProps) => {
  if (mend === "set-up") {
    return (
      <PageLink className={SMALL_ACTION_LINK} href={setupHref(machine.name)}>
        {MEMORY_ACTS[mend].idle}
      </PageLink>
    );
  }

  if (mend !== "back-up" && mend !== "turn-on") {
    return null;
  }

  return (
    <ActButton
      busy={acts.busy === mend}
      className={SMALL_ACTION}
      disabled={acts.busy !== null}
      idle={MEMORY_ACTS[mend].idle}
      onAct={mend === "back-up" ? acts.backUp : acts.turnOn}
      working={MEMORY_ACTS[mend].busy}
    />
  );
};

interface MemoryMenuProps {
  acts: MemoryActs;
  /** Whether the row answers a restore under it, which gives focus back here once it is closed. */
  isAnswering: boolean;
  machine: Machine;
  onRestore: () => void;
  /** The act the row has a button for. */
  shown: MemoryAct | null;
}

/** Everything else a row can do about these backups, at the row's end. */
export const MemoryMenu = ({
  acts,
  isAnswering,
  machine,
  onRestore,
  shown,
}: MemoryMenuProps) => {
  const { attach, element, ref } = useAnchor();
  const [asking, setAsking] = useState(false);
  const restoring = useRestoring(machine.name);
  const { name } = machine;
  const { busy } = acts;
  const isBusy = busy !== null && busy !== shown;

  useFocusNext(ref, asking || isBusy);
  useFocusNext(ref, isAnswering);
  useFocusNext(ref, shown !== null);

  const change = () => {
    router.navigate({ kind: "backup-setup", machine: name });
  };

  const starts = {
    "back-up": acts.backUp,
    restore: onRestore,
    "set-up": change,
    "turn-off": () => {
      setAsking(true);
    },
    "turn-on": acts.turnOn,
    change,
  } satisfies Record<MemoryAct, () => void>;

  return (
    <>
      <MoreMenu
        asking={asking}
        busy={isBusy}
        choices={memoryActsOn(machine).flatMap((act) =>
          act === shown
            ? []
            : [
                {
                  disabled:
                    busy !== null ||
                    (act === "restore" && isRestoring(restoring)),
                  key: act,
                  label: MEMORY_ACTS[act].idle,
                  onSelect: starts[act],
                },
              ]
        )}
        name={`the backups on ${name}`}
        onTakeBack={() => {
          setAsking(false);
        }}
        ref={attach}
      />
      <Ask
        anchor={element}
        confirmLabel={MEMORY_ACTS["turn-off"].idle}
        message={turnOffQuestion(name)}
        onCancel={() => {
          setAsking(false);
        }}
        onConfirm={() => {
          setAsking(false);
          acts.turnOff();
        }}
        open={asking}
        sending={isBusy}
      />
    </>
  );
};

const snapshotText = (bytes: number | null) =>
  bytes === null ? null : formatBytes(bytes);

interface PickSnapshotProps {
  machine: Machine;
  onClose: () => void;
  refused: string | null;
}

const PickSnapshot = ({ machine, onClose, refused }: PickSnapshotProps) => {
  const [choice, setChoice] = useState(() => {
    const listedNow = machine.backupSetup?.snapshots ?? [];

    return { picked: listedNow.at(0)?.id ?? "", snapshots: listedNow };
  });

  const { picked, snapshots } = choice;

  const cancel = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancel.current?.focus({ preventScroll: true });
  }, []);

  return (
    <form
      className={`flex flex-col gap-3 text-sm ${ARRIVE}`}
      onSubmit={(event) => {
        event.preventDefault();
        void restoringStore.restore(machine.name, picked);
      }}
    >
      <div className="flex flex-wrap items-center gap-3">
        <Select
          className={TOOL_SELECT}
          label="Backup"
          labelShown
          onChoose={(next) => {
            setChoice({ picked: next, snapshots });
          }}
          options={snapshots.map(({ at, bytes, id }) => ({
            label: exactTime(at),
            note: snapshotText(bytes),
            value: id,
          }))}
          value={picked}
        />
      </div>
      <ActionRow
        note={
          <RefusedOr refused={refused}>
            {`${machine.name} puts it in a new folder in its home folder. Nothing that is there now changes.`}
          </RefusedOr>
        }
      >
        <button className={ACTION} onClick={onClose} ref={cancel} type="button">
          Cancel
        </button>
        <button className={PRIMARY} disabled={picked === ""} type="submit">
          {MEMORY_ACTS.restore.idle}
        </button>
      </ActionRow>
    </form>
  );
};

interface RestoreEndedProps {
  children: ReactNode;
  machine: string;
  onClose: () => void;
  run: string;
}

const RestoreEnded = ({
  children,
  machine,
  onClose,
  run,
}: RestoreEndedProps) => {
  const [isRead, setIsRead] = useState(false);

  return (
    <div className="flex flex-col gap-3 text-sm leading-normal">
      {children}
      <div className="flex flex-wrap gap-2">
        <button
          aria-expanded={isRead}
          className={SMALL_ACTION}
          onClick={() => {
            setIsRead(!isRead);
          }}
          type="button"
        >
          {isRead ? "Hide the log" : "See the log"}
        </button>
        <button className={SMALL_ACTION} onClick={onClose} type="button">
          Close
        </button>
      </div>
      {isRead ? <RunLog machine={machine} run={run} tail={[]} /> : null}
    </div>
  );
};

interface RestoreSaidProps {
  machine: Machine;
  onClose: () => void;
  restoring: Restoring | undefined;
}

const RestoreSaid = ({ machine, onClose, restoring }: RestoreSaidProps) => {
  const { name } = machine;

  switch (restoring?.phase) {
    case "asking":
    case "going": {
      return (
        <div className="flex flex-col gap-1 text-sm">
          <output className="flex items-center gap-2">
            <RunMark status="running" />
            {restoring.phase === "going"
              ? `${name} restores it now. You can leave this page meanwhile.`
              : `Asking ${name} to restore it.`}
          </output>
          {restoring.phase === "going" && restoring.trouble !== null ? (
            <p className="text-muted text-xs wrap-anywhere">
              {`The hub cannot say how it goes just now: ${restoring.trouble}`}
            </p>
          ) : null}
        </div>
      );
    }

    case "done": {
      return (
        <RestoreEnded machine={name} onClose={onClose} run={restoring.run}>
          <output className="wrap-anywhere">
            Restored into{" "}
            <code className="font-mono text-xs">
              {restoredFolder(restoring.run)}
            </code>
            {` on ${name}. `}
            <span className="text-muted">
              Each file is there under its whole path, and nothing else changed.
              Stop the agents, then copy back what you need.
            </span>{" "}
            <DocsLink to="backup.md#restore">How to put it back</DocsLink>
          </output>
        </RestoreEnded>
      );
    }

    case "failed": {
      return (
        <RestoreEnded machine={name} onClose={onClose} run={restoring.run}>
          <p className="flex items-start gap-2" role="alert">
            <SeverityMark severity="urgent" />
            <span className="min-w-0 wrap-anywhere">
              {`${name} did not restore the whole backup. `}
              <span className="text-muted">
                {`Nothing in use changed. The log says why. Delete ${restoredFolder(restoring.run)} if it is there, then try again.`}
              </span>
            </span>
          </p>
        </RestoreEnded>
      );
    }

    case "refused":
    case undefined: {
      return (
        <PickSnapshot
          machine={machine}
          onClose={onClose}
          refused={restoring?.message ?? null}
        />
      );
    }

    default: {
      return restoring satisfies never;
    }
  }
};

const isAsked = (restoring: Restoring | undefined) =>
  restoring !== undefined && restoring.phase !== "refused";

/**
 * Restoring a backup of what a machine's agents remember, under its row: which one, then how it goes,
 * then the folder it is in and what to do with it.
 */
export const useMemoryRestore = (machine: Machine) => {
  const answer = useRef<HTMLDivElement>(null);
  const [isOpen, setIsOpen] = useState(false);
  const restoring = useRestoring(machine.name);

  useFocusNext(answer, isOpen && !isAsked(restoring));

  return {
    open: () => {
      restoringStore.forget(machine.name);
      setIsOpen(true);
    },
    panel:
      isOpen || restoring !== undefined ? (
        <div className="outline-none" ref={answer} tabIndex={-1}>
          <RestoreSaid
            machine={machine}
            onClose={() => {
              restoringStore.forget(machine.name);
              setIsOpen(false);
            }}
            restoring={restoring}
          />
        </div>
      ) : null,
  };
};

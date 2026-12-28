"use client";

import { useRef, useState } from "react";

import { useFocusNext } from "@/components/actions";
import { SystemMark } from "@/components/brand";
import { RefusedOr } from "@/components/database-acts";
import { BusyLabel, SMALL_ACTION } from "@/components/frame";
import { RunMark, SeverityMark } from "@/components/mark";
import { useMemoryActs } from "@/components/memory-acts";
import { Clipped } from "@/components/popover";
import { RunLog } from "@/components/run-log";
import { StepBar } from "@/components/steps";
import type { StepState } from "@/lib/deploy";
import type { Machine } from "@/lib/machines";
import { MEMORY_ACTS, SETUP_PARTS } from "@/lib/memory-backups";
import { isTurning, turningShown } from "@/lib/turning-on";
import type { Turning } from "@/lib/turning-on";

const stateOf = (index: number, done: number, failed: boolean) => {
  if (index < done) {
    return "done" satisfies StepState;
  }

  if (index > done) {
    return failed
      ? ("unreached" satisfies StepState)
      : ("waiting" satisfies StepState);
  }

  return failed ? ("failed" satisfies StepState) : ("now" satisfies StepState);
};

interface BarsProps {
  done: number;
  failed: boolean;
}

const Bars = ({ done, failed }: BarsProps) => (
  <ol className="grid grid-cols-4 gap-2">
    {SETUP_PARTS.map(({ key, name }, index) => {
      const state = stateOf(index, done, failed);

      return (
        <li
          aria-current={state === "now" ? "step" : undefined}
          className="flex min-w-0 flex-col gap-1"
          key={key}
        >
          <StepBar state={state} />
          <span
            className={`text-xs ${state === "failed" || state === "now" ? "text-fg" : "text-muted"}`}
          >
            {name}
          </span>
        </li>
      );
    })}
  </ol>
);

interface AgainProps {
  busy: boolean;
  idle: string;
  name: string;
  onAgain: () => void;
  working: string;
}

const Again = ({ busy, idle, name, onAgain, working }: AgainProps) => (
  <button
    aria-busy={busy}
    aria-disabled={busy}
    aria-label={`${idle} on ${name}`}
    className={SMALL_ACTION}
    onClick={() => {
      if (!busy) {
        onAgain();
      }
    }}
    type="button"
  >
    <BusyLabel busy={busy} idle={idle} working={working} />
  </button>
);

type Shown = ReturnType<typeof turningShown>;

const Troubled = ({ trouble }: { trouble: NonNullable<Shown["trouble"]> }) => (
  <p className="leading-normal wrap-anywhere" role="alert">
    {trouble.why}
    {trouble.next === "" ? null : (
      <span className="text-muted"> {trouble.next}</span>
    )}
  </p>
);

const FirstAgain = ({ machine }: { machine: Machine }) => {
  const { backUp: handleAgain, busy, refused } = useMemoryActs(machine);
  const { busy: working, idle } = MEMORY_ACTS["back-up"];

  return (
    <>
      {refused === null ? null : (
        <RefusedOr refused={refused}>{null}</RefusedOr>
      )}
      <div className="flex">
        <Again
          busy={busy !== null}
          idle={idle}
          name={machine.name}
          onAgain={handleAgain}
          working={working}
        />
      </div>
    </>
  );
};

interface SetupAgainProps {
  busy: boolean;
  name: string;
  onAgain: () => void;
  run: string | null;
}

const SetupAgain = ({ busy, name, onAgain, run }: SetupAgainProps) => {
  const [isRead, setIsRead] = useState(false);
  const log = busy ? null : run;

  return (
    <>
      <div className="flex flex-wrap gap-2">
        <Again
          busy={busy}
          idle="Try again"
          name={name}
          onAgain={() => {
            setIsRead(false);
            onAgain();
          }}
          working={MEMORY_ACTS["turn-on"].busy}
        />
        {log === null ? null : (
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
        )}
      </div>
      {isRead && log !== null ? (
        <RunLog machine={name} run={log} tail={[]} />
      ) : null}
    </>
  );
};

const Head = ({
  machine,
  shown: { done, said, trouble },
}: {
  machine: Machine;
  shown: Shown;
}) => (
  <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1">
    <span className="flex min-w-0 flex-1 basis-40 items-center gap-3">
      <SystemMark machine={machine} />
      <Clipped>{machine.name}</Clipped>
    </span>
    <span
      className={`flex items-center gap-2 ${trouble === null ? "text-muted" : "text-fg"}`}
    >
      {trouble === null ? (
        <RunMark status={done < SETUP_PARTS.length ? "running" : "done"} />
      ) : (
        <SeverityMark severity="urgent" />
      )}
      {said}
    </span>
  </div>
);

interface TurningRowProps {
  machine: Machine;
  onAgain: () => void;
  turning: Turning;
}

const TurningRow = ({ machine, onAgain, turning }: TurningRowProps) => {
  const row = useRef<HTMLLIElement>(null);
  const [isAsked, setIsAsked] = useState(false);
  const shown = turningShown(turning, machine);
  const { done, run, trouble } = shown;
  const isGoing = isTurning(turning);
  const isStopped = trouble !== null && turning.phase !== "on";
  const canAgain = isStopped || (isAsked && isGoing);

  useFocusNext(row, canAgain || trouble !== null);

  return (
    <li
      className="flex flex-col gap-3 px-4 py-3 text-sm outline-none"
      ref={row}
      tabIndex={-1}
    >
      <Head machine={machine} shown={shown} />
      <Bars done={done} failed={trouble !== null} />
      {turning.phase === "going" && turning.trouble !== null ? (
        <p className="text-muted text-xs wrap-anywhere">
          {`The hub cannot say how it goes just now: ${turning.trouble} ${machine.name} goes on by itself.`}
        </p>
      ) : null}
      {trouble === null ? null : <Troubled trouble={trouble} />}
      {canAgain ? (
        <SetupAgain
          busy={isGoing}
          name={machine.name}
          onAgain={() => {
            setIsAsked(true);
            onAgain();
          }}
          run={run}
        />
      ) : null}
      {trouble !== null && turning.phase === "on" ? (
        <FirstAgain machine={machine} />
      ) : null}
    </li>
  );
};

interface TurningRowsProps {
  machines: readonly Machine[];
  onAgain: (machine: Machine) => void;
  turnings: ReadonlyMap<string, Turning>;
}

/** Each machine whose backups are being turned on, how far it is, and what to do where it stopped. */
export const TurningRows = ({
  machines,
  onAgain,
  turnings,
}: TurningRowsProps) => (
  <ul className="edge rounded-panel divide-line flex min-w-0 flex-col divide-y">
    {machines.map((machine) => {
      const turning = turnings.get(machine.name);

      return turning === undefined ? null : (
        <TurningRow
          key={machine.name}
          machine={machine}
          onAgain={() => {
            onAgain(machine);
          }}
          turning={turning}
        />
      );
    })}
  </ul>
);

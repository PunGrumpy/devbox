"use client";

import { useEffect, useState } from "react";

import { ServiceMark } from "@/components/brand";
import { ACTION, BusyLabel, EmptyCard } from "@/components/frame";
import { OpsNote } from "@/components/host";
import { LogView } from "@/components/log-view";
import { SeverityMark } from "@/components/mark";
import { RoleNote } from "@/components/role";
import { Select } from "@/components/select";
import { Notice, TabSection, TOOL_SELECT } from "@/components/tab-parts";
import type { DaemonHub } from "@/lib/commands";
import {
  allowedOps,
  canReadJournal,
  JOURNAL_LINES,
  mayReadJournal,
} from "@/lib/host";
import { EMPTY_LOG } from "@/lib/install";
import type { Host, Machine } from "@/lib/machines";
import { journalNote, requestJournal } from "@/lib/ops";
import type { Journal as JournalAnswer } from "@/lib/ops";
import { router } from "@/lib/route";
import { serviceRows } from "@/lib/services";
import { markSignedOut } from "@/lib/store";

interface Asked {
  readonly lines: number;
  readonly machine: string;
  readonly turn: number;
  readonly unit: string;
}

type Read =
  | {
      readonly asked: Asked;
      readonly journal: JournalAnswer;
      readonly phase: "read";
    }
  | {
      readonly asked: Asked;
      readonly message: string;
      readonly phase: "refused";
    };

const useJournal = (
  name: string,
  unit: string | null,
  lines: number,
  turn: number
) => {
  const [read, setRead] = useState<Read | null>(null);

  useEffect(() => {
    let live = true;

    const ask = async (asked: Asked) => {
      const outcome = await requestJournal(name, asked.unit, lines);

      if (!live) {
        return;
      }

      if (outcome.ok) {
        setRead({ asked, journal: outcome.value, phase: "read" });
      } else if (outcome.signedOut) {
        markSignedOut();
      } else {
        setRead({ asked, message: outcome.message, phase: "refused" });
      }
    };

    if (unit !== null) {
      void ask({ machine: name, lines, turn, unit });
    }

    return () => {
      live = false;
    };
  }, [lines, name, turn, unit]);

  const last =
    read?.asked.machine === name && read.asked.unit === unit ? read : null;

  return {
    last,
    reading:
      unit !== null &&
      (last?.asked.lines !== lines || last.asked.turn !== turn),
  };
};

interface JournalProps {
  host: Host;
  hub?: DaemonHub | null;
  machine: Machine;
  unit: string | undefined;
}

const unitsOf = (host: Host, machine: Machine, chosen: string | null) => {
  const listed = serviceRows(
    host.services,
    { filter: "all", query: "", sort: "need" },
    { cores: null, memory: null },
    0
  ).flatMap(({ unit }) => (mayReadJournal(machine, unit) ? [unit] : []));

  return chosen === null || listed.includes(chosen)
    ? listed
    : [chosen, ...listed];
};

const optionsOf = (units: readonly string[], chosen: string | null) => [
  ...(chosen === null ? [{ label: "Pick a service", value: "" }] : []),
  ...units.map((value) => ({
    label: value,
    mark: <ServiceMark unit={value} />,
    value,
  })),
];

const Answer = ({
  machine,
  read,
}: {
  machine: string;
  read: Extract<Read, { phase: "read" }>;
}) =>
  read.journal.lines.length === 0 ? (
    <EmptyCard>{`${machine} has no journal for ${read.journal.unit}.`}</EmptyCard>
  ) : (
    <>
      <LogView
        className="max-h-[32rem]"
        empty={`${machine} has no journal for ${read.journal.unit}.`}
        label={`Journal of ${read.journal.unit} on ${machine}`}
        log={{ ...EMPTY_LOG, lines: read.journal.lines }}
        title={
          <>
            {machine}
            <span className="text-muted"> / </span>
            {read.journal.unit}
          </>
        }
      />
      <p aria-live="polite" className="text-muted text-sm">
        {journalNote(read.journal, read.asked.lines)}
      </p>
    </>
  );

const Refused = ({ children }: { children: string }) => (
  <p
    className="text-fg flex items-start gap-3 text-sm leading-normal"
    role="alert"
  >
    <SeverityMark severity="urgent" />
    <span className="min-w-0 flex-1">{children}</span>
  </p>
);

const NothingRead = ({
  chosen,
  unit,
}: {
  chosen: string | null;
  unit: string | undefined;
}) => {
  if (chosen !== null) {
    return (
      <RoleNote
        ask="journal"
        fields={{ unit: chosen }}
        what={`Reading the journal of ${chosen}`}
      >
        T3 Code writes its pairing link there.
      </RoleNote>
    );
  }

  return (
    <EmptyCard>
      {unit === undefined
        ? "Pick a service above to read its journal, or press Logs on a row of the Services tab."
        : `The hub reads the journal of a unit whose name ends in .service, of letters, digits and @ _ . : -, and ${unit} is not one.`}
    </EmptyCard>
  );
};

/**
 * The Logs tab: the journal of one unit, read through the machine's devboxd. The unit is in the
 * address, so a row's Logs link on the Services tab, or the note after Install security updates,
 * opens it here; any name the hub reads is read, listed among the services or not, since the hub
 * checks it again. The person picks another from the services, failed first, and reads the same
 * one again with Read again, which keeps the last lines until the new ones come. It says how many
 * lines came, when the machine cut them, and when the machine has no journal for the unit.
 */
export const Journal = ({ host, hub = null, machine, unit }: JournalProps) => {
  const [lines, setLines] = useState<number>(JOURNAL_LINES[1]);
  const [turn, setTurn] = useState(0);
  const allowed = allowedOps(machine).has("journal");
  const chosen = unit !== undefined && canReadJournal(unit) ? unit : null;
  const units = unitsOf(host, machine, chosen);

  const readable =
    chosen !== null && mayReadJournal(machine, chosen) ? chosen : null;

  const { last, reading } = useJournal(
    machine.name,
    allowed ? readable : null,
    lines,
    turn
  );

  if (!allowed) {
    return (
      <TabSection title="Logs">
        <Notice>
          <OpsNote hub={hub} machine={machine} ops={["journal"]} />
        </Notice>
      </TabSection>
    );
  }

  const choose = (next: string) => {
    if (next === "") {
      return;
    }

    router.navigate({
      kind: "machine",
      name: machine.name,
      tab: "logs",
      unit: next,
    });
  };

  return (
    <TabSection
      action={
        <>
          <Select
            className={`${TOOL_SELECT} max-w-72`}
            label="Service"
            labelShown={false}
            onChoose={choose}
            options={optionsOf(units, chosen)}
            value={chosen ?? ""}
          />
          <Select
            className={TOOL_SELECT}
            label="Lines"
            labelShown={false}
            onChoose={(next) => {
              setLines(Number(next));
            }}
            options={JOURNAL_LINES.map((count) => ({
              label: `Last ${count} lines`,
              value: String(count),
            }))}
            value={String(lines)}
          />
          {readable === null ? null : (
            <button
              aria-busy={reading}
              className={ACTION}
              onClick={() => {
                if (!reading) {
                  setTurn(turn + 1);
                }
              }}
              type="button"
            >
              <BusyLabel busy={reading} idle="Read again" working="Reading…" />
            </button>
          )}
        </>
      }
      meta={chosen ?? undefined}
      title="Logs"
    >
      {readable === null ? <NothingRead chosen={chosen} unit={unit} /> : null}
      {last?.phase === "refused" ? <Refused>{last.message}</Refused> : null}
      {reading && last === null ? (
        <p aria-live="polite" className="text-muted text-sm">
          {`Reading the journal of ${chosen ?? ""}…`}
        </p>
      ) : null}
      {last?.phase === "read" ? (
        <Answer machine={machine.name} read={last} />
      ) : null}
    </TabSection>
  );
};

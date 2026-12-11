"use client";

import { useEffect, useState } from "react";

import { ACTION, EmptyCard } from "@/components/frame";
import { OpsNote } from "@/components/host";
import { LogView } from "@/components/log-view";
import { SeverityMark } from "@/components/mark";
import { Select } from "@/components/select";
import { Notice, TabSection, TOOL_SELECT } from "@/components/tab-parts";
import { allowedOps, canReadJournal, JOURNAL_LINES } from "@/lib/host";
import type { DaemonHub } from "@/lib/host";
import { EMPTY_LOG } from "@/lib/install";
import type { Host, Machine } from "@/lib/machines";
import { journalNote, requestJournal } from "@/lib/ops";
import type { Journal as JournalAnswer } from "@/lib/ops";
import { router } from "@/lib/route";
import { serviceRows } from "@/lib/services";
import { markSignedOut } from "@/lib/store";

type Read =
  | {
      readonly journal: JournalAnswer;
      readonly key: string;
      readonly phase: "read";
    }
  | {
      readonly key: string;
      readonly message: string;
      readonly phase: "refused";
    };

const READING = { phase: "reading" } as const;

const useJournal = (
  name: string,
  unit: string | null,
  lines: number,
  turn: number
) => {
  const [read, setRead] = useState<Read | null>(null);
  const key = unit === null ? null : `${name}\n${unit}\n${lines}\n${turn}`;

  useEffect(() => {
    let live = true;

    const ask = async (wanted: string, asked: string) => {
      const outcome = await requestJournal(name, wanted, lines);

      if (!live) {
        return;
      }

      if (outcome.ok) {
        setRead({ journal: outcome.value, key: asked, phase: "read" });
      } else if (outcome.signedOut) {
        markSignedOut();
      } else {
        setRead({ key: asked, message: outcome.message, phase: "refused" });
      }
    };

    if (unit !== null && key !== null) {
      void ask(unit, key);
    }

    return () => {
      live = false;
    };
  }, [key, lines, name, unit]);

  if (key === null) {
    return null;
  }

  return read?.key === key ? read : READING;
};

interface JournalProps {
  host: Host;
  hub?: DaemonHub | null;
  machine: Machine;
  unit: string | undefined;
}

const unitsOf = (host: Host, chosen: string | null) => {
  const listed = serviceRows(
    host.services,
    { filter: "all", query: "", sort: "need" },
    { cores: null, memory: null },
    0
  ).flatMap(({ unit }) => (canReadJournal(unit) ? [unit] : []));

  return chosen === null || listed.includes(chosen)
    ? listed
    : [chosen, ...listed];
};

const Answer = ({
  lines,
  machine,
  read,
}: {
  lines: number;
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
      <p aria-live="polite" className="text-nav text-muted">
        {journalNote(read.journal, lines)}
      </p>
    </>
  );

/**
 * The Logs tab: the journal of one unit, read through the machine's devboxd. The unit is in the
 * address, so a row's Logs link on the Services tab, or the note after Install security updates,
 * opens it here; any name the hub reads is read, listed among the services or not, since the hub
 * checks it again. The person picks another from the services, failed first, and reads the same
 * one again with Read again. It says how many lines came, when the machine cut them, and when the
 * machine has no journal for the unit.
 */
export const Journal = ({ host, hub = null, machine, unit }: JournalProps) => {
  const [lines, setLines] = useState<number>(JOURNAL_LINES[1]);
  const [turn, setTurn] = useState(0);
  const allowed = allowedOps(machine).has("journal");
  const chosen = unit !== undefined && canReadJournal(unit) ? unit : null;
  const units = unitsOf(host, chosen);
  const read = useJournal(machine.name, allowed ? chosen : null, lines, turn);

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
            options={[
              ...(chosen === null
                ? [{ label: "Pick a service", value: "" }]
                : []),
              ...units.map((value) => ({ label: value, value })),
            ]}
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
          {chosen === null ? null : (
            <button
              className={`${ACTION} h-8 py-0`}
              disabled={read?.phase === "reading"}
              onClick={() => {
                setTurn((last) => last + 1);
              }}
              type="button"
            >
              Read again
            </button>
          )}
        </>
      }
      meta={chosen ?? "Pick a service to read its journal"}
      title="Logs"
    >
      {chosen === null ? (
        <EmptyCard>
          {unit === undefined
            ? "Pick one of its services above, or press Logs on a row of the Services tab."
            : `The hub reads the journal of a unit whose name ends in .service, of letters, digits and @ _ . : -, and ${unit} is not one.`}
        </EmptyCard>
      ) : null}
      {read?.phase === "refused" ? (
        <p
          className="text-nav text-ink flex items-start gap-3 leading-normal"
          role="alert"
        >
          <SeverityMark severity="urgent" />
          <span className="min-w-0 flex-1">{read.message}</span>
        </p>
      ) : null}
      {read?.phase === "reading" ? (
        <p aria-live="polite" className="text-nav text-muted">
          {`Reading the journal of ${chosen ?? ""}…`}
        </p>
      ) : null}
      {read?.phase === "read" ? (
        <Answer lines={lines} machine={machine.name} read={read} />
      ) : null}
    </TabSection>
  );
};

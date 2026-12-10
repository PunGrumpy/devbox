"use client";

import { useEffect, useState } from "react";

import { Section } from "@/components/frame";
import { OpsNote, PanelNote } from "@/components/host";
import { LogView } from "@/components/log-view";
import { SeverityMark } from "@/components/mark";
import { Select } from "@/components/select";
import { allowedOps, JOURNAL_LINES, servicesShown } from "@/lib/host";
import { EMPTY_LOG } from "@/lib/install";
import type { Host, Machine } from "@/lib/machines";
import { journalNote, requestJournal } from "@/lib/ops";
import type { Journal as JournalAnswer } from "@/lib/ops";
import { router } from "@/lib/route";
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

const TRIGGER =
  "edge text-ink text-nav press inline-flex h-7.5 max-w-full min-w-0 items-center gap-1.5 rounded-full pr-2.5 pl-3 [--fill:var(--surface)] not-data-disabled:cursor-pointer not-data-disabled:hover:[--fill:var(--hover)] data-open:[--fill:var(--hover)]";

const useJournal = (name: string, unit: string | null, lines: number) => {
  const [read, setRead] = useState<Read | null>(null);
  const key = unit === null ? null : `${name}\n${unit}\n${lines}`;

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
  machine: Machine;
  unit: string | undefined;
}

/**
 * The Logs tab: the journal of one system service, read through the machine's devboxd when the
 * person picks a unit from its services, failed first. The unit is in the address, so a row's Logs
 * link on the Services tab opens it here. It says how many lines came and when the machine cut them.
 */
export const Journal = ({ host, machine, unit }: JournalProps) => {
  const [lines, setLines] = useState<number>(JOURNAL_LINES[1]);
  const allowed = allowedOps(machine).has("journal");

  const units = servicesShown(host.services, "all", "").map(
    (service) => service.unit
  );

  const chosen = unit !== undefined && units.includes(unit) ? unit : null;
  const read = useJournal(machine.name, allowed ? chosen : null, lines);
  const lost = unit !== undefined && chosen === null;

  if (!allowed) {
    return (
      <Section title="Logs">
        <PanelNote>
          {`The hub reads a service's journal only where root on ${machine.name} allows it.`}
        </PanelNote>
        <OpsNote machine={machine} />
      </Section>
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
    <Section
      controls={
        <>
          <Select
            className={`${TRIGGER} max-w-72`}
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
            className={TRIGGER}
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
        </>
      }
      note={chosen ?? "Pick a service to read its journal"}
      title="Logs"
    >
      {chosen === null ? (
        <PanelNote>
          {lost
            ? `${machine.name} reports no service named ${unit}.`
            : "Pick one of its services above, or press Logs on a row of the Services tab."}
        </PanelNote>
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
        <>
          <p aria-live="polite" className="text-nav text-soft">
            {journalNote(read.journal, lines)}
          </p>
          <LogView
            className="max-h-[32rem]"
            empty="The journal holds no line for this service."
            label={`Journal of ${read.journal.unit} on ${machine.name}`}
            log={{ ...EMPTY_LOG, lines: read.journal.lines }}
          />
        </>
      ) : null}
    </Section>
  );
};

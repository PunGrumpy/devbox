import { Fragment } from "react";

import { Badge, Dot } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { SEVERITY_LABEL } from "@/lib/attention";
import type { Severity } from "@/lib/attention";
import { missingWords } from "@/lib/drift";
import { LEVEL_WORD } from "@/lib/machines";
import type { Level } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { linesOf } from "@/lib/table";
import type { Fact, Row } from "@/lib/table";

const FACT_CLASS = {
  high: "text-destructive",
  ok: "",
  warning: "text-ink",
} satisfies Record<Level, string>;

const Facts = ({ facts }: { facts: readonly Fact[] }) =>
  facts.map(({ level, text }, index) => (
    <Fragment key={text}>
      {index === 0 ? null : (
        <>
          <span aria-hidden="true"> · </span>
          <span className="sr-only">, </span>
        </>
      )}
      <span className={FACT_CLASS[level]}>{text}</span>
      {LEVEL_WORD[level] === null ? null : (
        <span className="sr-only">{`, ${LEVEL_WORD[level]}`}</span>
      )}
    </Fragment>
  ));

interface MachineRowsProps {
  marks: ReadonlyMap<string, Severity>;
  now: number;
  rows: readonly Row[];
}

/**
 * The machine list on a phone: one link of two lines for each machine, in the order given. The
 * first line holds its state, name, what it lacks and how much it needs the person, and the second
 * says its state in words and what else matters most.
 */
export const MachineRows = ({ marks, now, rows }: MachineRowsProps) => (
  <ul>
    {rows.map(({ machine }) => {
      const lines = linesOf(machine, marks.get(machine.name) ?? null, now);

      return (
        <li
          className="border-rule-half scroll-mt-16 border-t first:border-t-0"
          id={anchorOf(lines.name)}
          key={lines.name}
        >
          <a
            className="hover:bg-hover grid min-h-16 grid-cols-[0.4375rem_minmax(0,1fr)_0.5rem] items-center gap-x-3 gap-y-0.5 px-3.5 py-2 transition-[background-color] duration-100 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--focus)"
            href={hrefOf({
              kind: "machine",
              name: lines.name,
              tab: "overview",
            })}
          >
            <Dot state={lines.state} />
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{lines.name}</span>
              {lines.mark === null ? null : (
                <span className="sr-only">{`, ${SEVERITY_LABEL[lines.mark].toLowerCase()}`}</span>
              )}
              {lines.missing === 0 ? null : (
                <>
                  <span aria-hidden="true" className="contents">
                    <Badge>{`${lines.missing} missing`}</Badge>
                  </span>
                  <span className="sr-only">{`, ${missingWords(lines.missing)}`}</span>
                </>
              )}
              {lines.here ? <Badge>this machine</Badge> : null}
            </span>
            <span className="grid place-items-center">
              {lines.mark === null ? null : (
                <SeverityMark severity={lines.mark} />
              )}
            </span>
            <span className="text-nav text-muted col-start-2 col-end-4 truncate leading-normal tabular-nums">
              <span className="sr-only">, </span>
              <Facts facts={lines.facts} />
            </span>
          </a>
        </li>
      );
    })}
  </ul>
);

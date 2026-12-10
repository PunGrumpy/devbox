import { Fragment } from "react";

import { SystemMark } from "@/components/brand";
import { Badge, Dot } from "@/components/frame";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import type { Item, Severity } from "@/lib/attention";
import { hrefOf } from "@/lib/route";
import { anchorOf } from "@/lib/search";
import { linesOf } from "@/lib/table";
import type { Fact, Row } from "@/lib/table";

const FACT_CLASS = {
  info: "",
  urgent: "text-destructive",
  warning: "text-ink",
} satisfies Record<Severity, string>;

const Facts = ({ facts }: { facts: readonly Fact[] }) =>
  facts.map(({ severity, text }, index) => (
    <Fragment key={text}>
      {index === 0 ? null : " · "}
      <span className={severity === null ? "" : FACT_CLASS[severity]}>
        {text}
      </span>
    </Fragment>
  ));

interface MachineRowsProps {
  marks: ReadonlyMap<string, Item>;
  now: number;
  rows: readonly Row[];
}

/**
 * The machine list on a phone: one link of two lines for each machine, in the order given. The
 * first line holds its state, name, what it lacks and how much it needs the person, and the second
 * says why it needs them, its state in words and what else matters most.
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
          <PageLink
            aria-label={lines.label}
            className="hover:bg-hover active:bg-hover grid min-h-16 grid-cols-[0.4375rem_minmax(0,1fr)_0.5rem] items-center gap-x-3 gap-y-0.5 px-3.5 py-2 transition-[background-color] duration-(--speed-quick) focus-visible:-outline-offset-2"
            href={hrefOf({
              kind: "machine",
              name: lines.name,
              tab: "overview",
            })}
          >
            <Dot state={lines.state} />
            <span className="flex min-w-0 items-center gap-2">
              <SystemMark machine={machine} />
              <Clipped>{lines.name}</Clipped>
              {lines.missing === 0 ? null : (
                <Badge>{`${lines.missing} missing`}</Badge>
              )}
              {lines.here ? <Badge>this machine</Badge> : null}
            </span>
            <span className="grid place-items-center">
              {lines.mark === null ? null : (
                <SeverityMark severity={lines.mark} />
              )}
            </span>
            <Clipped className="text-nav text-muted col-start-2 col-end-4 leading-normal tabular-nums">
              <Facts facts={lines.facts} />
            </Clipped>
          </PageLink>
        </li>
      );
    })}
  </ul>
);

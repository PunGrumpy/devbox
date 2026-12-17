import { Card, EmptyCard } from "@/components/frame";
import { StateMark } from "@/components/mark";
import type { Outage } from "@/lib/machines";
import { outagePanel } from "@/lib/outages";
import type { OutageLine } from "@/lib/outages";

const Row = ({ line }: { line: OutageLine }) => (
  <li className="grid grid-cols-[0.875rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 py-1.5 @lg:grid-cols-[0.875rem_minmax(0,1fr)_auto]">
    <span className="col-start-1 row-start-1 mt-[3.5px] flex self-start @lg:mt-0 @lg:self-center">
      {line.open ? <StateMark state="offline" /> : null}
    </span>
    <p className="text-nav col-start-2 row-start-1 leading-normal wrap-anywhere">
      {line.sentence}
    </p>
    <span className="text-muted col-start-2 row-start-2 text-xs whitespace-nowrap tabular-nums @lg:col-start-3 @lg:row-start-1 @lg:text-right @lg:text-[0.8125rem]">
      {line.lasted}
    </span>
  </li>
);

interface OutageCardProps {
  /** The machine whose outages show, without its name on each. */
  machine: string;
  now: number;
  /** What the hub keeps, or undefined from a hub too old to keep any. */
  outages: readonly Outage[] | undefined;
}

/**
 * One machine's outages over the last 30 days as a card in its Uptime frame, newest first, the
 * one still going at the top. A hub that keeps no outages draws nothing.
 */
export const OutageCard = ({ machine, now, outages }: OutageCardProps) => {
  if (outages === undefined) {
    return null;
  }

  const { lines, more } = outagePanel(outages, now, machine);

  if (lines.length === 0) {
    return <EmptyCard>No outages recorded in the last 30 days.</EmptyCard>;
  }

  return (
    <Card className="px-4 py-2" flush>
      <ol>
        {lines.map((line) => (
          <Row key={line.key} line={line} />
        ))}
      </ol>
      {more === null ? null : (
        <p className="text-nav text-muted py-1.5 leading-normal">{more}</p>
      )}
    </Card>
  );
};

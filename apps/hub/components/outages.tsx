import { Card, Dot, EmptyCard, Panel } from "@/components/frame";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import type { Outage } from "@/lib/machines";
import { outagePanel } from "@/lib/outages";
import type { OutageLine } from "@/lib/outages";
import { hrefOf } from "@/lib/route";

const PLACE = {
  fleet: {
    lasted: "side:col-start-4",
    row: "side:grid-cols-[0.5rem_7rem_minmax(0,1fr)_auto]",
    text: "side:col-start-3",
  },
  machine: {
    lasted: "side:col-start-3",
    row: "side:grid-cols-[0.5rem_minmax(0,1fr)_auto]",
    text: "",
  },
};

const Ended = () => (
  <span
    aria-hidden="true"
    className="inline-block size-[7px] shrink-0 rounded-full shadow-[inset_0_0_0_1.5px_var(--rule)]"
  />
);

interface RowProps {
  line: OutageLine;
  named: boolean;
}

const Row = ({ line, named }: RowProps) => {
  const place = named ? PLACE.fleet : PLACE.machine;

  return (
    <li
      className={`grid grid-cols-[0.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-0.5 py-1.5 ${place.row}`}
    >
      <span className="side:mt-0 side:self-center col-start-1 row-start-1 mt-1.5 flex self-start">
        {line.open ? <Dot state="offline" /> : <Ended />}
      </span>
      <p
        className={`text-nav col-start-2 row-start-1 leading-normal wrap-anywhere ${place.text}`}
      >
        {line.sentence}
      </p>
      <span className="text-muted side:contents col-start-2 row-start-2 flex min-w-0 gap-2 text-xs">
        {named ? (
          <PageLink
            className="side:col-start-2 side:row-start-1 side:text-nav text-soft hover:text-ink min-w-0 transition-[color] duration-(--speed-quick)"
            href={hrefOf({
              kind: "machine",
              name: line.machine,
              tab: "overview",
            })}
          >
            <Clipped>{line.machine}</Clipped>
          </PageLink>
        ) : null}
        <span
          className={`side:row-start-1 side:text-right side:text-[0.8125rem] whitespace-nowrap tabular-nums ${place.lasted}`}
        >
          {line.lasted}
        </span>
      </span>
    </li>
  );
};

interface OutagesProps {
  /** The machine whose page this is, whose outages alone show, without its name on each. */
  machine?: string;
  now: number;
  /** What the hub keeps, or undefined from a hub too old to keep any. */
  outages: readonly Outage[] | undefined;
}

/**
 * The times machines were offline over the last 30 days, newest first, the ones still going at
 * the top. Across the fleet each row names its machine as a link to its page, and the newest 8
 * show. A machine's page shows its newest 20. A hub that keeps no outages draws nothing.
 */
export const Outages = ({ machine, now, outages }: OutagesProps) => {
  if (outages === undefined) {
    return null;
  }

  const named = machine === undefined;
  const { lines, more } = outagePanel(outages, now, machine);

  return (
    <Panel
      meta={<span className="text-muted">last 30 days</span>}
      title="Outages"
    >
      {lines.length === 0 ? (
        <p className="text-nav text-muted py-1.5 leading-normal">
          No outages recorded in the last 30 days.
        </p>
      ) : (
        <ol>
          {lines.map((line) => (
            <Row key={line.key} line={line} named={named} />
          ))}
        </ol>
      )}
      {more === null ? null : (
        <p className="text-nav text-muted py-1.5 leading-normal">{more}</p>
      )}
    </Panel>
  );
};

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
          <Row key={line.key} line={line} named={false} />
        ))}
      </ol>
      {more === null ? null : (
        <p className="text-nav text-muted py-1.5 leading-normal">{more}</p>
      )}
    </Card>
  );
};

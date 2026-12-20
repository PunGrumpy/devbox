"use client";

import { useId, useState } from "react";

import { Command } from "@/components/command";
import { Panel, PANEL, PILL } from "@/components/frame";
import { Fleet } from "@/components/home";
import { PlusIcon, RefreshIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import {
  SortMenu,
  TabRow,
  NoneShown,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { MetricPeek } from "@/components/popover";
import { MachineTable } from "@/components/table";
import type { Item } from "@/lib/attention";
import { ADD_MACHINE, openDialog } from "@/lib/dialog";
import { hrefOf } from "@/lib/route";
import type { MachineFilter } from "@/lib/route";
import { spinLeft } from "@/lib/spin";
import { filterCounts, nextSort, rowsIn, SORTS } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";

const useRefresh = (onRefresh: () => Promise<void>) => {
  const [pending, setPending] = useState(false);

  const start = () => {
    if (pending) {
      return;
    }

    const started = performance.now();

    setPending(true);
    void onRefresh().finally(() => {
      setTimeout(
        () => {
          setPending(false);
        },
        spinLeft(performance.now() - started)
      );
    });
  };

  return { pending, start };
};

const Turning = ({ pending }: { pending: boolean }) => (
  <RefreshIcon
    className={pending ? "animate-spin motion-reduce:animate-none" : ""}
  />
);

interface RefreshProps {
  onRefresh: () => Promise<void>;
}

/** Asks the hub again, in words, where the page says the hub stopped answering. */
export const Refresh = ({
  label,
  onRefresh,
}: RefreshProps & { label: string }) => {
  const { pending, start } = useRefresh(onRefresh);

  return (
    <button
      aria-busy={pending}
      className={`${PILL} cursor-pointer transition-[color,background-color,opacity] duration-(--speed-quick)`}
      onClick={start}
      type="button"
    >
      <Turning pending={pending} />
      {label}
    </button>
  );
};

/**
 * Asks the hub again from the top bar, on every page, as a round icon that turns for a whole turn
 * while the hub is asked. Hovering it says when the hub last answered, and so does its description.
 * On a phone the menu asks instead.
 */
export const TopRefresh = ({
  onRefresh,
  status,
}: RefreshProps & {
  /** When the hub last answered, as the sidebar says it. */
  status: string;
}) => {
  const { pending, start } = useRefresh(onRefresh);
  const described = useId();

  return (
    <MetricPeek
      className="max-side:hidden flex shrink-0"
      focusable={false}
      readout={{ head: status, lines: [] }}
    >
      <button
        aria-busy={pending}
        aria-describedby={described}
        aria-label="Refresh"
        className="text-soft hover:bg-wash hover:text-ink grid size-7.5 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) ease-out [&_svg]:size-3.5"
        onClick={start}
        type="button"
      >
        <Turning pending={pending} />
      </button>
      <span hidden id={described}>
        {status}
      </span>
    </MetricPeek>
  );
};

const Note = ({ children }: { children: string }) => (
  <p className="border-rule rounded-panel text-nav text-soft border p-4">
    {children}
  </p>
);

/** What a chart's panel shows in place of the chart. */
export const ChartNote = ({ children }: { children: string }) => (
  <p className="text-nav text-muted grid h-42 place-items-center px-4 text-center">
    {children}
  </p>
);

export const NoMachines = () => (
  <Panel icon="machines" title="Machines">
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      <p className="text-nav text-soft min-w-0 flex-[1_1_16rem]">
        No machines yet.
      </p>
      <button
        className={`${PILL} cursor-pointer transition-[color,background-color,opacity] duration-(--speed-quick)`}
        onClick={() => {
          openDialog(ADD_MACHINE);
        }}
        type="button"
      >
        <PlusIcon />
        Add a machine
      </button>
    </div>
  </Panel>
);

interface OverviewProps {
  items: readonly Item[];
  now: number;
  rows: readonly Row[];
  tailscale: boolean;
}

/** Home: the fleet, or the way to add a machine to a hub that knows none. */
export const Overview = ({ items, now, rows, tailscale }: OverviewProps) => (
  <>
    {tailscale ? null : (
      <Note>
        Tailscale did not answer on the hub machine, so the hub knows only that
        machine and its links.
      </Note>
    )}
    {rows.length === 0 ? (
      <NoMachines />
    ) : (
      <Fleet items={items} now={now} rows={rows} />
    )}
  </>
);

const ALL_MACHINES = hrefOf({ kind: "machines", state: null });

const FILTER_TABS = [
  { icon: "machines", key: "all", label: "All" },
  { icon: "online", key: "online", label: "Online" },
  { icon: "offline", key: "offline", label: "Offline" },
  { icon: "warning", key: "look", label: "Needs a look" },
] as const satisfies readonly {
  icon: SolidName;
  key: MachineFilter | "all";
  label: string;
}[];

const FILTER_TITLE = {
  look: "Machines that need a look",
  offline: "Offline machines",
  online: "Online machines",
} satisfies Record<MachineFilter, string>;

const NONE_IN = {
  look: "No machine needs a look right now.",
  offline: "No machine is offline right now.",
  online: "No machine is online right now.",
} satisfies Record<MachineFilter, string>;

interface MachineListProps {
  /** Each machine's most urgent item, which marks its row and puts it under Needs a look. */
  marks: ReadonlyMap<string, Item>;
  now: number;
  onSort: (sort: Sort) => void;
  /** Every machine, whatever `state` the page lists. */
  rows: readonly Row[];
  sort: Sort;
  state: MachineFilter | null;
}

/**
 * Every machine as ServerOS lists them: tabs that filter by state, and to those that need a look,
 * each with its count and at its own address, then a search by name and the sort, then the table
 * flush to the page.
 */
export const MachineList = ({
  marks,
  now,
  onSort,
  rows,
  sort,
  state,
}: MachineListProps) => {
  const [query, setQuery] = useState("");
  const heading = useId();
  const counts = filterCounts(rows, marks);
  const shown = rowsIn(rows, { filter: state, marks, query });
  const title = state === null ? "All machines" : FILTER_TITLE[state];

  if (rows.length === 0) {
    return (
      <section aria-labelledby={heading} className="flex flex-col gap-4">
        <h2 className="sr-only" id={heading}>
          {title}
        </h2>
        <NoMachines />
      </section>
    );
  }

  return (
    <>
      <TabRow
        current={state ?? "all"}
        label="State"
        tabs={FILTER_TABS.map(({ icon, key, label }) => ({
          count: counts[key],
          href: hrefOf({
            kind: "machines",
            state: key === "all" ? null : key,
          }),
          icon,
          key,
          label,
        }))}
      />
      <section aria-labelledby={heading} className="flex flex-col gap-4">
        <h2 className="sr-only" id={heading}>
          {title}
        </h2>
        <Toolbar>
          <ToolSearch
            label="Search machines"
            onChange={setQuery}
            value={query}
          />
          <SortMenu
            direction={sort.direction}
            label="Sort machines by"
            onSort={onSort}
            sorts={SORTS}
            value={sort.key}
          />
        </Toolbar>
        {shown.length === 0 ? (
          <NoneShown
            onClear={() => {
              setQuery("");
            }}
            query={query}
            searched="machine’s name"
          >
            {state === null ? "No machines yet." : NONE_IN[state]}
            {state === null ? null : (
              <a className={TEXT_LINK} href={ALL_MACHINES}>
                See all machines
              </a>
            )}
          </NoneShown>
        ) : (
          <MachineTable
            marks={marks}
            now={now}
            onSort={(key) => {
              onSort(nextSort(sort, key));
            }}
            rows={shown}
            sort={sort}
          />
        )}
      </section>
    </>
  );
};

/**
 * What an address that names no machine the hub knows shows, with the way back to the list. The
 * top bar names no page here, so the page's title is its own.
 */
export const NoSuchMachine = ({ name }: { name: string }) => (
  <section aria-labelledby="no-such-machine" className="flex flex-col gap-3">
    <h1 className="text-heading font-heading" id="no-such-machine">
      No such machine
    </h1>
    <div className={`${PANEL} flex flex-col items-start gap-3 p-4`}>
      <p className="text-nav text-soft max-w-(--measure)">
        {`The hub knows no machine named ${name}.`}
      </p>
      <a className={PILL} href={ALL_MACHINES}>
        See all machines
      </a>
    </div>
  </section>
);

export const Api = () => (
  <div className="flex max-w-(--measure) flex-col gap-3">
    <Panel icon="api" meta="JSON" title="Machine list">
      <p className="text-nav text-soft">For agents and scripts.</p>
      <Command selected={0} texts={["devbox machines --json"]} />
    </Panel>
    <Panel icon="agents" meta="in the browser" title="WebMCP">
      <p className="text-nav text-soft">
        Browser agents can read this page and move around it. They can&apos;t
        update, pair, install or change a setting.
      </p>
    </Panel>
  </div>
);

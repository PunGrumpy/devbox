"use client";

import { useId, useState } from "react";

import { Panel, PILL } from "@/components/frame";
import { Fleet } from "@/components/home";
import { PlusIcon, RefreshIcon } from "@/components/icons";
import {
  SortMenu,
  TabRow,
  NoneShown,
  TEXT_LINK,
  Toolbar,
  ToolSearch,
} from "@/components/list";
import { NoSuch } from "@/components/no-such";
import { PageLink } from "@/components/page-link";
import { MetricPeek } from "@/components/popover";
import { MachineTable } from "@/components/table";
import type { Reach } from "@/lib/actions";
import type { Item } from "@/lib/attention";
import { countWords } from "@/lib/host";
import { useKeptWords } from "@/lib/kept";
import type { Look } from "@/lib/look";
import { machineCounts } from "@/lib/machines";
import { useMay } from "@/lib/my-role";
import { hrefOf } from "@/lib/route";
import type { MachineFilter } from "@/lib/route";
import { spinLeft } from "@/lib/spin";
import {
  filterCounts,
  MACHINE_LIST_TABS,
  nextSort,
  rowsIn,
  SORTS,
} from "@/lib/table";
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
      className={`${PILL} cursor-pointer`}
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
        className="text-muted hover:bg-fg/4 hover:text-fg grid size-7.5 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) ease-out [&_svg]:size-3.5"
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
  <p className="border-line rounded-panel text-muted border p-4 text-sm">
    {children}
  </p>
);

export const NoMachines = () => {
  const may = useMay();

  return (
    <Panel title="Machines">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <p className="text-muted min-w-0 flex-[1_1_16rem] text-sm">
          {may("enroll")
            ? "No machines yet. Add one, and its agents, apps and runs show here."
            : "No machines yet. Once an owner of this hub adds one, its agents, apps and runs show here."}
        </p>
        {may("enroll") ? (
          <PageLink className={PILL} href={hrefOf({ kind: "provision" })}>
            <PlusIcon />
            New machine
          </PageLink>
        ) : null}
      </div>
    </Panel>
  );
};

interface OverviewProps {
  items: readonly Item[];
  looks: readonly Look[];
  now: number;
  reach: Reach;
  rows: readonly Row[];
  tailscale: boolean;
}

/** Home: the fleet, or the way to add a machine to a hub that knows none. */
export const Overview = ({
  items,
  looks,
  now,
  reach,
  rows,
  tailscale,
}: OverviewProps) => (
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
      <Fleet items={items} looks={looks} now={now} reach={reach} rows={rows} />
    )}
  </>
);

const ALL_MACHINES = hrefOf({ kind: "machines", state: null });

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

const Uncounted = ({ rows }: { rows: readonly Row[] }) => {
  const { others } = machineCounts(rows.map(({ machine }) => machine));

  return others === 0 ? null : (
    <p className="text-muted text-xs">
      {`${countWords(others, "device")} here ${others === 1 ? "is" : "are"} on your tailnet without devbox, so ${others === 1 ? "it does" : "they do"} not count as ${others === 1 ? "a machine" : "machines"}.`}
    </p>
  );
};

interface MachineListProps {
  /** Each machine's most urgent item, which marks its row and puts it under Needs a look. */
  marks: ReadonlyMap<string, Item>;
  now: number;
  onSort: (sort: Sort) => void;
  reach: Reach;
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
  reach,
  rows,
  sort,
  state,
}: MachineListProps) => {
  const [query, setQuery] = useKeptWords("search", "");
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
        tabs={MACHINE_LIST_TABS.map(({ key, label }) => ({
          count: counts[key],
          href: hrefOf({
            kind: "machines",
            state: key === "all" ? null : key,
          }),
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
          <>
            <MachineTable
              marks={marks}
              now={now}
              onSort={(key) => {
                onSort(nextSort(sort, key));
              }}
              reach={reach}
              rows={shown}
              sort={sort}
            />
            <Uncounted rows={shown} />
          </>
        )}
      </section>
    </>
  );
};

/** What an address that names no machine the hub knows shows. */
export const NoSuchMachine = ({ name }: { name: string }) => (
  <NoSuch
    list={{ href: ALL_MACHINES, label: "See all machines" }}
    title="No such machine"
  >
    {`The hub knows no machine named ${name}.`}
  </NoSuch>
);

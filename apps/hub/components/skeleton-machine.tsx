import type { ReactNode } from "react";

import {
  Card,
  EmptyCard,
  Frame,
  PANEL,
  PILL,
  Section,
} from "@/components/frame";
import { STATE_PILL } from "@/components/machine-view";
import {
  SearchBox,
  Skeleton,
  TableWords,
  TabWords,
  TileMark,
  Word,
} from "@/components/skeleton-parts";
import type { Column } from "@/components/skeleton-parts";
import {
  FilterRow,
  FrameTable,
  SEGMENT,
  TabSection,
  TOOL_SELECT,
} from "@/components/tab-parts";
import { PROCESS_COLUMNS, PROCESS_HIDES } from "@/lib/host";
import { READINGS } from "@/lib/readings";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { MACHINE_TABS, TAB_LABEL } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { SERVICE_FILTERS, SERVICE_HIDES } from "@/lib/services";
import { FEW, MANY } from "@/lib/skeleton";
import { SPANS } from "@/lib/usage";

interface SegmentsProps {
  className: string;
  counted?: boolean;
  options: readonly { readonly key: string; readonly label: string }[];
}

const Segments = ({ className, counted = false, options }: SegmentsProps) => (
  <span
    className={`flex gap-1 rounded-full p-1 shadow-[inset_0_0_0_1px_var(--line)] ${className}`}
  >
    {options.map(({ key, label }) => (
      <span
        className="inline-flex items-center gap-2 rounded-full px-3 py-1 whitespace-nowrap"
        key={key}
      >
        <Word>{label}</Word>
        {counted ? (
          <span className="text-xs">
            <Word letters={2} />
          </span>
        ) : null}
      </span>
    ))}
  </span>
);

const Lines = ({ names }: { names: readonly number[] }) =>
  names.map((name) => (
    <span
      className="flex min-h-8 items-center justify-between gap-4 text-sm"
      key={name}
    >
      <Word letters={name} />
      <Word letters={5} />
    </span>
  ));

const Instrument = () => (
  <div className="border-line rounded-panel overflow-hidden border">
    <div className="border-line grid grid-cols-3 border-b @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none">
      {READINGS.map(({ key, label }) => (
        <span className="px-4 py-3" data-reading={key} key={key}>
          <span className="block text-sm">
            <Word>{label}</Word>
          </span>
          <span className="mt-1 block text-lg leading-tight">
            <Word letters={6} />
          </span>
        </span>
      ))}
    </div>
    <div className="grid gap-x-8 gap-y-6 p-4 @3xl:grid-cols-[minmax(0,1fr)_17rem]">
      <div className="min-h-70 min-w-0 text-sm">
        <p className="mb-4 min-h-5">
          <Word letters={22} />
        </p>
        <div className="border-line h-55 border-y">
          <div className="border-line h-1/2 border-b" />
        </div>
      </div>
      <div className="min-w-0">
        <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
          <Word letters={16} />
          <Word letters={10} />
        </div>
        <Lines names={MANY.slice(0, 8)} />
      </div>
    </div>
  </div>
);

const FACTS = [
  ["address", 7, 12],
  ["name", 10, 18],
  ["version", 6, 11],
  ["backup", 9, 7],
  ["hub", 6, 14],
  ["agent", 8, 8],
] as const;

const Overview = () => (
  <div className="@container">
    <div className="grid gap-12 @5xl:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="flex min-w-0 flex-col gap-12">
        <p className="text-sm leading-normal">
          <Word>Nothing needs a look.</Word>
        </p>
        <Section
          action={<Segments className="text-sm" options={SPANS} />}
          title={<Word>Usage</Word>}
        >
          <Instrument />
        </Section>
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,24rem),1fr))] gap-x-16 gap-y-12">
          <Section
            action={
              <span className="text-sm">
                <Word letters={16} />
              </span>
            }
            title={<Word>Uptime</Word>}
          >
            <Skeleton className="h-6" />
            <span className="mt-2 flex justify-between text-xs">
              <Word>30 days ago</Word>
              <Word>Today</Word>
            </span>
          </Section>
          <Section title={<Word>Apps</Word>}>
            <Lines names={FEW.slice(0, 3)} />
          </Section>
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-8 self-start">
        <Section
          action={
            <span className="text-sm">
              <Word>Activity</Word>
            </span>
          }
          title={<Word>Last runs</Word>}
        >
          <Lines names={FEW.slice(0, 3)} />
        </Section>
        <Section title={<Word>Machine</Word>}>
          <div className="grid gap-x-8 gap-y-4 text-sm @2xs:grid-cols-2 @3xl:grid-cols-4">
            {FACTS.map(([fact, label, value]) => (
              <span className="min-w-0" key={fact}>
                <span className="mb-1 block">
                  <Word letters={label} />
                </span>
                <span className="block leading-normal">
                  <Word letters={value} />
                </span>
              </span>
            ))}
          </div>
        </Section>
      </div>
    </div>
  </div>
);

const Gauge = () => (
  <span className="flex w-fit items-center gap-3">
    <Skeleton className="h-3 w-25 @max-lg:hidden" />
    <span className="w-10 text-right text-xs">
      <Word letters={3} />
    </span>
  </span>
);

const Tiled = ({ children }: { children: ReactNode }) => (
  <span className="flex min-w-0 items-center gap-3">
    <TileMark />
    {children}
  </span>
);

const SERVICE_COLUMNS = [
  {
    cell: (name) => (
      <Tiled>
        <span className="flex min-w-0 flex-col gap-1">
          <Word letters={name} />
          <span className="text-xs">
            <Word letters={8} />
          </span>
        </span>
      </Tiled>
    ),
    className: "w-full max-w-0 @xl:w-[38%] @xl:min-w-48",
    head: "Service",
  },
  { cell: () => <Word letters={9} />, head: "Status" },
  { cell: () => <Gauge />, className: SERVICE_HIDES.cpu, head: "CPU" },
  {
    cell: () => <Word letters={6} />,
    className: SERVICE_HIDES.memory,
    head: "Memory",
  },
  {
    cell: () => <Word letters={6} />,
    className: SERVICE_HIDES.uptime,
    head: "Uptime",
  },
  {
    cell: () => <Word letters={10} />,
    className: SERVICE_HIDES.ports,
    head: "Ports",
  },
  {
    cell: () => <Skeleton className="ml-auto size-3.5" />,
    className: "w-10",
    head: "",
  },
] satisfies readonly Column[];

const Services = () => (
  <TabSection
    action={<Word>Last report 10s ago</Word>}
    title={<Word>Services</Word>}
  >
    <FilterRow
      end={
        <>
          <SearchBox>Find a service</SearchBox>
          <span className={TOOL_SELECT}>
            <Word>Problems first</Word>
            <Skeleton className="size-3.5" />
          </span>
        </>
      }
    >
      <Segments className={SEGMENT} counted options={SERVICE_FILTERS} />
    </FilterRow>
    <FrameTable>
      <TableWords columns={SERVICE_COLUMNS} names={MANY} />
    </FrameTable>
  </TabSection>
);

const PROCESS_CELLS = {
  cpu: () => (
    <span className="flex justify-end">
      <Gauge />
    </span>
  ),
  memory: () => <Word letters={7} />,
  name: (name) => (
    <Tiled>
      <Word letters={name} />
    </Tiled>
  ),
  pid: () => <Word letters={4} />,
  user: () => <Word letters={4} />,
} satisfies Record<(typeof PROCESS_COLUMNS)[number]["key"], Column["cell"]>;

const PROCESS_WORDS = PROCESS_COLUMNS.map(({ end, key, label }) => ({
  cell: PROCESS_CELLS[key],
  className: `${end ? "text-right" : ""} ${PROCESS_HIDES[key]} ${key === "name" ? "w-full max-w-0 @2xl:w-auto @2xl:max-w-64" : ""}`,
  head: label,
})) satisfies readonly Column[];

const PORT_COLUMNS = [
  {
    cell: () => <Skeleton className="h-5 w-11 rounded-full" />,
    className: "w-24",
    head: "Port",
  },
  { cell: () => <Word letters={4} />, head: "Protocol" },
  {
    cell: () => <Word letters={9} />,
    className: "@max-lg:hidden",
    head: "Address",
  },
  {
    cell: (name) => (
      <Tiled>
        <Word letters={name} />
      </Tiled>
    ),
    className: "@max-lg:w-full @max-lg:max-w-0",
    head: "Process",
  },
] satisfies readonly Column[];

const Updates = () => (
  <div
    className={`${PANEL} flex min-h-16.5 flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3`}
  >
    <span className="flex min-w-0 flex-[1_1_14rem] flex-col gap-1 text-sm">
      <Word letters={16} />
      <span className="leading-normal">
        <Word letters={32} />
      </span>
    </span>
    <span className={PILL}>
      <Word>Install security updates</Word>
    </span>
  </div>
);

const PickWord = ({ children }: { children: string }) => (
  <span className={TOOL_SELECT}>
    <Word>{children}</Word>
    <Skeleton className="size-3.5" />
  </span>
);

const Logs = ({ unit }: { unit: string | undefined }) => (
  <TabSection
    action={
      <>
        <PickWord>{unit ?? "Pick a service"}</PickWord>
        <PickWord>Last 200 lines</PickWord>
      </>
    }
    title={<Word>Logs</Word>}
  >
    {unit === undefined ? (
      <EmptyCard>
        <Word>
          Pick a service above to read its journal, or press Logs on a row of
          the Services tab.
        </Word>
      </EmptyCard>
    ) : (
      <p className="text-sm">
        <Word>{`Reading the journal of ${unit}…`}</Word>
      </p>
    )}
  </TabSection>
);

const TILES = [
  ["Agents", AGENTS],
  ["Apps", APPS],
  ["Tools", TOOLS],
] as const;

const Workspace = () => (
  <>
    {TILES.map(([title, items]) => (
      <Frame
        key={title}
        meta={<Word>{`0 of ${items.length} chosen`}</Word>}
        title={<Word>{title}</Word>}
      >
        <div className="edge rounded-panel min-w-0 p-2">
          <div className="grid grid-cols-1 gap-1 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {items.map(({ id, name }) => (
              <span
                className="flex min-h-12 items-center gap-3 px-3 py-2 text-sm"
                key={id}
              >
                <TileMark />
                <Word>{name}</Word>
              </span>
            ))}
          </div>
        </div>
      </Frame>
    ))}
    <Frame title={<Word>Skills</Word>}>
      <div className={`${PANEL} divide-line divide-y text-sm`}>
        <span className="flex h-10 items-center gap-3 px-4">
          <Skeleton className="size-3.5" />
          <Word>Find a skill, or name owner/repo</Word>
        </span>
        {FEW.slice(0, 3).map((name) => (
          <span
            className="grid grid-cols-1 gap-x-4 gap-y-2 px-4 py-3 @xl:grid-cols-[15rem_minmax(0,1fr)]"
            key={name}
          >
            <span className="flex h-6.5 items-center gap-2">
              <Skeleton className="size-5 rounded-full" />
              <Word letters={14} />
            </span>
            <Skeleton className="h-6.5 w-28 rounded-full" />
          </span>
        ))}
      </div>
    </Frame>
  </>
);

const Runs = () => (
  <>
    <Frame meta={<Word letters={1} />} title={<Word>Runs</Word>}>
      <Card flush>
        {FEW.slice(0, 3).map((name) => (
          <span
            className="border-line border-t px-4 py-4 text-sm first:border-t-0"
            key={name}
          >
            <span className="flex justify-between gap-3 pl-4">
              <Word letters={name + 14} />
              <Word letters={10} />
            </span>
            <span className="mt-1 block pl-4">
              <Word letters={6} />
            </span>
          </span>
        ))}
      </Card>
    </Frame>
    <Frame title={<Word>Board</Word>}>
      <EmptyCard>
        <Word letters={32} />
      </EmptyCard>
    </Frame>
  </>
);

type MachineRoute = Extract<Route, { kind: "machine" }>;

const TabContent = ({ tab, unit }: Pick<MachineRoute, "tab" | "unit">) => {
  switch (tab) {
    case "activity": {
      return <Runs />;
    }

    case "logs": {
      return <Logs unit={unit} />;
    }

    case "network": {
      return (
        <TabSection
          meta={<Word letters={2} />}
          title={<Word>Listening ports</Word>}
        >
          <FrameTable>
            <TableWords columns={PORT_COLUMNS} names={MANY} />
          </FrameTable>
        </TabSection>
      );
    }

    case "overview": {
      return <Overview />;
    }

    case "processes": {
      return (
        <TabSection
          meta={<Word>The 50 busiest processes the daemon sent</Word>}
          title={<Word>Processes</Word>}
        >
          <FrameTable>
            <TableWords columns={PROCESS_WORDS} names={MANY} />
          </FrameTable>
        </TabSection>
      );
    }

    case "services": {
      return <Services />;
    }

    case "updates": {
      return <Updates />;
    }

    case "workspace": {
      return <Workspace />;
    }

    default: {
      return tab satisfies never;
    }
  }
};

const TABS = MACHINE_TABS.map((key: MachineTab) => ({
  key,
  label: TAB_LABEL[key],
}));

/** A machine's page before the hub answers: the name the address gives, its tabs, and the one it opens on. */
export const MachineSkeleton = ({ name, tab, unit }: MachineRoute) => (
  <>
    <div className="side:gap-3 flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
          <span className="font-heading side:text-2xl flex min-w-0 items-start gap-3 text-lg wrap-anywhere">
            <span className="flex h-lh w-5 items-center">
              <Skeleton className="size-5" />
            </span>
            <Word>{name}</Word>
          </span>
          <span className={`${STATE_PILL} bg-fg/4 px-3`}>
            <Skeleton className="size-3.5 rounded-full" />
            <Word letters={11} />
          </span>
        </div>
        <p className="mt-2 text-sm leading-normal">
          <Word letters={36} />
        </p>
      </div>
      <TabWords current={tab} tabs={TABS} />
    </div>
    <div className="flex flex-col gap-6 pt-2">
      <TabContent tab={tab} unit={unit} />
    </div>
  </>
);

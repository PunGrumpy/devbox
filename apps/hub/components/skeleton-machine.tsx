import { IconTile } from "@/components/brand";
import { Card, EmptyCard, Frame, PANEL, Section } from "@/components/frame";
import { Logo } from "@/components/logo";
import { SettingWords } from "@/components/setting";
import { AccountWords } from "@/components/skeleton-factory";
import {
  Lines,
  SearchBox,
  Skeleton,
  TableWords,
  TabWords,
  Word,
} from "@/components/skeleton-parts";
import type { Column } from "@/components/skeleton-parts";
import { FilterRow, FrameTable, TabSection } from "@/components/tab-parts";
import { USER_COLUMNS, USER_ROW } from "@/components/users";
import { PROCESS_COLUMNS, PROCESS_HIDES } from "@/lib/host";
import { READINGS } from "@/lib/readings";
import { AGENTS, APPS, TOOLS } from "@/lib/recipe";
import { MACHINE_TABS, TAB_LABEL } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { SERVICE_HIDES } from "@/lib/services";
import { FEW, MANY, fadeAt } from "@/lib/skeleton";

type MachineRoute = Extract<Route, { kind: "machine" }>;

const Instrument = () => (
  <div className="border-line rounded-panel overflow-hidden border">
    <div className="border-line grid grid-cols-3 border-b @3xl:auto-cols-fr @3xl:grid-flow-col @3xl:grid-cols-none">
      {READINGS.map(({ key, label }) => (
        <span className="px-4 py-3" data-reading={key} key={key}>
          <span className="text-muted block text-sm">{label}</span>
          <span className="mt-1 block text-lg leading-tight">
            <Word letters={4} />
          </span>
        </span>
      ))}
    </div>
    <div className="h-78" />
  </div>
);

const Overview = () => (
  <div className="@container">
    <div className="grid gap-12 @5xl:grid-cols-[minmax(0,1fr)_16rem]">
      <div className="flex min-w-0 flex-col gap-12">
        <Section title="Usage">
          <Instrument />
        </Section>
        <Section title="Uptime">
          <Skeleton className="h-6" />
        </Section>
      </div>
      <div className="flex min-w-0 flex-col gap-8 self-start">
        <Section title="Last runs">
          <Lines />
        </Section>
        <Section title="Machine">
          <Lines names={FEW} />
        </Section>
      </div>
    </div>
  </div>
);

const SERVICE_COLUMNS = [
  {
    className: "w-full max-w-0 @xl:w-[38%] @xl:min-w-48",
    head: "Service",
  },
  { head: "Status", letters: 7, room: 9 },
  { className: SERVICE_HIDES.cpu, head: "CPU", room: 16 },
  { className: SERVICE_HIDES.memory, head: "Memory", room: 6 },
  { className: SERVICE_HIDES.uptime, head: "Uptime", room: 6 },
  { className: SERVICE_HIDES.ports, head: "Ports", room: 16 },
  { className: "w-10", head: "" },
] satisfies readonly Column[];

const Services = () => (
  <TabSection title="Services">
    <FilterRow end={<SearchBox>Find a service</SearchBox>}>
      <span className="h-9 w-85 max-w-full" />
    </FilterRow>
    <FrameTable>
      <TableWords columns={SERVICE_COLUMNS} names={MANY} />
    </FrameTable>
  </TabSection>
);

const PROCESS_ROOM = {
  cpu: 16,
  memory: 6,
  name: 26,
  pid: 5,
  user: 5,
} satisfies Record<(typeof PROCESS_COLUMNS)[number]["key"], number>;

const PROCESS_WORDS = PROCESS_COLUMNS.map(({ end, key, label }) => ({
  className: `${end ? "text-right" : ""} ${PROCESS_HIDES[key]} ${key === "name" ? "w-full max-w-0 @2xl:w-auto @2xl:max-w-64" : ""}`,
  head: label,
  room: PROCESS_ROOM[key],
})) satisfies readonly Column[];

const PORT_COLUMNS = [
  { className: "w-24", head: "Port", letters: 4 },
  { head: "Protocol" },
  { className: "@max-lg:hidden", head: "Address", room: 18 },
  { className: "@max-lg:w-full @max-lg:max-w-0", head: "Process", room: 29 },
] satisfies readonly Column[];

const Logs = ({ unit }: { unit: string | undefined }) => (
  <TabSection title="Logs">
    {unit === undefined ? (
      <EmptyCard>
        Pick a service above to read its journal, or press Logs on a row of the
        Services tab.
      </EmptyCard>
    ) : (
      <p className="text-muted text-sm">{`Reading the journal of ${unit}…`}</p>
    )}
  </TabSection>
);

const ACCOUNTS = 4;

const TILES = [
  ["Agents", AGENTS],
  ["Apps", APPS],
  ["Tools", TOOLS],
] as const;

const Installed = () => (
  <>
    <AccountWords count={ACCOUNTS} />
    {TILES.map(([title, items]) => (
      <Frame key={title} title={title}>
        <div className="edge rounded-panel min-w-0 p-2">
          <div className="grid grid-cols-1 gap-1 @2xl:grid-cols-2 @5xl:grid-cols-3">
            {items.map(({ id, name }) => (
              <span
                className="text-muted flex min-h-12 items-center gap-3 px-3 py-2 text-sm"
                key={id}
              >
                <IconTile>
                  <Logo id={id} name={name} size={20} />
                </IconTile>
                {name}
              </span>
            ))}
          </div>
        </div>
      </Frame>
    ))}
    <Frame title="Skills">
      <div className={`${PANEL} px-4 py-2`}>
        <Lines className="min-h-12 text-sm" />
      </div>
    </Frame>
  </>
);

const UserRow = ({ name }: { name?: string | undefined }) => (
  <span className={USER_ROW}>
    <span className="truncate">{name ?? <Word letters={8} />}</span>
    <span className="text-xs">
      <Word letters={11} />
    </span>
  </span>
);

const NotPicked = () => (
  <div className="@max-2xl:hidden">
    <UserRow />
  </div>
);

const Users = ({ user }: Pick<MachineRoute, "user">) => (
  <div className="@container">
    <div className={`grid gap-6 ${USER_COLUMNS}`}>
      <div className="flex flex-col gap-px">
        {user === undefined ? null : <NotPicked />}
        <div className="bg-fg/8 rounded-row">
          <UserRow name={user} />
        </div>
        {user === undefined ? <NotPicked /> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-6">
        {user === undefined ? (
          <Installed />
        ) : (
          <SettingWords names={FEW.slice(0, 2)} />
        )}
      </div>
    </div>
  </div>
);

const Runs = () => (
  <Frame title="Runs">
    <Card flush>
      {FEW.slice(0, 3).map((name, index) => (
        <span
          className="border-line flex min-h-19 items-center border-t px-4 text-sm first:border-t-0"
          key={name}
          style={fadeAt(index, 3)}
        >
          <Word letters={name + 14} />
        </span>
      ))}
    </Card>
  </Frame>
);

const TabContent = ({
  tab,
  unit,
  user,
}: Pick<MachineRoute, "tab" | "unit" | "user">) => {
  switch (tab) {
    case "activity": {
      return <Runs />;
    }

    case "logs": {
      return <Logs unit={unit} />;
    }

    case "network": {
      return (
        <TabSection title="Listening ports">
          <FrameTable>
            <TableWords columns={PORT_COLUMNS} named={3} names={MANY} />
          </FrameTable>
        </TabSection>
      );
    }

    case "overview": {
      return <Overview />;
    }

    case "processes": {
      return (
        <TabSection title="Processes">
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
      return (
        <div className={`${PANEL} flex min-h-16.5 items-center px-4 text-sm`}>
          <Word letters={24} />
        </div>
      );
    }

    case "users": {
      return <Users user={user} />;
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
export const MachineSkeleton = ({ name, tab, unit, user }: MachineRoute) => (
  <>
    <div className="side:gap-3 flex flex-col gap-4">
      <div>
        <p className="font-heading side:text-2xl flex min-w-0 items-start gap-3 text-lg wrap-anywhere">
          <span className="flex h-lh w-5 items-center">
            <Skeleton className="size-5" />
          </span>
          {name}
        </p>
        <p className="mt-2 text-sm leading-normal max-sm:min-h-10.5">
          <Word letters={36} />
        </p>
      </div>
      <TabWords current={tab} tabs={TABS} />
    </div>
    <div className="flex flex-col gap-6 pt-2">
      <TabContent tab={tab} unit={unit} user={user} />
    </div>
  </>
);

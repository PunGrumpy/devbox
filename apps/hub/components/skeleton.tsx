"use client";

import { useSyncExternalStore } from "react";

import { BrandMark, IconTile, IntegrationMark } from "@/components/brand";
import { Step } from "@/components/form";
import {
  CARD,
  Card,
  CardFoot,
  COLUMN,
  INTEGRATION_ABOUT,
  INTEGRATION_ROW,
  INTEGRATION_WORDS,
  PANEL,
  ROW_GRID,
  SHEET,
} from "@/components/frame";
import {
  ChevronIcon,
  HubLogo,
  MenuIcon,
  Outline,
  SearchIcon,
  SidebarIcon,
} from "@/components/icons";
import { FlushTable, Toolbar } from "@/components/list";
import { TWO_COLUMNS } from "@/components/provision";
import { SettingWords } from "@/components/setting";
import { SIDE_ROW, SIDE_TITLE } from "@/components/sidebar";
import { MachineSkeleton } from "@/components/skeleton-machine";
import {
  LineOf,
  SearchBox,
  Skeleton,
  TableWords,
  TabWords,
  Word,
} from "@/components/skeleton-parts";
import type { Column } from "@/components/skeleton-parts";
import {
  BackupsSkeleton,
  DatabaseFormSkeleton,
  DatabaseSkeleton,
  DatabasesSkeleton,
  DomainsSkeleton,
  ProjectFormSkeleton,
  ProjectSkeleton,
  ProjectsSkeleton,
  NameWords,
  ReleasesSkeleton,
} from "@/components/skeleton-projects";
import { ProjectMark, SubjectMark } from "@/components/subject-mark";
import { HUB_TILE } from "@/components/topology";
import { RUN_FILTERS, RUN_HEADS, RUN_TABS } from "@/lib/activity";
import { AGENT_HEADS, AGENT_TABS, agentTabs } from "@/lib/agents";
import { PROVIDER_KINDS, providerFields, PROVIDERS } from "@/lib/blueprint";
import {
  HOSTED_BOXES,
  INTEGRATION_GROUPS,
  INTEGRATIONS,
  MCP_STEPS,
  TOKEN_NOTE,
} from "@/lib/integrations";
import type { IntegrationId } from "@/lib/integrations";
import { LOOK_BANDS } from "@/lib/look";
import { waiting } from "@/lib/machines";
import { AREA_GROUPS, currentOf, SETTINGS_GROUPS } from "@/lib/nav";
import type { Area } from "@/lib/nav";
import { STEP_TITLES, SUMMARY } from "@/lib/provision";
import { RECORD_HEADS } from "@/lib/record";
import { isDatabases, router, SETTINGS_LABEL } from "@/lib/route";
import type { DatabasesRoute, Route, SettingsSection } from "@/lib/route";
import { SETTINGS_ABOUT } from "@/lib/settings";
import { FEW, fadeAt } from "@/lib/skeleton";
import type { Step as CrumbStep } from "@/lib/steps";
import { stepsOf } from "@/lib/steps";
import {
  COLUMN_HEAD,
  COLUMN_HIDES,
  COLUMNS,
  MACHINE_LIST_TABS,
} from "@/lib/table";
import { sidePreference } from "@/lib/view";

interface SideProps {
  route: Route | null;
}

const SideRow = ({
  current,
  icon,
  label,
}: Pick<Area, "icon" | "label"> & { current: boolean }) => (
  <span className={`${SIDE_ROW} ${current ? "bg-fg/8 text-fg" : "text-muted"}`}>
    <Outline className="size-3.5 shrink-0" name={icon} />
    {label}
  </span>
);

const ROUND = "text-muted size-7 shrink-0 place-items-center";

const Side = ({ route }: SideProps) => (
  <aside className="side max-side:hidden transition-none" inert>
    <div className="mt-2 flex h-11 shrink-0 items-center gap-1 px-3">
      <span className="text-nav flex h-7 flex-1 items-center gap-2 pl-1 font-semibold">
        <HubLogo className="size-5 shrink-0" />
        <Word letters={9} />
      </span>
      <span className={`grid ${ROUND}`}>
        <SearchIcon className="size-3.5" />
      </span>
      <span className={`hidden pointer-fine:grid ${ROUND}`}>
        <SidebarIcon className="size-4" />
      </span>
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-3 pt-2">
      {route?.kind === "settings" ? (
        <SideRow current={false} icon="back" label="Back" />
      ) : null}
      {(route?.kind === "settings" ? SETTINGS_GROUPS : AREA_GROUPS).map(
        ({ areas, title }) => (
          <div key={title}>
            {title === null ? null : (
              <span className={SIDE_TITLE}>{title}</span>
            )}
            <div className="flex flex-col gap-px">
              {areas.map(({ icon, label, to }) => (
                <SideRow
                  current={route !== null && currentOf(route, to) !== undefined}
                  icon={icon}
                  key={label}
                  label={label}
                />
              ))}
            </div>
          </div>
        )
      )}
    </div>
  </aside>
);

const CrumbMark = ({ subject }: Pick<CrumbStep, "subject">) => {
  if (subject === undefined) {
    return null;
  }

  return subject.kind === "machine" || subject.kind === "database" ? (
    <Skeleton className="size-4" />
  ) : (
    <SubjectMark subject={subject} />
  );
};

const Crumb = ({ route }: { route: Route }) => {
  const steps = stepsOf(route, null);
  const deep = steps.length > 1;

  return (
    <span className="side:text-nav side:font-medium text-muted flex min-w-0 items-center gap-2 overflow-hidden text-sm whitespace-nowrap">
      <span
        className={`flex shrink-0 items-center gap-2 ${deep ? "max-side:hidden" : ""}`}
      >
        <HubLogo className="size-4" />
        <span className="max-side:hidden">devbox</span>
      </span>
      {steps.map(({ href, label, subject }: CrumbStep, index) => (
        <span
          className={`flex min-w-0 items-center gap-2 ${href === null ? "text-fg" : "shrink-0 max-[22.5rem]:hidden"}`}
          key={label}
        >
          <ChevronIcon
            className={`text-muted size-3 shrink-0 rotate-90 ${deep && index === 0 ? "max-side:hidden" : ""}`}
          />
          <CrumbMark subject={subject} />
          <span className="truncate">{label}</span>
        </span>
      ))}
    </span>
  );
};

const Bar = ({ route }: { route: Route }) => (
  <div className="border-line side:h-11 side:pr-2 side:pl-4 pointer-fine:side:group-data-[side=folded]/shell:pl-2 flex h-14 items-center gap-2 border-b pr-4 pl-12">
    <span
      className={`pointer-fine:side:group-data-[side=folded]/shell:grid hidden ${ROUND}`}
    >
      <SidebarIcon className="size-4" />
    </span>
    <Crumb route={route} />
  </div>
);

const LookWords = ({ title }: { title: string }) => (
  <div className="flex flex-col gap-1">
    <span className="bg-fg/4 rounded-panel font-heading flex h-8 items-center px-3 text-xs">
      {title}
    </span>
    <div className="flex flex-col">
      {FEW.map((name, index) => (
        <span
          className={`min-h-16 items-center ${ROW_GRID}`}
          key={name}
          style={fadeAt(index, FEW.length)}
        >
          <Word letters={name} />
          <Word letters={name + 16} />
        </span>
      ))}
    </div>
  </div>
);

const Looks = () => (
  <div className="@container">
    <LookWords title={LOOK_BANDS[0].title} />
  </div>
);

const FIGURES = ["Machines", "Agents", "Fullest memory", "Fullest disk"];

const Home = () => (
  <div className="@container flex flex-col gap-6">
    <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
      {FIGURES.map((figure) => (
        <span className={`${PANEL} flex flex-col p-4`} key={figure}>
          <span className="text-muted text-xs">{figure}</span>
          <span className="text-lg">
            <Word letters={6} />
          </span>
          <span className="h-9" />
        </span>
      ))}
    </div>
    <LookWords title="Needs a look" />
  </div>
);

const MACHINE_WORDS = {
  apps: { room: 9 },
  cpu: { room: 9 },
  days: { room: 25 },
  disk: { room: 16 },
  memory: { room: 14 },
  name: { room: 26 },
  state: { letters: 7, room: 11 },
  system: { room: 9 },
} satisfies Record<
  (typeof COLUMNS)[number]["key"],
  Pick<Column, "letters" | "room">
>;

const MACHINE_COLUMNS = COLUMNS.map(({ key }) => ({
  ...MACHINE_WORDS[key],
  className: `${COLUMN_HIDES[key]} ${key === "name" ? "@max-[46rem]:*:w-40!" : ""}`,
  head: COLUMN_HEAD[key],
})) satisfies readonly Column[];

const AGENT_COLUMNS = [
  { head: AGENT_HEADS[0], room: 12 },
  { head: AGENT_HEADS[1], letters: 8, room: 12 },
  { head: AGENT_HEADS[2], room: 6 },
  { className: "w-full", head: AGENT_HEADS[3], letters: 7 },
] satisfies readonly Column[];

const RUN_COLUMNS = [
  { head: RUN_HEADS[0], letters: 8, room: 11 },
  { head: RUN_HEADS[1], room: 6 },
  { className: "@4xl:min-w-96", head: RUN_HEADS[2], room: 36 },
  { head: RUN_HEADS[3], room: 8 },
  { className: "w-full", head: RUN_HEADS[4] },
] satisfies readonly Column[];

const RECORD_COLUMNS = [
  { head: RECORD_HEADS[0], letters: 8, room: 11 },
  { head: RECORD_HEADS[1], room: 12 },
  { head: RECORD_HEADS[2], room: 30 },
  { head: RECORD_HEADS[3], room: 8 },
  { className: "w-full", head: RECORD_HEADS[4] },
] satisfies readonly Column[];

const Machines = ({ state }: { state: string | null }) => (
  <>
    <TabWords counted current={state ?? "all"} tabs={MACHINE_LIST_TABS} />
    <Toolbar>
      <SearchBox>Search machines</SearchBox>
    </Toolbar>
    <FlushTable label="Machines">
      <TableWords columns={MACHINE_COLUMNS} menu />
    </FlushTable>
  </>
);

type AgentsRoute = Extract<Route, { kind: "agents" }>;

const Agents = ({ status }: Pick<AgentsRoute, "status">) => (
  <>
    <TabWords
      counted
      current={status ?? "all"}
      tabs={agentTabs([], status ?? null).map(({ key }) => ({
        key,
        label: AGENT_TABS[key],
      }))}
    />
    <Toolbar>
      <SearchBox>Search agents</SearchBox>
    </Toolbar>
    <FlushTable label="Agents">
      <TableWords columns={AGENT_COLUMNS} />
    </FlushTable>
  </>
);

const Activity = ({ status }: { status: string }) => (
  <>
    <TabWords
      counted
      current={status}
      tabs={RUN_FILTERS.map((key) => ({ key, label: RUN_TABS[key] }))}
    />
    <Toolbar>
      <SearchBox>Search runs</SearchBox>
    </Toolbar>
    <FlushTable label="Runs">
      <TableWords columns={RUN_COLUMNS} dated named={2} />
    </FlushTable>
  </>
);

export const RecordSkeleton = () => (
  <>
    <Toolbar>
      <SearchBox>Search the record</SearchBox>
    </Toolbar>
    <FlushTable label="Record">
      <TableWords columns={RECORD_COLUMNS} dated named={2} />
    </FlushTable>
  </>
);

const Steps = ({ children }: { children?: string }) => (
  <Card className="gap-3">
    {children === undefined ? null : (
      <p className="text-muted text-sm">{children}</p>
    )}
    <span className="edge rounded-panel flex h-8.5 items-center overflow-hidden px-4 text-xs">
      <Word letters={36} />
    </span>
  </Card>
);

const SetUp = ({ id }: { id: IntegrationId }) => {
  switch (id) {
    case "cloudflare": {
      return (
        <div className={CARD}>
          <div className="p-4">
            <span className="edge rounded-panel block h-9.5" />
          </div>
          <CardFoot note={<p>{TOKEN_NOTE}</p>} />
        </div>
      );
    }

    case "instabox":
    case "upstash": {
      return <Steps>{HOSTED_BOXES[id].steps}</Steps>;
    }

    case "machine-list": {
      return <Steps />;
    }

    case "mcp": {
      return <Steps>{MCP_STEPS}</Steps>;
    }

    default: {
      return id satisfies never;
    }
  }
};

const Tile = ({ id }: { id: IntegrationId }) => (
  <IconTile>
    <IntegrationMark className="text-muted size-5" id={id} />
  </IconTile>
);

const Integration = ({ id }: { id: IntegrationId }) => {
  const { about, name } = INTEGRATIONS[id];

  return (
    <div className={`${COLUMN} gap-6 pt-8`}>
      <div className="flex items-center gap-3">
        <Tile id={id} />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-lg">{name}</p>
          <p className="text-muted text-sm">{about}</p>
        </div>
      </div>
      <SetUp id={id} />
    </div>
  );
};

const Integrations = () => (
  <div className={`${COLUMN} gap-8 pt-8`}>
    <p className="font-heading text-lg">Integrations</p>
    {INTEGRATION_GROUPS.map(({ ids, title }) => (
      <div key={title}>
        <p className="text-muted mb-2 text-sm">{title}</p>
        <div className={`${CARD} divide-line flex flex-col divide-y`}>
          {ids.map((id) => (
            <div className={INTEGRATION_ROW} key={id}>
              <Tile id={id} />
              <div className={INTEGRATION_WORDS}>
                <p className="font-heading text-sm">{INTEGRATIONS[id].name}</p>
                <p className={`text-muted text-sm ${INTEGRATION_ABOUT}`}>
                  {INTEGRATIONS[id].about}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    ))}
  </div>
);

const KEYS_LINE = "Public SSH keys, one on each line";

const PROVISION_LINES = [
  ["Name"],
  ["User", KEYS_LINE],
  ["Packages, if any", "Dotfiles"],
  [],
];

const Providers = () => (
  <div className="grid grid-cols-3 gap-2">
    {PROVIDER_KINDS.map((kind) => {
      const { icon, name } = PROVIDERS[kind];

      return (
        <span
          className="edge rounded-panel text-muted flex min-w-0 flex-col items-start gap-2 px-2 py-3 text-sm [--fill:var(--surface)] @sm:px-3"
          key={kind}
        >
          <BrandMark
            brand={{ kind: null, mark: null, icon, name }}
            className="size-5"
            fallback="machines"
          />
          <span className="max-w-full truncate">{name}</span>
        </span>
      );
    })}
  </div>
);

const NewMachine = () => (
  <div className="@container flex flex-col gap-6">
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p className="text-muted max-w-(--measure) min-w-0 flex-[1_1_20rem] text-sm">
        {SUMMARY}
      </p>
      <span className="h-8 w-20" />
    </div>
    <div className={TWO_COLUMNS}>
      <ol className="@container flex min-w-0 flex-col gap-8">
        {STEP_TITLES.map((title, index) => (
          <Step key={title} number={index + 1} title={title}>
            {index === 0 ? <Providers /> : null}
            {index === 1 ? <span className="h-3" /> : null}
            {PROVISION_LINES[index]?.map((label) => (
              <LineOf key={label} tall={label === KEYS_LINE}>
                {label}
              </LineOf>
            ))}
            {index === 0 ? (
              <div className="mb-6 grid grid-cols-1 gap-x-3 gap-y-1 @lg:grid-cols-3">
                {providerFields("hetzner").map(({ label }) => (
                  <LineOf key={label}>{label}</LineOf>
                ))}
              </div>
            ) : null}
          </Step>
        ))}
      </ol>
      <div className={`${CARD} h-88`} />
    </div>
  </div>
);

const BANKS = ["above", "below"];

const PEERS = FEW.slice(0, 4);

const Topology = () => (
  <div className="@container">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <p className="font-heading text-lg">Hub connections</p>
      <span className="h-4 @max-xl:order-last @max-xl:w-full" />
      <SearchBox>Search machines</SearchBox>
    </div>
    <div className="topology-switch">
      <span className="topology-hub">
        <span className={HUB_TILE}>
          <HubLogo className="size-9" />
          <Word letters={6} />
        </span>
      </span>
      {BANKS.map((bank) => (
        <span className="topology-bank" key={bank}>
          {PEERS.map((peer) => (
            <span className="topology-tile" key={peer}>
              <span className={`${PANEL} block h-full p-2`}>
                <span className="topology-device" />
                <span className="topology-caption min-h-14 text-sm">
                  <Word letters={peer} />
                </span>
              </span>
            </span>
          ))}
        </span>
      ))}
    </div>
  </div>
);

const SETTING_ROWS = {
  agents: [10, 12],
  appearance: [5, 7],
  general: [7, 8, 9],
  notices: [7, 6, 8],
  people: [7, 9, 8],
  profile: [9, 12],
  shortcuts: [6, 3, 16, 19],
} satisfies Record<SettingsSection, readonly number[]>;

const SettingsPart = ({ section }: { section: SettingsSection }) => (
  <div className={`${COLUMN} gap-6 pt-8`}>
    <div>
      <p className="font-heading text-lg">{SETTINGS_LABEL[section]}</p>
      <p className="text-muted text-sm">{SETTINGS_ABOUT[section]}</p>
    </div>
    <SettingWords names={SETTING_ROWS[section]} />
  </div>
);

const DatabasesPart = ({ route }: { route: DatabasesRoute }) => {
  if (route.kind === "database") {
    return <DatabaseSkeleton {...route} />;
  }

  return route.kind === "databases" ? (
    <DatabasesSkeleton />
  ) : (
    <DatabaseFormSkeleton />
  );
};

const Content = ({ route }: { route: Route }) => {
  if (isDatabases(route)) {
    return <DatabasesPart route={route} />;
  }

  switch (route.kind) {
    case "activity": {
      return <Activity status={route.status} />;
    }

    case "agents": {
      return <Agents status={route.status} />;
    }

    case "backups": {
      return <BackupsSkeleton />;
    }

    case "domains": {
      return <DomainsSkeleton />;
    }

    case "integrations": {
      return route.integration === undefined ? (
        <Integrations />
      ) : (
        <Integration id={route.integration} />
      );
    }

    case "look": {
      return <Looks />;
    }

    case "machine": {
      return <MachineSkeleton {...route} />;
    }

    case "machines": {
      return <Machines state={route.state} />;
    }

    case "overview": {
      return <Home />;
    }

    case "project": {
      return (
        <ProjectSkeleton
          head={
            <NameWords
              mark={
                <ProjectMark
                  className="size-5"
                  project={{ name: route.name }}
                />
              }
            >
              {route.name}
            </NameWords>
          }
          tab={route.tab}
        />
      );
    }

    case "project-form": {
      return <ProjectFormSkeleton isNew={route.of === null} />;
    }

    case "projects": {
      return <ProjectsSkeleton state={route.state} />;
    }

    case "provision": {
      return <NewMachine />;
    }

    case "record": {
      return <RecordSkeleton />;
    }

    case "releases": {
      return <ReleasesSkeleton state={route.state} />;
    }

    case "settings": {
      return <SettingsPart section={route.section} />;
    }

    case "topology": {
      return <Topology />;
    }

    default: {
      return route satisfies never;
    }
  }
};

const getServerSide = () => null;
const getServerRoute = () => null;

/**
 * The page while the hub has not answered once. What the page knows without the hub, such as its
 * menu, its tabs and a table's heads, is there as itself, and a bar stands only where the hub's
 * answer goes. How many rows a list has only the hub knows, so a list has a few that fade out.
 *
 * A screen reader hears one sentence instead. The HTML from the server is made before the browser
 * says which address is open, so it holds Home. A line of script in the layout hides that on any
 * other address until the page has read it, and leaves a wide window unpainted until it has read
 * the saved sidebar.
 */
export const HubSkeleton = () => {
  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    getServerRoute
  );

  const side = useSyncExternalStore(
    sidePreference.subscribe,
    sidePreference.get,
    getServerSide
  );

  const shown = route ?? router.getServerRoute();

  return (
    <div
      aria-busy="true"
      className="group/shell shell min-h-dvh transition-none"
      data-side={side ?? undefined}
      suppressHydrationWarning
    >
      <output className="sr-only">{waiting(false)}</output>
      <Side route={route} />
      <span
        aria-hidden="true"
        className="side:hidden text-muted fixed top-3 left-2 z-50 flex size-8 items-center justify-center"
      >
        <MenuIcon />
      </span>
      <main
        className={`${SHEET} transition-none`}
        data-guess={route === null ? "" : undefined}
        inert
      >
        <Bar route={shown} />
        <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 flex w-full flex-col gap-4 px-(--page-x) pt-(--page-y) pb-4 [--page-x:1rem] [--page-y:1rem]">
          <Content route={shown} />
        </div>
      </main>
    </div>
  );
};

"use client";

import { useEffect, useSyncExternalStore } from "react";
import type { ComponentType, ReactNode } from "react";

import { BrandMark } from "@/components/brand";
import { DotfilesSkeleton } from "@/components/dotfiles-frame";
import { Step } from "@/components/form";
import {
  CARD,
  CardFoot,
  COLUMN,
  PANEL,
  ROW_GRID,
  SHEET,
} from "@/components/frame";
import { useChords, useEarlyKey } from "@/components/go-keys";
import {
  ChevronIcon,
  HubLogo,
  MenuIcon,
  Outline,
  SearchIcon,
  SidebarIcon,
} from "@/components/icons";
import { FlushTable, Toolbar } from "@/components/list";
import { MarketSkeleton } from "@/components/market-list";
import { WAY_TILE, WAY_TILES, WayWords } from "@/components/new-machine";
import { TWO_COLUMNS } from "@/components/provision";
import { SettingWords } from "@/components/setting";
import { SIDE_ROW, SIDE_TITLE } from "@/components/sidebar";
import { CopySetupSkeleton } from "@/components/skeleton-copy";
import { FactorySkeleton } from "@/components/skeleton-factory";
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
  BackupSetupSkeleton,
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
import { StorageSkeleton } from "@/components/skeleton-storage";
import { ProjectMark, SubjectMark } from "@/components/subject-mark";
import { FIND_LABEL, MapBar } from "@/components/topology-frame";
import { useListed } from "@/components/use-listed";
import { loadTopology } from "@/components/use-topology-page";
import { PROVIDER_KINDS, providerFields, PROVIDERS } from "@/lib/blueprint";
import { LOOK_BANDS } from "@/lib/look";
import { waiting } from "@/lib/machines";
import { areasFor, currentOf, navLevelOf, SETTINGS_GROUPS } from "@/lib/nav";
import type { Area } from "@/lib/nav";
import { NEW_MACHINE_WAYS } from "@/lib/new-machine";
import type { NewMachineWay } from "@/lib/new-machine";
import { opsSaid, SERVER_START, STEP_TITLES, SUMMARY } from "@/lib/provision";
import {
  hrefOf,
  isBackups,
  isDatabases,
  router,
  SETTINGS_LABEL,
} from "@/lib/route";
import type {
  BackupsRoute,
  DatabasesRoute,
  Route,
  SettingsSection,
} from "@/lib/route";
import { FEW, fadeAt } from "@/lib/skeleton";
import type { Step as CrumbStep } from "@/lib/steps";
import { stepsOf } from "@/lib/steps";
import {
  COLUMN_HEAD,
  COLUMN_HIDES,
  COLUMNS,
  MACHINE_LIST_TABS,
} from "@/lib/table";
import { ACTIVITY_HEADS, ACTIVITY_SHOWS, ACTIVITY_TABS } from "@/lib/timeline";
import type { ActivityShow } from "@/lib/timeline";
import { sidePreference } from "@/lib/view";

interface SideProps {
  route: Route | null;
}

const SideRow = ({
  current,
  icon,
  label,
  to,
}: Pick<Area, "icon" | "label" | "to"> & { current: boolean }) => (
  <a
    className={`${SIDE_ROW} hover:text-fg ${current ? "bg-fg/8 text-fg" : "text-muted hover:bg-fg/4"}`}
    href={hrefOf(to)}
    tabIndex={-1}
  >
    <Outline className="size-3.5 shrink-0" name={icon} />
    {label}
  </a>
);

const ROUND = "text-muted size-7 shrink-0 place-items-center";

const SideBack = () => {
  const to = useSyncExternalStore(
    router.subscribe,
    router.getOutside,
    router.getServerRoute
  );

  return <SideRow current={false} icon="back" label="Back" to={to} />;
};

const Side = ({ route }: SideProps) => {
  const groups = areasFor(null, useListed(route ?? router.getServerRoute()));

  return (
    <aside aria-hidden="true" className="side max-side:hidden transition-none">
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
      <div
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-3 pt-2"
        data-guess={route === null ? "" : undefined}
        key={navLevelOf(route)}
      >
        {route?.kind === "settings" ? <SideBack /> : null}
        {(route?.kind === "settings" ? SETTINGS_GROUPS : groups).map(
          ({ areas, title }) => (
            <div key={title}>
              {title === null ? null : (
                <span className={SIDE_TITLE}>{title}</span>
              )}
              <div className="flex flex-col gap-px">
                {areas.map(({ icon, label, to }) => (
                  <SideRow
                    current={
                      route !== null && currentOf(route, to) !== undefined
                    }
                    icon={icon}
                    key={label}
                    label={label}
                    to={to}
                  />
                ))}
              </div>
            </div>
          )
        )}
      </div>
    </aside>
  );
};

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

const FIGURES = ["Machines", "Factory", "Fullest memory", "Fullest disk"];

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
  name: { narrow: "name", room: 26 },
  state: { letters: 7, narrow: "state", room: 11 },
  system: { narrow: "fact", room: 9 },
} satisfies Record<
  (typeof COLUMNS)[number]["key"],
  Pick<Column, "letters" | "narrow" | "room">
>;

const MACHINE_COLUMNS = COLUMNS.map(({ key }) => ({
  ...MACHINE_WORDS[key],
  className: `${COLUMN_HIDES[key]} ${key === "name" ? "@max-[46rem]:*:w-40!" : ""} ${key === "system" ? "@max-[40rem]:block" : ""}`,
  head: COLUMN_HEAD[key],
})) satisfies readonly Column[];

const ACTIVITY_COLUMNS = [
  { head: ACTIVITY_HEADS[0], letters: 8, narrow: "fact", room: 11 },
  { head: ACTIVITY_HEADS[1], narrow: "name", room: 30 },
  { head: ACTIVITY_HEADS[2], room: 12 },
  { head: ACTIVITY_HEADS[3], room: 8 },
  {
    className: "@min-[40rem]:w-full",
    head: ACTIVITY_HEADS[4],
    narrow: "state",
  },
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

const ACTIVITY_TAB_LIST = ACTIVITY_SHOWS.map((key) => ({
  key,
  label: ACTIVITY_TABS[key],
}));

export const ActivitySkeleton = ({ show }: { show: ActivityShow }) => (
  <>
    <TabWords current={show} tabs={ACTIVITY_TAB_LIST} />
    <Toolbar>
      <SearchBox>Search activity</SearchBox>
    </Toolbar>
    <FlushTable label="Activity">
      <TableWords columns={ACTIVITY_COLUMNS} dated named={1} />
    </FlushTable>
  </>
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

const ProviderPart = () => (
  <div className="@container flex flex-col gap-6">
    <span className="h-9" />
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

const ServerPart = () => (
  <div className={`${CARD} max-w-(--measure)`}>
    <div className="flex flex-col gap-4 p-4">
      <LineOf>Name</LineOf>
      <div className="flex items-start gap-x-4">
        <p className="text-muted min-w-0 flex-1 text-sm text-pretty">
          {opsSaid(SERVER_START.draft.ops)}
        </p>
        <span className="h-8 w-20 shrink-0" />
      </div>
    </div>
    <CardFoot note="Its code works once, for ten minutes.">
      <span className="h-7" />
    </CardFoot>
  </div>
);

const BoxPart = () => (
  <div className="flex flex-col gap-6">
    <span className="h-9" />
    <div className={`${CARD} h-48 max-w-(--measure)`} />
  </div>
);

const WAY_PARTS = {
  code: () => <div className={`${CARD} h-88 max-w-(--measure)`} />,
  provider: ProviderPart,
  server: ServerPart,
} satisfies Record<NewMachineWay, () => ReactNode>;

const NewMachine = ({
  box,
  way = "server",
}: Pick<Extract<Route, { kind: "provision" }>, "box" | "way">) => {
  const Part = box === undefined ? WAY_PARTS[way] : BoxPart;

  return (
    <div className="@container flex flex-col gap-6">
      <div className={`${WAY_TILES} max-w-(--measure)`}>
        {NEW_MACHINE_WAYS.map((each) => (
          <span className={WAY_TILE} key={each}>
            <WayWords way={each} />
          </span>
        ))}
      </div>
      <Part />
    </div>
  );
};

const Icons = ({ count }: { count: number }) => (
  <span>
    {[1, 2, 3, 4].slice(0, count).map((each) => (
      <i key={each} />
    ))}
  </span>
);

/**
 * The map's frame at the size it keeps, with the boxes that most maps have in it. The page of the
 * map loads while this stands, and no other page asks for it.
 */
export const TopologySkeleton = () => {
  useEffect(() => {
    void loadTopology();
  }, []);

  return (
    <div className="topology">
      <MapBar>
        <span className="text-sm">
          <Word letters={22} />
        </span>
        <SearchBox>{FIND_LABEL}</SearchBox>
      </MapBar>
      <div className="topology-room">
        <div className="topology-bones">
          <Icons count={1} />
          <div>
            <Icons count={2} />
            <div>
              <Icons count={2} />
              <Icons count={4} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

const SETTING_ROWS = {
  agents: [10, 12],
  appearance: [5, 7],
  general: [7, 8, 9],
  notices: [7, 6, 8],
  people: [7, 9, 8],
  profile: [9, 12],
  shortcuts: [6, 3, 16, 19, 16, 22],
} satisfies Record<SettingsSection, readonly number[]>;

const SettingsPart = ({ section }: { section: SettingsSection }) => (
  <div className={`${COLUMN} gap-6 pt-8`}>
    <p className="font-heading text-lg">{SETTINGS_LABEL[section]}</p>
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

const BackupsPart = ({ route }: { route: BackupsRoute }) =>
  route.kind === "backups" ? <BackupsSkeleton /> : <BackupSetupSkeleton />;

const PLAIN = {
  domains: DomainsSkeleton,
  look: Looks,
  overview: Home,
  storage: StorageSkeleton,
  topology: TopologySkeleton,
} satisfies Partial<Record<Route["kind"], ComponentType>>;

const isPlain = (
  route: Route
): route is Extract<Route, { kind: keyof typeof PLAIN }> =>
  Object.hasOwn(PLAIN, route.kind);

const Content = ({ route }: { route: Route }) => {
  if (isDatabases(route)) {
    return <DatabasesPart route={route} />;
  }

  if (isBackups(route)) {
    return <BackupsPart route={route} />;
  }

  if (isPlain(route)) {
    const Part = PLAIN[route.kind];

    return <Part />;
  }

  switch (route.kind) {
    case "activity": {
      return <ActivitySkeleton show={route.show} />;
    }

    case "agents": {
      return <FactorySkeleton />;
    }

    case "copy-setup": {
      return <CopySetupSkeleton {...route} />;
    }

    case "marketplace": {
      return <MarketSkeleton entry={route.entry} show={route.show} />;
    }

    case "machine": {
      return <MachineSkeleton {...route} />;
    }

    case "machines": {
      return <Machines state={route.state} />;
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

    case "dotfiles": {
      return <DotfilesSkeleton part={route.part} set={route.set} />;
    }

    case "projects": {
      return <ProjectsSkeleton state={route.state} />;
    }

    case "provision": {
      return <NewMachine box={route.box} way={route.way} />;
    }

    case "releases": {
      return <ReleasesSkeleton state={route.state} />;
    }

    case "settings": {
      return <SettingsPart section={route.section} />;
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

  useChords();
  useEarlyKey();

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

"use client";

import { useSyncExternalStore } from "react";

import {
  ACTION,
  CARD,
  CardFoot,
  COLUMN,
  INTEGRATION_ABOUT,
  INTEGRATION_ROW,
  INTEGRATION_WORDS,
  PANEL,
  PILL,
  ROW_GRID,
  SHEET,
} from "@/components/frame";
import { MenuIcon } from "@/components/icons";
import { FlushTable, Toolbar } from "@/components/list";
import { TWO_COLUMNS } from "@/components/provision";
import { SettingWords } from "@/components/setting";
import { SIDE_ROW, SIDE_TITLE } from "@/components/sidebar";
import { MachineSkeleton } from "@/components/skeleton-machine";
import {
  Glyph,
  LineOf,
  PillWord,
  SearchBox,
  Skeleton,
  TableWords,
  TabWords,
  TileMark,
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
  ReleasesSkeleton,
} from "@/components/skeleton-projects";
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
import { STEP_TITLES, SUMMARY } from "@/lib/provision";
import { RECORD_HEADS } from "@/lib/record";
import { hasActions, isDatabases, router, SETTINGS_LABEL } from "@/lib/route";
import type { DatabasesRoute, Route, SettingsSection } from "@/lib/route";
import { SETTINGS_ABOUT } from "@/lib/settings";
import { FEW } from "@/lib/skeleton";
import type { Step } from "@/lib/steps";
import { stepsOf } from "@/lib/steps";
import {
  COLUMN_HEAD,
  COLUMN_HIDES,
  COLUMNS,
  MACHINE_LIST_TABS,
} from "@/lib/table";
import { LEGEND } from "@/lib/topology";
import { sidePreference } from "@/lib/view";

interface SideProps {
  route: Route | null;
}

const Side = ({ route }: SideProps) => (
  <aside className="side max-side:hidden transition-none" inert>
    <div className="mt-2 flex h-11 shrink-0 items-center gap-1 px-3">
      <span className="text-nav flex h-7 flex-1 items-center gap-2 pl-1 font-semibold">
        <Skeleton className="size-5 rounded-full" />
        <Word letters={9} />
      </span>
      <Glyph className="size-7" />
      <Glyph className="hidden size-7 pointer-fine:grid" />
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-3 pt-2">
      {route?.kind === "settings" ? (
        <span className={SIDE_ROW}>
          <Skeleton className="rounded-chip size-3.5" />
          <Word>Back</Word>
        </span>
      ) : null}
      {(route?.kind === "settings" ? SETTINGS_GROUPS : AREA_GROUPS).map(
        ({ areas, title }) => (
          <div key={title}>
            {title === null ? null : (
              <span className={SIDE_TITLE}>
                <Word>{title}</Word>
              </span>
            )}
            <div className="flex flex-col gap-px">
              {areas.map(({ label, to }) => (
                <span
                  className={`${SIDE_ROW} ${route !== null && currentOf(route, to) !== undefined ? "bg-fg/8" : ""}`}
                  key={label}
                >
                  <Skeleton className="rounded-chip size-3.5" />
                  <Word>{label}</Word>
                </span>
              ))}
            </div>
          </div>
        )
      )}
    </div>
  </aside>
);

const Crumb = ({ route }: { route: Route }) => {
  const steps = stepsOf(route, null);
  const deep = steps.length > 1;

  return (
    <span className="side:text-nav side:font-medium flex min-w-0 items-center gap-2 overflow-hidden text-sm whitespace-nowrap">
      <span
        className={`flex shrink-0 items-center gap-2 ${deep ? "max-side:hidden" : ""}`}
      >
        <Skeleton className="size-4" />
        <span className="max-side:hidden">
          <Word>devbox</Word>
        </span>
      </span>
      {steps.map(({ brand, href, label }: Step, index) => (
        <span
          className={`flex min-w-0 items-center gap-2 ${href === null ? "" : "shrink-0 max-[22.5rem]:hidden"}`}
          key={label}
        >
          <span
            className={`size-3 shrink-0 ${deep && index === 0 ? "max-side:hidden" : ""}`}
          />
          {brand === undefined ? null : <Skeleton className="size-4" />}
          <Word>{label}</Word>
        </span>
      ))}
    </span>
  );
};

const Bar = ({ route }: { route: Route }) => (
  <div className="border-line side:h-11 side:pr-2 side:pl-4 pointer-fine:side:group-data-[side=folded]/shell:pl-2 flex h-14 items-center gap-2 border-b pr-4 pl-12">
    <Glyph className="pointer-fine:side:group-data-[side=folded]/shell:grid hidden size-7" />
    <Crumb route={route} />
    <span className="ml-auto flex shrink-0 items-center gap-2">
      <Glyph className="max-side:hidden size-7.5" />
      {route.kind === "machine" ? (
        <>
          <Glyph className="edge size-[1.8rem] rounded-full [--fill:var(--page)]" />
          <PillWord>
            Open<span className="max-side:hidden"> T3 Code</span>
          </PillWord>
        </>
      ) : null}
      {route.kind === "project" ? (
        <>
          <span className="max-side:hidden">
            <PillWord icon>Visit</PillWord>
          </span>
          <PillWord>Change</PillWord>
        </>
      ) : null}
      <span className={hasActions(route) ? "max-side:hidden" : ""}>
        <PillWord icon>New</PillWord>
      </span>
    </span>
  </div>
);

const FIGURES = ["Machines", "Agents", "Fullest memory", "Fullest disk"];

const LOOK_ROW = `items-start ${ROW_GRID}`;

const MenuWord = () => (
  <Skeleton className="size-[1.8rem] rounded-full @max-4xl:hidden" />
);

const Looks = () => (
  <div className="@container flex flex-col gap-1">
    <span className="bg-fg/4 rounded-panel flex h-8 items-center gap-2 px-3 text-xs">
      <Word>{LOOK_BANDS[0].title}</Word>
    </span>
    <div className="flex flex-col">
      {FEW.map((name) => (
        <span className={LOOK_ROW} key={name}>
          <span className="flex min-w-0 items-center gap-3">
            <Skeleton className="size-5" />
            <span className="flex min-w-0 flex-col">
              <span className="leading-5.25">
                <Word letters={name} />
              </span>
              <span className="text-xs leading-normal">
                <Word letters={20} />
              </span>
            </span>
          </span>
          <span className="flex gap-4">
            <Skeleton className="mt-2 size-1.5 rounded-full" />
            <span className="flex min-w-0 flex-col">
              <Word letters={24} />
              <span className="text-xs">
                <Word letters={36} />
              </span>
            </span>
          </span>
          <span className="text-xs leading-5.25">
            <Word letters={6} />
          </span>
          <MenuWord />
        </span>
      ))}
    </div>
  </div>
);

const Home = () => (
  <div className="@container flex flex-col gap-6">
    <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
      {FIGURES.map((figure) => (
        <span className={`${PANEL} flex flex-col p-4 text-xs`} key={figure}>
          <Word>{figure}</Word>
          <span className="text-lg">
            <Word letters={7} />
          </span>
          <Skeleton className="my-2 h-1 rounded-full" />
          <Word letters={8} />
        </span>
      ))}
    </div>
    <div className="flex flex-col gap-1">
      <span className="bg-fg/4 rounded-panel flex h-8 items-center gap-2 px-3 text-xs">
        <Word>Needs a look</Word>
      </span>
      <div className="flex flex-col">
        {FEW.map((name) => (
          <span className={`items-center ${ROW_GRID}`} key={name}>
            <span className="flex min-w-0 items-center gap-3">
              <Skeleton className="size-5" />
              <span className="flex min-w-0 flex-col">
                <span className="leading-5.25">
                  <Word letters={name} />
                </span>
                <span className="text-xs leading-normal">
                  <Word letters={20} />
                </span>
              </span>
            </span>
            <span className="flex items-center gap-2">
              <Skeleton className="size-1.5 rounded-full" />
              <Word letters={22} />
            </span>
            <span className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs @4xl:justify-end">
              {["CPU", "Memory", "Disk"].map((reading) => (
                <span className="flex items-center gap-2" key={reading}>
                  <Word>{reading}</Word>
                  <Word letters={3} />
                </span>
              ))}
              <Word letters={8} />
            </span>
            <MenuWord />
          </span>
        ))}
      </div>
    </div>
  </div>
);

const Metered = ({ letters }: { letters: number }) => (
  <span className="flex w-fit items-center gap-2">
    <Skeleton className="h-1 w-9 @max-[54rem]:hidden" />
    <Word letters={letters} />
  </span>
);

const Marked = ({ letters }: { letters: number }) => (
  <span className="flex items-center gap-2">
    <Skeleton className="size-4" />
    <Word letters={letters} />
  </span>
);

const MACHINE_CELLS = {
  apps: () => <Skeleton className="h-5 w-16 rounded-full" />,
  cpu: () => <Metered letters={4} />,
  days: () => (
    <span className="flex w-fit items-center gap-2">
      <Skeleton className="h-4 w-37" />
      <Word letters={6} />
    </span>
  ),
  disk: () => <Metered letters={11} />,
  memory: () => <Metered letters={10} />,
  name: (name) => (
    <span className="flex w-fit gap-3">
      <span className="w-2" />
      <span className="flex min-w-0 flex-col overflow-hidden @max-[46rem]:max-w-28">
        <Word letters={name} />
        <span className="font-mono text-xs leading-normal">
          <Word letters={22} />
        </span>
      </span>
    </span>
  ),
  state: () => <Marked letters={8} />,
  system: () => <Marked letters={6} />,
} satisfies Record<(typeof COLUMNS)[number]["key"], Column["cell"]>;

const MACHINE_COLUMNS = COLUMNS.map(({ key }) => ({
  cell: MACHINE_CELLS[key],
  className: COLUMN_HIDES[key],
  head: COLUMN_HEAD[key],
})) satisfies readonly Column[];

const AGENT_CELLS = {
  Agent: (name) => <Marked letters={name} />,
  Machine: () => <Marked letters={7} />,
  Project: () => <Word letters={7} />,
  Status: () => <Marked letters={10} />,
} satisfies Record<(typeof AGENT_HEADS)[number], Column["cell"]>;

const RUN_CELLS = {
  Machine: () => <Marked letters={7} />,
  State: () => <Word letters={6} />,
  Took: () => <Word letters={3} />,
  What: (name) => <Word letters={name + 14} />,
  When: () => <Word letters={12} />,
} satisfies Record<(typeof RUN_HEADS)[number], Column["cell"]>;

const RUN_WIDTHS = {
  Machine: "",
  State: "",
  Took: "w-full",
  What: "@4xl:min-w-96",
  When: "",
} satisfies Record<(typeof RUN_HEADS)[number], string>;

const AGENT_COLUMNS = AGENT_HEADS.map((head) => ({
  cell: AGENT_CELLS[head],
  className: head === "Machine" ? "w-full" : "",
  head,
})) satisfies readonly Column[];

const RUN_COLUMNS = RUN_HEADS.map((head) => ({
  cell: RUN_CELLS[head],
  className: RUN_WIDTHS[head],
  head,
})) satisfies readonly Column[];

const RECORD_CELLS = {
  Machine: () => <Marked letters={7} />,
  Outcome: () => (
    <span className="pl-4">
      <Word letters={6} />
    </span>
  ),
  What: (name) => <Word letters={name + 10} />,
  When: () => <Word letters={12} />,
  Who: () => <Marked letters={9} />,
} satisfies Record<(typeof RECORD_HEADS)[number], Column["cell"]>;

const RECORD_COLUMNS = RECORD_HEADS.map((head) => ({
  cell: RECORD_CELLS[head],
  className: head === "Outcome" ? "w-full" : "",
  head,
})) satisfies readonly Column[];

const Machines = ({ state }: { state: string | null }) => (
  <>
    <TabWords counted current={state ?? "all"} tabs={MACHINE_LIST_TABS} />
    <Toolbar>
      <SearchBox>Search machines</SearchBox>
      <PillWord icon>Name</PillWord>
    </Toolbar>
    <FlushTable label="Machines">
      <TableWords columns={MACHINE_COLUMNS} menu names={FEW} />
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
      <TableWords columns={AGENT_COLUMNS} names={FEW.slice(0, 3)} />
    </FlushTable>
    <p className="max-w-(--measure) text-sm">
      <Word>An agent started outside Rex does not show.</Word>
    </p>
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
      <TableWords
        columns={RUN_COLUMNS}
        lead={
          <tr>
            <th className="bg-fg/4 h-8 text-sm" colSpan={RUN_HEADS.length}>
              <Word letters={12} />
            </th>
          </tr>
        }
        names={FEW}
        rowClassName="[&>td]:h-11.25"
      />
    </FlushTable>
  </>
);

/** The record while the hub has not said it, which its page shows too. */
export const RecordSkeleton = () => (
  <>
    <Toolbar>
      <SearchBox>Search the record</SearchBox>
    </Toolbar>
    <FlushTable label="Record">
      <TableWords
        columns={RECORD_COLUMNS}
        lead={
          <tr>
            <th className="bg-fg/4 h-8 text-sm" colSpan={RECORD_HEADS.length}>
              <Word letters={12} />
            </th>
          </tr>
        }
        names={FEW}
        rowClassName="[&>td]:h-11.25"
      />
    </FlushTable>
  </>
);

const CommandBox = () => (
  <span className="edge rounded-panel flex h-8.5 items-center overflow-hidden px-4 text-xs">
    <Word letters={36} />
  </span>
);

const Steps = ({ children }: { children?: string }) => (
  <div className={`${PANEL} flex flex-col gap-3 p-4 text-sm`}>
    {children === undefined ? null : (
      <p>
        <Word>{children}</Word>
      </p>
    )}
    <CommandBox />
  </div>
);

const SetUp = ({ id }: { id: IntegrationId }) => {
  switch (id) {
    case "cloudflare": {
      return (
        <div className={CARD}>
          <div className="p-4">
            <span className="edge rounded-panel block px-3 py-2 font-mono text-sm">
              <Word>Paste API token</Word>
            </span>
          </div>
          <CardFoot
            note={
              <p>
                <Word>{TOKEN_NOTE}</Word>
              </p>
            }
          >
            <span className={ACTION}>
              <Word>{INTEGRATIONS[id].action}</Word>
            </span>
          </CardFoot>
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

const Integration = ({ id }: { id: IntegrationId }) => {
  const { about, name } = INTEGRATIONS[id];

  return (
    <div className={`${COLUMN} gap-6 pt-8`}>
      <div className="flex items-center gap-3">
        <TileMark />
        <div className="min-w-0 flex-1">
          <p className="font-heading text-lg">
            <Word>{name}</Word>
          </p>
          <p className="text-sm">
            <Word>{about}</Word>
          </p>
        </div>
        <span className={PILL}>
          <Word>Docs</Word>
          <Skeleton className="size-3.5" />
        </span>
      </div>
      <SetUp id={id} />
    </div>
  );
};

const Integrations = () => (
  <div className={`${COLUMN} gap-8 pt-8`}>
    <p className="font-heading text-lg">
      <Word>Integrations</Word>
    </p>
    {INTEGRATION_GROUPS.map(({ ids, title }) => (
      <div key={title}>
        <p className="mb-2 text-sm">
          <Word>{title}</Word>
        </p>
        <div className={`${CARD} divide-line flex flex-col divide-y`}>
          {ids.map((id) => (
            <div className={`text-sm ${INTEGRATION_ROW}`} key={id}>
              <TileMark />
              <div className={INTEGRATION_WORDS}>
                <p className="font-heading">
                  <Word>{INTEGRATIONS[id].name}</Word>
                </p>
                <p className={INTEGRATION_ABOUT}>
                  <Word>{INTEGRATIONS[id].about}</Word>
                </p>
              </div>
              <span className={ACTION}>
                <Word>{INTEGRATIONS[id].action}</Word>
              </span>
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

const FILE_LINES = [2, 18, 14, 22, 19, 20, 24, 3, 14, 12, 34, 4, 8, 32, 3, 1];

const NewMachine = () => (
  <div className="@container flex flex-col gap-6">
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <p className="max-w-(--measure) min-w-0 flex-[1_1_20rem] text-sm">
        <Word>{SUMMARY}</Word>
      </p>
      <span className={PILL}>
        <Word>Docs</Word>
        <Skeleton className="size-3.5" />
      </span>
    </div>
    <div className={TWO_COLUMNS}>
      <div className="flex min-w-0 flex-col gap-8">
        {STEP_TITLES.map((title, index) => (
          <div
            className="grid grid-cols-[1.375rem_minmax(0,1fr)] gap-x-3"
            key={title}
          >
            <Skeleton className="size-5.5 rounded-full" />
            <div className="@container flex min-w-0 flex-col gap-3">
              <p className="flex min-h-5.5 items-center text-sm">
                <Word>{title}</Word>
              </p>
              {index === 0 ? (
                <div className="grid grid-cols-3 gap-2">
                  {PROVIDER_KINDS.map((kind) => (
                    <span
                      className="edge rounded-panel flex flex-col items-start gap-2 px-2 py-3 text-sm @sm:px-3"
                      key={kind}
                    >
                      <Skeleton className="size-5" />
                      <Word>{PROVIDERS[kind].name}</Word>
                    </span>
                  ))}
                </div>
              ) : null}
              {PROVISION_LINES[index]?.map((label) => (
                <LineOf key={label} tall={label === KEYS_LINE}>
                  {label}
                </LineOf>
              ))}
              {index === 0 ? (
                <div className="grid grid-cols-1 gap-x-3 gap-y-1 @lg:grid-cols-3">
                  {providerFields("hetzner").map(({ label }) => (
                    <LineOf key={label}>{label}</LineOf>
                  ))}
                </div>
              ) : null}
            </div>
          </div>
        ))}
      </div>
      <div className={`${CARD} flex flex-col`}>
        <span className="border-line flex min-h-12 items-center gap-2 border-b px-4 text-sm">
          <Skeleton className="size-4" />
          <Word>machine.json</Word>
        </span>
        <span className="flex flex-col p-4 font-mono text-xs leading-normal">
          {FILE_LINES.map((letters, line) => (
            <Word key={`${line + 1}:${letters}`} letters={letters} />
          ))}
        </span>
      </div>
    </div>
  </div>
);

const BANKS = ["above", "below"];

const PEERS = FEW.slice(0, 4);

const Topology = () => (
  <div className="@container">
    <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
      <p className="font-heading text-lg">
        <Word>Hub connections</Word>
      </p>
      <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs @max-xl:order-last @max-xl:w-full @max-xl:gap-x-2">
        {LEGEND.map(({ label }) => (
          <span className="flex items-center gap-2" key={label}>
            <Skeleton className="h-0.5 w-5.5 @max-xl:w-3" />
            <Word>{`0 ${label}`}</Word>
          </span>
        ))}
      </div>
      <SearchBox>Search machines</SearchBox>
    </div>
    <div className="topology-switch">
      <span className="topology-hub">
        <span className={HUB_TILE}>
          <Skeleton className="size-9" />
          <span>
            <Word letters={6} />
            <span className="mt-1 block text-xs">
              <Word letters={4} />
            </span>
          </span>
        </span>
      </span>
      {BANKS.map((bank) => (
        <span className="topology-bank" key={bank}>
          {PEERS.map((peer) => (
            <span className="topology-tile" key={peer}>
              <span className={`${PANEL} block h-full p-2`}>
                <span className="topology-device" />
                <span className="topology-caption">
                  <Skeleton className="size-4 @max-xl:hidden" />
                  <span className="min-w-0 text-sm">
                    <Word letters={7} />
                    <span className="text-muted mt-1 flex flex-wrap gap-x-2 text-xs">
                      <Word letters={6} />
                      <Word letters={4} />
                    </span>
                  </span>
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
  people: [9, 14],
  profile: [9, 12],
  shortcuts: [6, 3, 16, 19],
} satisfies Record<SettingsSection, readonly number[]>;

const SettingsPart = ({ section }: { section: SettingsSection }) => (
  <div className={`${COLUMN} gap-6 pt-8`}>
    <div>
      <p className="font-heading text-lg">
        <Word>{SETTINGS_LABEL[section]}</Word>
      </p>
      <p className="text-sm">
        <Word>{SETTINGS_ABOUT[section]}</Word>
      </p>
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
            <div className="flex flex-wrap items-center gap-3">
              <p className="font-heading side:text-2xl text-lg">
                <Word>{route.name}</Word>
              </p>
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          }
          tab={route.tab}
        />
      );
    }

    case "project-form": {
      return <ProjectFormSkeleton />;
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
 * The page while the hub has not answered once, laid out as the page that comes. It stands in the
 * page's own frames, tables and rows, and what the page says whatever the hub answers, such as its
 * tabs, a table's heads or an integration's sentence, sizes the bars that wait in its place. How
 * many rows a list has only the hub knows, so a list has a few.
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

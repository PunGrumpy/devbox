import type { ReactNode } from "react";

import { CARD, CardFoot, EmptyCard, PANEL } from "@/components/frame";
import { FlushTable, Toolbar } from "@/components/list";
import { ProjectBody } from "@/components/project-frame";
import {
  LineOf,
  PickWord,
  SearchBox,
  Skeleton,
  TableWords,
  TabWords,
  Word,
} from "@/components/skeleton-parts";
import type { Column } from "@/components/skeleton-parts";
import { TabSection } from "@/components/tab-parts";
import { BACKUP_HEADS } from "@/lib/backups";
import { DATABASE_FORM_STEPS, DATABASE_HEADS } from "@/lib/databases";
import { DOMAIN_HEADS } from "@/lib/domains";
import { SPEC_STEPS } from "@/lib/project-spec";
import { PROJECT_LIST_TABS } from "@/lib/project-table";
import { PROJECT_HEADS } from "@/lib/projects";
import { RELEASE_HEADS, RELEASE_LIST_TABS } from "@/lib/releases";
import {
  DATABASE_TAB_LABEL,
  DATABASE_TABS,
  PROJECT_TAB_LABEL,
  PROJECT_TABS,
} from "@/lib/route";
import type {
  DatabaseTab,
  ProjectFilter,
  ProjectTab,
  ReleaseFilter,
} from "@/lib/route";
import { FEW } from "@/lib/skeleton";

const CELLS = {
  Domains: () => <Word letters={18} />,
  Machine: () => (
    <span className="flex items-center gap-2">
      <Skeleton className="size-4" />
      <Word letters={7} />
    </span>
  ),
  Project: (name) => (
    <span className="flex flex-col">
      <Word letters={name} />
      <span className="text-xs">
        <Word letters={24} />
      </span>
    </span>
  ),
  State: () => (
    <span className="pl-4">
      <Word letters={6} />
    </span>
  ),
  "Visitors get": () => (
    <span className="flex flex-col">
      <Word letters={9} />
      <span className="text-xs">
        <Word letters={14} />
      </span>
    </span>
  ),
} satisfies Record<(typeof PROJECT_HEADS)[number], Column["cell"]>;

const PROJECT_COLUMNS = PROJECT_HEADS.map((head) => ({
  cell: CELLS[head],
  className: head === "Domains" ? "w-full" : "",
  head,
})) satisfies readonly Column[];

/** The list of projects before the hub has answered. */
export const ProjectsSkeleton = ({ state }: { state?: ProjectFilter }) => (
  <>
    <TabWords counted current={state ?? "all"} tabs={PROJECT_LIST_TABS} />
    <Toolbar>
      <SearchBox>Search projects</SearchBox>
    </Toolbar>
    <FlushTable label="Projects">
      <TableWords columns={PROJECT_COLUMNS} menu names={FEW} />
    </FlushTable>
  </>
);

const NamedWords = ({ name }: { name: number }) => (
  <span className="flex flex-col">
    <Word letters={name} />
    <span className="text-xs">
      <Word letters={18} />
    </span>
  </span>
);

const MarkedWords = () => (
  <span className="pl-4">
    <Word letters={9} />
  </span>
);

const columnsOf = <Head extends string>(
  heads: readonly Head[],
  cells: Record<Head, Column["cell"]>
) =>
  heads.map(
    (head, index) =>
      ({
        cell: cells[head],
        className: index === heads.length - 1 ? "w-full" : "",
        head,
      }) satisfies Column
  );

const RELEASE_COLUMNS = columnsOf(RELEASE_HEADS, {
  "Asked by": () => <Word letters={9} />,
  "Built from": () => <Word letters={7} />,
  Project: (name) => <NamedWords name={name} />,
  State: () => <MarkedWords />,
  When: () => <Word letters={6} />,
});

const DOMAIN_COLUMNS = columnsOf(DOMAIN_HEADS, {
  Certificate: () => <MarkedWords />,
  Domain: (name) => <Word letters={name + 12} />,
  "Leads to": () => <Word letters={7} />,
  Machine: CELLS.Machine,
});

const BACKUP_COLUMNS = columnsOf(BACKUP_HEADS, {
  "Last one that worked": () => <Word letters={6} />,
  Name: (name) => (
    <span className="flex items-center gap-3">
      <Skeleton className="size-4" />
      <NamedWords name={name} />
    </span>
  ),
  State: () => <MarkedWords />,
});

const DATABASE_COLUMNS = columnsOf(DATABASE_HEADS, {
  Database: (name) => <Word letters={name} />,
  "Last backup": () => <Word letters={6} />,
  Machine: CELLS.Machine,
  Projects: () => <Word letters={5} />,
  State: () => <MarkedWords />,
  Version: () => <Word letters={13} />,
});

/** The list of databases before the hub has answered. */
export const DatabasesSkeleton = () => (
  <>
    <Toolbar>
      <SearchBox>Search databases</SearchBox>
    </Toolbar>
    <FlushTable label="Databases">
      <TableWords columns={DATABASE_COLUMNS} names={FEW} />
    </FlushTable>
  </>
);

/** The list of releases before the hub has answered. */
export const ReleasesSkeleton = ({ state }: { state?: ReleaseFilter }) => (
  <>
    <TabWords counted current={state ?? "all"} tabs={RELEASE_LIST_TABS} />
    <Toolbar>
      <SearchBox>Search releases</SearchBox>
    </Toolbar>
    <FlushTable label="Releases">
      <TableWords columns={RELEASE_COLUMNS} names={FEW} />
    </FlushTable>
  </>
);

/** The list of domains before the hub has answered. */
export const DomainsSkeleton = () => (
  <>
    <Toolbar>
      <SearchBox>Search domains</SearchBox>
    </Toolbar>
    <FlushTable label="Domains">
      <TableWords columns={DOMAIN_COLUMNS} menu names={FEW} />
    </FlushTable>
  </>
);

/** The list of backups before the hub has answered. */
export const BackupsSkeleton = () => (
  <>
    <Toolbar>
      <SearchBox>Search backups</SearchBox>
    </Toolbar>
    <FlushTable label="Backups">
      <TableWords columns={BACKUP_COLUMNS} menu names={FEW} />
    </FlushTable>
  </>
);

const Head = ({ children }: { children: string }) => (
  <>
    <span className="bg-line block h-px w-full" />
    <span className="flex min-h-11 items-center py-2 text-sm">
      <Word>{children}</Word>
    </span>
  </>
);

const FactWords = ({ label, letters }: { label: string; letters: number }) => (
  <span className="flex items-center gap-2">
    <span className="w-20 shrink-0 @lg:w-auto @4xl:w-20">
      <Word>{label}</Word>
    </span>
    <Word letters={letters} />
  </span>
);

const FACTS = [
  { label: "Runs on", letters: 9 },
  { label: "Repo", letters: 19 },
  { label: "Branch", letters: 4 },
  { label: "Checked at", letters: 12 },
  { label: "Domains", letters: 16 },
] as const;

const RowWords = () => (
  <div className={`${CARD} divide-line flex flex-col divide-y`}>
    {FEW.map((name) => (
      <span
        className="flex items-center justify-between gap-4 px-4 py-3 text-sm"
        key={name}
      >
        <Word letters={7} />
        <Word letters={name + 8} />
      </span>
    ))}
  </div>
);

const SecretWords = () => (
  <div>
    <Head>Secrets</Head>
    <div className={`${PANEL} p-4 text-sm`}>
      <Word letters={24} />
    </div>
  </div>
);

const SET_TO = [
  { label: "Repo and branch", letters: 24 },
  { label: "Port", letters: 4 },
  { label: "Checked at", letters: 8 },
  { label: "Domains", letters: 16 },
  { label: "HTTPS", letters: 26 },
  { label: "Folders it keeps", letters: 9 },
] as const;

const Settings = () => (
  <>
    <div>
      <Head>Setup</Head>
      <div className={`${CARD} divide-line flex flex-col divide-y`}>
        {SET_TO.map(({ label, letters }) => (
          <span
            className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm"
            key={label}
          >
            <span className="w-44 shrink-0">
              <Word>{label}</Word>
            </span>
            <span className="flex-[1_1_12rem]">
              <Word letters={letters} />
            </span>
          </span>
        ))}
      </div>
    </div>
    <SecretWords />
  </>
);

const Overview = () => (
  <ProjectBody
    facts={
      <div className="flex flex-col gap-x-8 gap-y-3 text-sm @lg:flex-row @lg:flex-wrap @4xl:flex-col @4xl:flex-nowrap">
        {FACTS.map((fact) => (
          <FactWords key={fact.label} {...fact} />
        ))}
      </div>
    }
  >
    <div>
      <Head>What visitors get</Head>
      <div className={CARD}>
        <div className="p-4">
          <p className="text-lg">
            <Word letters={9} />
          </p>
          <p className="mt-1 text-sm">
            <Word letters={28} />
          </p>
        </div>
        <CardFoot note={<Word letters={36} />}>
          <Skeleton className="h-9 w-24 rounded-full" />
          <Skeleton className="h-9 w-20 rounded-full" />
        </CardFoot>
      </div>
    </div>
    <div>
      <Head>Newest releases</Head>
      <RowWords />
    </div>
  </ProjectBody>
);

const DATABASE_FACTS = [
  { label: "Runs on", letters: 9 },
  { label: "Version", letters: 13 },
  { label: "Image", letters: 18 },
  { label: "Volume", letters: 18 },
] as const;

const PanelWords = ({ title }: { title: string }) => (
  <div>
    <Head>{title}</Head>
    <div className={CARD}>
      <p className="p-4 text-sm">
        <Word letters={36} />
      </p>
      <CardFoot note={<Word letters={28} />}>
        <Skeleton className="h-9 w-24 rounded-full" />
      </CardFoot>
    </div>
  </div>
);

const DATABASE_WORDS = {
  backups: () => (
    <div>
      <Head>Dumps</Head>
      <RowWords />
    </div>
  ),
  overview: () => (
    <ProjectBody
      facts={
        <div className="flex flex-col gap-x-8 gap-y-3 text-sm @lg:flex-row @lg:flex-wrap @4xl:flex-col @4xl:flex-nowrap">
          {DATABASE_FACTS.map((fact) => (
            <FactWords key={fact.label} {...fact} />
          ))}
        </div>
      }
    >
      <PanelWords title="What runs" />
      <PanelWords title="Projects" />
    </ProjectBody>
  ),
  settings: () => (
    <>
      <PanelWords title="Update" />
      <PanelWords title="Remove this database" />
    </>
  ),
} satisfies Record<DatabaseTab, () => ReactNode>;

const TAB_WORDS = {
  data: () => (
    <div>
      <Head>Folders it keeps</Head>
      <RowWords />
    </div>
  ),
  logs: () => (
    <TabSection
      action={<PickWord>What the app prints</PickWord>}
      title={<Word>Logs</Word>}
    >
      <EmptyCard>
        <Word>Reading what its container printed last.</Word>
      </EmptyCard>
    </TabSection>
  ),
  overview: Overview,
  releases: () => (
    <div>
      <Head>Releases</Head>
      <RowWords />
    </div>
  ),
  settings: Settings,
} satisfies Record<ProjectTab, () => ReactNode>;

const TABS = PROJECT_TABS.map((key) => ({
  key,
  label: PROJECT_TAB_LABEL[key],
}));

interface ProjectSkeletonProps {
  /** Its name, as a bar or as the heading itself. */
  head: ReactNode;
  tab: ProjectTab;
}

/** One project's page before the hub has answered: its name, its tabs, and the one it opens on. */
export const ProjectSkeleton = ({ head, tab }: ProjectSkeletonProps) => {
  const Content = TAB_WORDS[tab];

  return (
    <>
      <div className="side:gap-3 flex flex-col gap-4">
        <div>
          {head}
          <p className="mt-2 text-sm leading-normal" inert>
            <Word letters={36} />
          </p>
        </div>
        <div className="[--page-y:0rem]" inert>
          <TabWords current={tab} tabs={TABS} />
        </div>
      </div>
      <div className="flex flex-col gap-6 pt-2" inert>
        <Content />
      </div>
    </>
  );
};

const DATABASE_TAB_WORDS = DATABASE_TABS.map((key) => ({
  key,
  label: DATABASE_TAB_LABEL[key],
}));

/** One database's page before the hub has answered. Its address says its name and its tab. */
export const DatabaseSkeleton = ({
  name,
  tab,
}: {
  name: string;
  tab: DatabaseTab;
}) => {
  const Content = DATABASE_WORDS[tab];

  return (
    <>
      <div className="side:gap-3 flex flex-col gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <p className="font-heading side:text-2xl text-lg">
              <Word>{name}</Word>
            </p>
            <Skeleton className="h-6 w-20 rounded-full" />
          </div>
          <p className="mt-2 text-sm leading-normal">
            <Word letters={24} />
          </p>
        </div>
        <div className="[--page-y:0rem]">
          <TabWords current={tab} tabs={DATABASE_TAB_WORDS} />
        </div>
      </div>
      <div className="flex flex-col gap-6 pt-2">
        <Content />
      </div>
    </>
  );
};

const DOMAINS_LINE = "Domains, one on each line";
const DATA_LINE = "Folders in the container, one on each line, if any";

const FORM_LINES = [
  ["Name"],
  ["Repo", "Branch"],
  ["Port its container listens on", "Path that answers once it is up"],
  [DOMAINS_LINE],
  [DATA_LINE],
] as const;

interface FormWordsProps {
  lines: readonly (readonly string[])[];
  titles: readonly string[];
}

const FormWords = ({ lines, titles }: FormWordsProps) => (
  <div className="flex max-w-(--measure) flex-col gap-8">
    {titles.map((title, index) => (
      <div
        className="grid grid-cols-[1.375rem_minmax(0,1fr)] gap-x-3"
        key={title}
      >
        <Skeleton className="size-5.5 rounded-full" />
        <div className="@container flex min-w-0 flex-col gap-3">
          <p className="flex min-h-5.5 items-center text-sm">
            <Word>{title}</Word>
          </p>
          <div className="grid grid-cols-1 gap-x-3 gap-y-1 @lg:auto-cols-fr @lg:grid-flow-col">
            {lines[index]?.map((label) => (
              <LineOf
                key={label}
                tall={label === DOMAINS_LINE || label === DATA_LINE}
              >
                {label}
              </LineOf>
            ))}
          </div>
        </div>
      </div>
    ))}
  </div>
);

/** The form that sets a project up before the hub has answered. */
export const ProjectFormSkeleton = () => (
  <FormWords lines={FORM_LINES} titles={SPEC_STEPS} />
);

/** The form that makes a database before the hub has answered. */
export const DatabaseFormSkeleton = () => (
  <FormWords lines={[[], ["Name"], []]} titles={DATABASE_FORM_STEPS} />
);

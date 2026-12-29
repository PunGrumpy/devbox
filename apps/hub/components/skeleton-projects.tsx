import type { ReactNode } from "react";

import { Step } from "@/components/form";
import { CARD, EmptyCard, Frame } from "@/components/frame";
import { FlushTable, Toolbar } from "@/components/list";
import { ProjectBody } from "@/components/project-frame";
import {
  LineOf,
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
import { BACKUP_SETUP_STEPS } from "@/lib/memory-backups";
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
import { FEW, fadeAt } from "@/lib/skeleton";

type Cell = Omit<Column, "className" | "head">;

const columnsOf = <Head extends string>(
  heads: readonly Head[],
  cells: Record<Head, Cell>
) =>
  heads.map(
    (head, index) =>
      ({
        ...cells[head],
        className: index === heads.length - 1 ? "@min-[40rem]:w-full" : "",
        head,
      }) satisfies Column
  );

const PROJECT_COLUMNS = columnsOf(PROJECT_HEADS, {
  Domains: { letters: 16 },
  Machine: { narrow: "fact", room: 8 },
  Project: { narrow: "name", room: 24 },
  State: { narrow: "state", letters: 7, room: 14 },
  "Visitors get": { room: 20 },
});

/** The list of projects before the hub has answered. */
export const ProjectsSkeleton = ({ state }: { state?: ProjectFilter }) => (
  <>
    <TabWords counted current={state ?? "all"} tabs={PROJECT_LIST_TABS} />
    <Toolbar>
      <SearchBox>Search projects</SearchBox>
    </Toolbar>
    <FlushTable label="Projects">
      <TableWords columns={PROJECT_COLUMNS} menu />
    </FlushTable>
  </>
);

const RELEASE_COLUMNS = columnsOf(RELEASE_HEADS, {
  "Asked by": { letters: 9, room: 11 },
  "Built from": { room: 18 },
  Project: { narrow: "name", room: 16 },
  State: { narrow: "state", letters: 7, room: 16 },
  When: { narrow: "fact", room: 7 },
});

const DOMAIN_COLUMNS = columnsOf(DOMAIN_HEADS, {
  Certificate: { narrow: "state", letters: 7, room: 18 },
  Domain: { narrow: "name", room: 17 },
  "Leads to": { narrow: "about", room: 9 },
  Machine: { letters: 7, narrow: "fact" },
});

const BACKUP_COLUMNS = columnsOf(BACKUP_HEADS, {
  "Last one that worked": { letters: 7, narrow: "fact" },
  Name: { narrow: "name", room: 18 },
  State: { letters: 7, narrow: "state", room: 28 },
});

const DATABASE_COLUMNS = columnsOf(DATABASE_HEADS, {
  Database: { narrow: "name", room: 14 },
  "Last backup": { letters: 7, room: 29 },
  Machine: { narrow: "fact", room: 8 },
  Projects: { room: 6 },
  State: { letters: 7, narrow: "state", room: 11 },
  Version: { narrow: "about", room: 10 },
});

/** The list of databases before the hub has answered. */
export const DatabasesSkeleton = () => (
  <>
    <Toolbar>
      <SearchBox>Search databases</SearchBox>
    </Toolbar>
    <FlushTable label="Databases">
      <TableWords columns={DATABASE_COLUMNS} />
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
      <TableWords columns={RELEASE_COLUMNS} />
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
      <TableWords columns={DOMAIN_COLUMNS} menu />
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
      <TableWords columns={BACKUP_COLUMNS} menu />
    </FlushTable>
  </>
);

const RowWords = () => (
  <div className={`${CARD} divide-line flex flex-col divide-y`}>
    {FEW.map((name, index) => (
      <span
        className="px-4 py-3 text-sm"
        key={name}
        style={fadeAt(index, FEW.length)}
      >
        <Word letters={name + 8} />
      </span>
    ))}
  </div>
);

const Facts = ({ labels }: { labels: readonly string[] }) => (
  <div className="flex flex-col gap-x-8 gap-y-3 text-sm @lg:flex-row @lg:flex-wrap @4xl:flex-col @4xl:flex-nowrap">
    {labels.map((label) => (
      <span className="flex items-center gap-2" key={label}>
        <span className="text-muted w-20 shrink-0 @lg:w-auto @4xl:w-20">
          {label}
        </span>
        <Word letters={12} />
      </span>
    ))}
  </div>
);

const PanelWords = ({
  className = "",
  title,
}: {
  className?: string;
  title: string;
}) => (
  <Frame title={title}>
    <div className={`${CARD} p-4 text-sm ${className}`}>
      <Word letters={28} />
    </div>
  </Frame>
);

const SET_TO = [
  "Repo and branch",
  "Deploys each push",
  "Port",
  "Checked at",
  "Domains",
  "HTTPS",
  "Folders it keeps",
];

const Settings = () => (
  <Frame title="Setup">
    <div className={`${CARD} divide-line flex flex-col divide-y`}>
      {SET_TO.map((label) => (
        <span
          className="flex flex-wrap items-baseline gap-x-4 gap-y-1 px-4 py-3 text-sm"
          key={label}
        >
          <span className="text-muted w-44 shrink-0">{label}</span>
          <span className="min-w-0 flex-[1_1_12rem]">
            <Word letters={14} />
          </span>
        </span>
      ))}
    </div>
  </Frame>
);

const TAB_WORDS = {
  data: () => (
    <Frame title="Folders it keeps">
      <RowWords />
    </Frame>
  ),
  logs: () => (
    <TabSection title="Logs">
      <EmptyCard>Reading what its container printed last.</EmptyCard>
    </TabSection>
  ),
  overview: () => (
    <ProjectBody
      facts={
        <Facts
          labels={["Runs on", "Repo", "Branch", "Checked at", "Domains"]}
        />
      }
    >
      <PanelWords className="min-h-36" title="What visitors get" />
    </ProjectBody>
  ),
  releases: () => (
    <Frame title="Releases">
      <RowWords />
    </Frame>
  ),
  settings: Settings,
} satisfies Record<ProjectTab, () => ReactNode>;

const DATABASE_WORDS = {
  backups: () => (
    <Frame title="Dumps">
      <RowWords />
    </Frame>
  ),
  overview: () => (
    <ProjectBody
      facts={<Facts labels={["Runs on", "Version", "Image", "Volume"]} />}
    >
      <PanelWords className="min-h-21" title="What runs" />
      <PanelWords className="min-h-28" title="Projects" />
    </ProjectBody>
  ),
  settings: () => (
    <>
      <PanelWords className="min-h-34" title="Update" />
      <PanelWords className="min-h-34" title="Remove this database" />
    </>
  ),
} satisfies Record<DatabaseTab, () => ReactNode>;

const TABS = PROJECT_TABS.map((key) => ({
  key,
  label: PROJECT_TAB_LABEL[key],
}));

const DATABASE_TAB_WORDS = DATABASE_TABS.map((key) => ({
  key,
  label: DATABASE_TAB_LABEL[key],
}));

interface PageWordsProps {
  children: ReactNode;
  head: ReactNode;
  tabs: ReactNode;
}

const PageWords = ({ children, head, tabs }: PageWordsProps) => (
  <>
    <div className="side:gap-3 flex flex-col gap-4">
      <div>
        {head}
        <p className="mt-2 text-sm leading-normal" inert>
          <Word letters={36} />
        </p>
      </div>
      <div className="[--page-y:0rem]" inert>
        {tabs}
      </div>
    </div>
    <div className="flex flex-col gap-6 pt-2" inert>
      {children}
    </div>
  </>
);

/** The name at the top of a project's or a database's page, which its address gives. */
export const NameWords = ({
  children,
  mark,
}: {
  children: string;
  /** Its mark, or the space it takes. */
  mark: ReactNode;
}) => (
  <p className="font-heading side:text-2xl flex items-start gap-3 text-lg wrap-anywhere">
    <span className="flex h-lh items-center">{mark}</span>
    {children}
  </p>
);

interface ProjectSkeletonProps {
  /** Its name, as words or as the heading itself. */
  head: ReactNode;
  tab: ProjectTab;
}

/** One project's page before the hub has answered: its name, its tabs, and the one it opens on. */
export const ProjectSkeleton = ({ head, tab }: ProjectSkeletonProps) => {
  const Content = TAB_WORDS[tab];

  return (
    <PageWords head={head} tabs={<TabWords current={tab} tabs={TABS} />}>
      <Content />
    </PageWords>
  );
};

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
    <PageWords
      head={
        <NameWords mark={<Skeleton className="size-5" />}>{name}</NameWords>
      }
      tabs={<TabWords current={tab} tabs={DATABASE_TAB_WORDS} />}
    >
      <Content />
    </PageWords>
  );
};

interface StepWords {
  below?: string;
  lines: readonly string[];
  picks?: number;
}

const DATABASE_FORM = [
  { lines: [], picks: 1 },
  { below: "h-6", lines: ["Name"], picks: 2 },
  { lines: [], picks: 1 },
] satisfies readonly StepWords[];

interface FormWordsProps {
  steps: readonly StepWords[];
  titles: readonly string[];
}

const FormWords = ({ steps, titles }: FormWordsProps) => (
  <ol className="flex max-w-(--measure) flex-col gap-8">
    {steps.map(({ below, lines, picks = 0 }, index) => (
      <Step key={titles[index]} number={index + 1} title={titles[index] ?? ""}>
        {FEW.slice(0, picks).map((pick) => (
          <span
            className="edge h-8 w-28 rounded-full [--fill:var(--surface)]"
            key={pick}
          />
        ))}
        {lines.length === 0 ? null : (
          <div className="flex flex-col gap-y-1">
            {lines.map((label) => (
              <LineOf key={label}>{label}</LineOf>
            ))}
          </div>
        )}
        {below === undefined ? null : <span className={below} />}
      </Step>
    ))}
  </ol>
);

const FACT_NAMES = ["Name", "Branch", "Port", "Checked at", "Machine"];

/** The form of a project before the hub has answered: one field for a new one, and all of it to change one. */
export const ProjectFormSkeleton = ({ isNew }: { isNew: boolean }) => (
  <div className="flex max-w-(--measure) flex-col gap-6">
    <LineOf>Repo</LineOf>
    {isNew ? null : (
      <>
        <LineOf tall>Domains, one on each line</LineOf>
        <div className={`${CARD} divide-line flex flex-col divide-y`}>
          {FACT_NAMES.map((name) => (
            <span
              className="text-muted flex min-h-13.25 items-center px-4 text-sm"
              key={name}
            >
              {name}
            </span>
          ))}
        </div>
      </>
    )}
  </div>
);

const BACKUP_SETUP_FORM = [
  {
    lines: ["Account ID", "Bucket", "Access key ID", "Secret access key"],
    picks: 1,
  },
  { below: "h-21", lines: [] },
  { below: "h-24", lines: [], picks: 1 },
] satisfies readonly StepWords[];

/** The form that sets backups up before the hub has answered. */
export const BackupSetupSkeleton = () => (
  <FormWords steps={BACKUP_SETUP_FORM} titles={BACKUP_SETUP_STEPS} />
);

/** The form that makes a database before the hub has answered. */
export const DatabaseFormSkeleton = () => (
  <FormWords steps={DATABASE_FORM} titles={DATABASE_FORM_STEPS} />
);

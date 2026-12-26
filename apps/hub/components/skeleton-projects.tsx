import { CARD, CardFoot, PANEL, PILL } from "@/components/frame";
import { FlushTable, Toolbar } from "@/components/list";
import {
  LineOf,
  SearchBox,
  Skeleton,
  TableWords,
  Word,
} from "@/components/skeleton-parts";
import type { Column } from "@/components/skeleton-parts";
import { SPEC_STEPS } from "@/lib/project-spec";
import { PROJECT_HEADS } from "@/lib/projects";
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
export const ProjectsSkeleton = () => (
  <>
    <Toolbar
      end={
        <span className={PILL}>
          <Word>New project</Word>
        </span>
      }
    >
      <SearchBox>Search projects</SearchBox>
    </Toolbar>
    <FlushTable label="Projects">
      <TableWords columns={PROJECT_COLUMNS} names={FEW} />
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

/** One project's page before the hub has answered. */
export const ProjectSkeleton = () => (
  <div className="@container flex flex-col gap-6">
    <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
      <span className="flex items-center gap-2">
        <Word>Runs on</Word>
        <Skeleton className="size-4" />
        <Word letters={7} />
      </span>
      <span className="flex items-center gap-2">
        <Word>Repo</Word>
        <Word letters={28} />
      </span>
      <span className="flex items-center gap-2">
        <Word>Checked at</Word>
        <Word letters={12} />
      </span>
    </div>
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
      <Head>Domains</Head>
      <div className={`${CARD} px-4 py-3 text-sm`}>
        <Word letters={18} />
      </div>
    </div>
    <div>
      <Head>Releases</Head>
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
    </div>
    <div>
      <Head>Secrets</Head>
      <div className={`${PANEL} p-4 text-sm`}>
        <Word letters={24} />
      </div>
    </div>
  </div>
);

const DOMAINS_LINE = "Domains, one on each line";
const DATA_LINE = "Folders in the container, one on each line, if any";

const FORM_LINES = [
  ["Name"],
  ["Repo", "Branch"],
  ["Port its container listens on", "Path that answers once it is up"],
  [DOMAINS_LINE],
  [DATA_LINE],
] as const;

/** The form that sets a project up before the hub has answered. */
export const ProjectFormSkeleton = () => (
  <div className="flex max-w-(--measure) flex-col gap-8">
    {SPEC_STEPS.map((title, index) => (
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
            {FORM_LINES[index]?.map((label) => (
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

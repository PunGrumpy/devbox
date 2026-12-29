import type { ReactNode } from "react";

import { DotfilesSkeleton } from "@/components/dotfiles-frame";
import { PANEL, Section } from "@/components/frame";
import { TAB_LINE, TAB_PILL } from "@/components/list";
import { SearchBox, Skeleton, Word } from "@/components/skeleton-parts";
import { TabContext } from "@/lib/files-tab";
import type { SetupsRoute } from "@/lib/route";
import { SETUP_TAB_LABEL, SETUP_TABS } from "@/lib/setups-tabs";
import type { SetupTab } from "@/lib/setups-tabs";
import { fadeAt } from "@/lib/skeleton";

/** The column of the pages about setups, a size container for all that is in it. */
export const SETUP_COLUMN =
  "@container mx-auto flex w-full max-w-256 flex-col gap-6 side:pt-2";

/** What a setup's page shows, with what stands beside it, which is over it on a phone. */
export const SETUP_GRID =
  "grid min-w-0 items-start gap-x-12 gap-y-8 @3xl:grid-cols-[minmax(0,1fr)_18.5rem]";

/** What stands beside, which comes first in the page and stays at the right of a wide one. */
export const SETUP_SIDE = "min-w-0 @3xl:col-start-2 @3xl:row-start-1";

export const SETUP_MAIN = "min-w-0 @3xl:col-start-1 @3xl:row-start-1";

/** The machines to choose from, four in a line where there is room for it. */
export const CHIPS = "grid grid-cols-2 gap-2 @2xl:grid-cols-4";

const MACHINES = [6, 7, 6, 5];
const THINGS = [9, 12, 7, 10, 8, 11];

const Head = () => (
  <header className="flex min-h-13 flex-wrap items-start gap-x-4 gap-y-3">
    <div className="min-w-0 flex-[1_1_12rem]">
      <span className="font-heading block text-lg">
        <Word letters={9} />
      </span>
      <span className="block text-sm">
        <Word letters={20} />
      </span>
    </div>
  </header>
);

const Tabs = ({ current }: { current: SetupTab }) => (
  <div className="-mx-(--page-x)">
    <div className={TAB_LINE}>
      {SETUP_TABS.map((key) => (
        <span
          className="inline-flex h-full shrink-0 items-center text-sm whitespace-nowrap"
          key={key}
        >
          <span
            className={`${TAB_PILL} ${key === current ? "bg-fg/8 text-fg" : "text-muted"}`}
          >
            {SETUP_TAB_LABEL[key]}
          </span>
        </span>
      ))}
    </div>
  </div>
);

const Rows = ({ names }: { names: readonly number[] }) => (
  <div
    className={`${PANEL} grid gap-px overflow-hidden [--fill:var(--line)] @2xl:grid-cols-2`}
  >
    {names.map((letters, index) => (
      <span
        className="bg-page flex min-h-11 items-center gap-2 px-3 text-sm"
        key={`${names.length - index} from the end`}
        style={fadeAt(index, names.length)}
      >
        <Skeleton className="size-4 rounded-full" />
        <Word letters={letters} />
      </span>
    ))}
  </div>
);

const Overview = () => (
  <div className={SETUP_GRID}>
    <div className={SETUP_SIDE}>
      <Section title="Machines">
        <div className="border-line divide-line divide-y border-y">
          {MACHINES.map((letters, index) => (
            <span
              className="flex min-h-14.25 flex-col justify-center text-sm"
              key={`${MACHINES.length - index} from the end`}
              style={fadeAt(index, MACHINES.length)}
            >
              <Word letters={letters} />
              <Word letters={12} />
            </span>
          ))}
        </div>
      </Section>
    </div>
    <div className={`${SETUP_MAIN} flex flex-col gap-6`}>
      <div className="flex flex-wrap items-center gap-3">
        <SearchBox>Find in this setup</SearchBox>
        <span className="edge h-9 w-88 max-w-full rounded-full" />
      </div>
      <Section title="Agent accounts">
        <Rows names={THINGS} />
      </Section>
    </div>
  </div>
);

const Panel = () => (
  <div className={`${PANEL} flex flex-col gap-3 p-4 text-sm`}>
    <Word letters={12} />
    <Word letters={24} />
    <Word letters={18} />
  </div>
);

const Form = () => (
  <>
    <h1 className="font-heading text-lg">New setup</h1>
    <div className={SETUP_GRID}>
      <div className={`${SETUP_MAIN} flex flex-col gap-6`}>
        <Section title="Which machines share it">
          <div className={CHIPS}>
            {MACHINES.map((letters, index) => (
              <span
                className={`${PANEL} flex min-h-14.5 items-center px-3 text-sm`}
                key={`${MACHINES.length - index} from the end`}
              >
                <Word letters={letters} />
              </span>
            ))}
          </div>
        </Section>
      </div>
      <div className={SETUP_SIDE}>
        <Panel />
      </div>
    </div>
  </>
);

const Walk = () => (
  <>
    <Head />
    <div className={SETUP_GRID}>
      <div className={SETUP_MAIN}>
        <Panel />
      </div>
    </div>
  </>
);

interface UnderProps {
  children: ReactNode;
  current: SetupTab;
}

const Under = ({ children, current }: UnderProps) => (
  <>
    <Head />
    <Tabs current={current} />
    {children}
  </>
);

const Files = ({ set }: { set: string }) => (
  <Under current="files">
    <TabContext value={{ id: set, machines: [], name: "" }}>
      <DotfilesSkeleton />
    </TabContext>
  </Under>
);

const partOf = (route: SetupsRoute) => {
  switch (route.kind) {
    case "dotfiles": {
      return route.set === undefined ? (
        <Under current="overview">
          <Overview />
        </Under>
      ) : (
        <Files set={route.set} />
      );
    }

    case "setup": {
      if (route.part === "sign-in") {
        return <Walk />;
      }

      return route.part === "changes" ? (
        <Under current="changes">
          <Rows names={THINGS.slice(0, 4)} />
        </Under>
      ) : (
        <Under current="overview">
          <Overview />
        </Under>
      );
    }

    case "setup-form": {
      return <Form />;
    }

    case "setups": {
      return (
        <Under current="overview">
          <Overview />
        </Under>
      );
    }

    default: {
      return route satisfies never;
    }
  }
};

const APART: ReadonlySet<string | undefined> = new Set(["devbox", "new"]);

/** The page about setups before its own code is here, or before the hub said what it keeps. */
export const SetupsSkeleton = ({ route }: { route: SetupsRoute }) =>
  route.kind === "dotfiles" &&
  (route.part !== undefined || APART.has(route.set)) ? (
    <DotfilesSkeleton part={route.part} />
  ) : (
    <div className={SETUP_COLUMN}>{partOf(route)}</div>
  );

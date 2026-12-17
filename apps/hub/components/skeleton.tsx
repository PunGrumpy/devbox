"use client";

import { useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { PANEL } from "@/components/frame";
import { MenuIcon } from "@/components/icons";
import { Brand } from "@/components/sidebar";
import { waiting } from "@/lib/machines";
import { MACHINE_TABS, router } from "@/lib/route";
import type { Route } from "@/lib/route";

const Skeleton = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={`skeleton ${className}`} />
);

const PAGES = [
  ["home", "w-12"],
  ["machines", "w-18"],
  ["agents", "w-14"],
  ["activity", "w-14"],
] as const;

const HUB = ["w-8", "w-16"];

const NavRow = ({ width }: { width: string }) => (
  <span className="flex h-8 items-center gap-2.5 px-2.5">
    <Skeleton className="size-4.5 rounded-md" />
    <Skeleton className={`h-3.5 ${width}`} />
  </span>
);

const Side = () => (
  <aside className="max-side:hidden sticky top-0 flex h-dvh flex-col pt-2">
    <div className="flex h-14 shrink-0 items-center px-4">
      <Brand />
    </div>
    <div className="px-3 pt-0.5">
      <Skeleton className="rounded-search h-8" />
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-3 pt-2.5 pb-4">
      <div className="flex flex-col gap-1">
        {PAGES.map(([page, width]) => (
          <NavRow key={page} width={width} />
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <Skeleton className="mx-2.5 mb-1 h-3 w-8" />
        {HUB.map((width) => (
          <NavRow key={width} width={width} />
        ))}
      </div>
    </div>
    <div className="border-rule-half flex h-14 shrink-0 items-center border-t px-2">
      <span className="flex w-full items-center gap-2.5 py-1.5 pr-2.5 pl-1.5">
        <Skeleton className="size-7 shrink-0 rounded-full" />
        <span className="flex flex-col gap-1.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3 w-20" />
        </span>
      </span>
    </div>
  </aside>
);

interface BlockProps extends PropsWithChildren {
  className?: string;
  title: string;
}

const Block = ({ children, className = "", title }: BlockProps) => (
  <div className="bg-wash border-rule-half rounded-frame @container flex min-w-0 flex-col border-[0.5px] px-1.25 pb-1.25">
    <span className="flex min-h-10.75 items-center gap-2 py-1.5 pr-2 pl-3.25">
      <Skeleton className="size-3.75 rounded-sm" />
      <Skeleton className={`h-3.5 ${title}`} />
    </span>
    <div className={`${PANEL} ${className}`}>{children}</div>
  </div>
);

const STATS = ["w-16", "w-24", "w-28", "w-20"];

const TILES = [
  ["first", "w-16"],
  ["second", "w-20"],
  ["third", "w-14"],
  ["fourth", "w-24"],
  ["fifth", "w-18"],
  ["sixth", "w-16"],
] as const;

const METERS = ["cpu", "memory", "disk"];

const Home = () => (
  <div className="@container flex flex-col gap-4">
    <div className="mb-1 flex flex-col gap-2">
      <Skeleton className="h-7 w-40" />
      <Skeleton className="h-4 w-44" />
    </div>
    <div className="grid gap-3 @xl:grid-cols-2 @4xl:grid-cols-3">
      {TILES.map(([tile, width]) => (
        <span
          className="edge rounded-panel flex h-51.75 min-w-0 flex-col p-4"
          key={tile}
        >
          <span className="flex items-center justify-between">
            <Skeleton className={`h-4 ${width}`} />
            <Skeleton className="h-3.5 w-18" />
          </span>
          <Skeleton className="mt-4 h-3.5 w-44 max-w-full" />
          <span className="mt-auto grid grid-cols-3 gap-4">
            {METERS.map((meter) => (
              <Skeleton className="h-9" key={meter} />
            ))}
          </span>
          <Skeleton className="mt-4 h-4 w-44 max-w-full" />
        </span>
      ))}
    </div>
  </div>
);

const ROWS = ["w-28", "w-20", "w-32", "w-16", "w-24"];

const COLUMNS = [
  ["state", "w-16"],
  ["platform", "w-12"],
  ["history", "w-36"],
  ["cpu", "w-12"],
  ["memory", "w-16"],
] as const;

const LIST_TABS = ["all", "online", "offline", "look"];

const Tabs = ({ tabs }: { tabs: readonly string[] }) => (
  <div className="border-rule-half -mx-(--page-x) flex h-11 items-center gap-1 border-b px-[calc(var(--page-x)-0.625rem)] first:-mt-(--page-y)">
    {tabs.map((tab) => (
      <span className="flex h-7.5 items-center gap-1.75 px-2.5" key={tab}>
        <Skeleton className="size-4 rounded-md" />
        <Skeleton className="h-3.5 w-14" />
      </span>
    ))}
  </div>
);

const List = () => (
  <>
    <Tabs tabs={LIST_TABS} />
    <div className="flex items-center gap-2">
      <Skeleton className="h-8 w-65 max-w-full rounded-full" />
      <Skeleton className="h-8 w-21 rounded-full" />
    </div>
    <div className="bg-wash border-rule-half rounded-frame border-[0.5px]">
      <div className="h-9.5" />
      {ROWS.map((name) => (
        <span
          className="border-rule-half flex h-14 items-center gap-6 border-t px-4"
          key={name}
        >
          <Skeleton className={`h-3.5 ${name}`} />
          {COLUMNS.map(([column, width]) => (
            <Skeleton
              className={`max-side:hidden h-3.5 ${width}`}
              key={column}
            />
          ))}
        </span>
      ))}
    </div>
  </>
);

const CHIPS = [
  ["cloud", "w-28"],
  ["system", "w-30"],
  ["here", "w-24"],
] as const;

const Machine = () => (
  <>
    <div className="flex flex-col gap-3">
      <div className="@container flex flex-wrap items-center gap-x-3 gap-y-2.5">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-6 w-28 rounded-full" />
        <span className="flex flex-wrap gap-2 @2xl:ml-auto">
          {CHIPS.map(([chip, width]) => (
            <Skeleton className={`h-6.5 rounded-full ${width}`} key={chip} />
          ))}
        </span>
      </div>
      <Tabs tabs={MACHINE_TABS} />
    </div>
    <div className="-mx-(--page-x) -mt-4 grid min-[68.75rem]:grid-cols-[minmax(0,1fr)_19.75rem]">
      <div className="flex min-w-0 flex-col gap-2.5 px-(--page-x) pt-4 pb-5">
        <Block className="h-38" title="w-24" />
        <Block className="h-34" title="w-18" />
      </div>
      <div className="border-rule-half flex flex-col gap-3 max-[68.75rem]:mx-(--page-x) max-[68.75rem]:border-t max-[68.75rem]:pt-5 min-[68.75rem]:border-l min-[68.75rem]:px-5 min-[68.75rem]:pt-5">
        <Skeleton className="h-3.5 w-14" />
        {STATS.map((width) => (
          <span className="flex items-center gap-3" key={width}>
            <Skeleton className="size-4 rounded-full" />
            <span className="flex flex-col gap-1.5">
              <Skeleton className="h-3.5 w-14" />
              <Skeleton className={`h-3 ${width}`} />
            </span>
          </span>
        ))}
      </div>
    </div>
  </>
);

const Content = ({ route }: { route: Route }) => {
  if (route.kind === "overview") {
    return <Home />;
  }

  if (route.kind === "machine") {
    return <Machine />;
  }

  if (
    route.kind === "machines" ||
    route.kind === "agents" ||
    route.kind === "activity"
  ) {
    return <List />;
  }

  return <Block className="h-40" title="w-20" />;
};

/**
 * The page while the hub has not answered once, laid out as the page that comes: the sidebar with
 * its brand, search, pages and the foot, the bar over the page, and grey blocks the size of what
 * the address shows, Home's tiles, a list under its tabs, or a machine under its name and tabs.
 * A screen reader hears one sentence instead.
 */
export const HubSkeleton = () => {
  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    router.getServerRoute
  );

  return (
    <div
      aria-busy="true"
      className="side:grid side:grid-cols-[14rem_minmax(0,1fr)] min-h-dvh"
    >
      <output className="sr-only">{waiting(false)}</output>
      <Side />
      <span
        aria-hidden="true"
        className="side:hidden text-muted fixed top-3 left-2 z-50 flex size-8 items-center justify-center"
      >
        <MenuIcon />
      </span>
      <main className="edge side:rounded-panel side:m-2 side:ml-0 max-side:min-h-dvh max-side:border-0 min-w-0">
        <div className="border-rule-half side:pr-4 side:pl-5 flex h-14 items-center gap-2 border-b pr-4 pl-12">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="max-side:hidden ml-auto size-7.5 rounded-full" />
          <Skeleton className="max-side:ml-auto side:w-36 h-8 w-20 rounded-full" />
        </div>
        <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 mx-auto flex w-full max-w-[76.25rem] flex-col gap-4 px-(--page-x) pt-(--page-y) pb-5 [--page-x:1.25rem] [--page-y:1.25rem]">
          <Content route={route} />
        </div>
      </main>
    </div>
  );
};

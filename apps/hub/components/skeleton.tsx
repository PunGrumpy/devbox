"use client";

import { useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { PANEL, SHEET } from "@/components/frame";
import { MenuIcon } from "@/components/icons";
import { Wordmark } from "@/components/sidebar";
import { waiting } from "@/lib/machines";
import { MACHINE_TABS, router } from "@/lib/route";
import type { Route } from "@/lib/route";

const Skeleton = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={`skeleton ${className}`} />
);

const PAGES = [
  ["home", "w-12"],
  ["machines", "w-18"],
  ["topology", "w-16"],
  ["agents", "w-14"],
  ["activity", "w-14"],
] as const;

const HUB = ["w-8", "w-16"];

const NavRow = ({ width }: { width: string }) => (
  <span className="flex h-8 items-center gap-3 px-3">
    <Skeleton className="rounded-chip size-4.5" />
    <Skeleton className={`h-3.5 ${width}`} />
  </span>
);

const Side = () => (
  <aside className="max-side:hidden sticky top-0 flex h-dvh flex-col">
    <div className="flex h-14 shrink-0 items-center px-4">
      <Wordmark />
    </div>
    <div className="px-3 pt-1">
      <Skeleton className="rounded-panel h-8" />
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-3 pt-3 pb-4">
      <div className="flex flex-col gap-1">
        {PAGES.map(([page, width]) => (
          <NavRow key={page} width={width} />
        ))}
      </div>
      <div className="flex flex-col gap-1">
        <Skeleton className="mx-3 mb-1 h-3 w-8" />
        {HUB.map((width) => (
          <NavRow key={width} width={width} />
        ))}
      </div>
    </div>
    <div className="border-line flex h-14 shrink-0 items-center border-t px-2">
      <span className="flex w-full items-center gap-3 py-2 pr-3 pl-2">
        <Skeleton className="size-7 shrink-0 rounded-full" />
        <span className="flex flex-col gap-2">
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
  <div className="bg-fg/4 border-line rounded-frame @container flex min-w-0 flex-col border-[0.5px] px-1 pb-1">
    <span className="flex min-h-10.75 items-center gap-2 py-2 pr-2 pl-3">
      <Skeleton className="rounded-chip size-3.75" />
      <Skeleton className={`h-3.5 ${title}`} />
    </span>
    <div className={`${PANEL} ${className}`}>{children}</div>
  </div>
);

const FACTS = ["address", "name", "devbox", "hub"] as const;

const READINGS = ["cpu", "memory", "disk", "load", "network", "latency"];

const CARDS = [
  ["first", "w-16"],
  ["second", "w-20"],
  ["third", "w-14"],
  ["fourth", "w-24"],
  ["fifth", "w-18"],
  ["sixth", "w-16"],
] as const;

const Line = ({ className }: { className: string }) => (
  <span className="flex h-5.25 items-center">
    <Skeleton className={`h-3.5 max-w-full ${className}`} />
  </span>
);

const Home = () => (
  <div className="@container flex flex-col gap-4">
    <div className="mb-1 flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
      <span className="flex h-9 items-center">
        <Skeleton className="h-7 w-48" />
      </span>
      <Skeleton className="h-9 w-68 max-w-full rounded-full" />
    </div>
    <div className="grid gap-3 @2xl:grid-cols-2 @5xl:grid-cols-3">
      {CARDS.map(([card, width]) => (
        <span
          className="bg-surface border-line rounded-frame flex min-w-0 flex-col gap-4 border p-4"
          key={card}
        >
          <span className="flex items-center gap-3">
            <Skeleton className="size-9 shrink-0 rounded-(--radius-icon)" />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="flex h-5.25 items-center justify-between gap-3">
                <Skeleton className={`h-4 ${width}`} />
                <Skeleton className="h-3.5 w-16" />
              </span>
              <Line className="w-40" />
            </span>
          </span>
          <span className="flex h-10.5 flex-col">
            <Line className="w-48" />
          </span>
          <span className="border-line flex gap-4 border-t pt-3">
            {READINGS.slice(0, 3).map((reading) => (
              <span className="flex flex-1 flex-col gap-2" key={reading}>
                <span className="flex h-4.5 items-center">
                  <Skeleton className="h-3 w-full" />
                </span>
                <Skeleton className="h-1 rounded-full" />
              </span>
            ))}
          </span>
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
  <div className="border-line side:px-3 -mx-(--page-x) flex h-12.25 items-center gap-1 overflow-hidden border-b px-1 first:-mt-(--page-y)">
    {tabs.map((tab) => (
      <span className="flex h-8 shrink-0 items-center px-3" key={tab}>
        <Skeleton className="h-3.5 w-14" />
      </span>
    ))}
  </div>
);

const List = () => (
  <>
    <Tabs tabs={LIST_TABS} />
    <div className="-my-1 flex min-h-8 items-center gap-2">
      <Skeleton className="h-8 w-65 max-w-full rounded-full" />
      <Skeleton className="h-8 w-21 rounded-full" />
    </div>
    <div className="-mx-(--page-x)">
      <div className="border-line h-10.25 border-b" />
      {ROWS.map((name) => (
        <span
          className="border-line flex h-13 items-center gap-6 border-b px-(--page-x) last:border-b-0"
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

const Machine = () => (
  <>
    <div className="side:gap-3 flex flex-col gap-4">
      <div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
          <span className="side:h-9 flex h-7 items-center">
            <Skeleton className="side:h-7 h-6 w-40" />
          </span>
          <Skeleton className="h-6 w-28 rounded-full" />
        </div>
        <span className="mt-2 block">
          <Line className="w-64" />
        </span>
      </div>
      <Tabs tabs={MACHINE_TABS} />
    </div>
    <div className="@container">
      <div className="grid gap-12 pt-2 @5xl:grid-cols-[minmax(0,1fr)_16rem]">
        <div className="flex min-w-0 flex-col gap-12">
          <Line className="w-36" />
          <div className="flex flex-col gap-2">
            <span className="flex h-8 items-center justify-between">
              <Skeleton className="h-3.5 w-12" />
              <Skeleton className="h-6 w-32 rounded-full" />
            </span>
            <div className="border-line rounded-panel border">
              <div className="border-line grid grid-cols-3 border-b @3xl:grid-cols-6">
                {READINGS.map((reading) => (
                  <span className="flex flex-col gap-2 px-4 py-4" key={reading}>
                    <Skeleton className="h-3.5 w-14" />
                    <Skeleton className="h-5 w-12" />
                  </span>
                ))}
              </div>
              <div className="h-78 p-4">
                <Skeleton className="h-3.5 w-44 max-w-full" />
              </div>
            </div>
          </div>
        </div>
        <div className="flex flex-col gap-4 pt-12">
          {FACTS.map((fact) => (
            <span className="flex flex-col gap-2" key={fact}>
              <Skeleton className="h-3.5 w-16" />
              <Skeleton className="h-3.5 w-32" />
            </span>
          ))}
        </div>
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

  if (route.kind === "topology") {
    return <Block className="h-120" title="w-20" />;
  }

  return <Block className="h-40" title="w-20" />;
};

/**
 * The page while the hub has not answered once, laid out as the page that comes: the sidebar with
 * its brand, search, pages and the foot, the bar over the page, and grey blocks the size of what
 * the address shows, Home's cards, a list under its tabs, or a machine under its name and tabs.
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
      <main className={SHEET}>
        <div className="border-line side:pr-4 side:pl-4 flex h-14 items-center gap-2 border-b pr-4 pl-12">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="max-side:hidden ml-auto size-7.5 rounded-full" />
          <Skeleton className="max-side:ml-auto side:w-36 h-8 w-20 rounded-full" />
        </div>
        <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 mx-auto flex w-full max-w-[76.25rem] flex-col gap-4 px-(--page-x) pt-(--page-y) pb-4 [--page-x:1rem] [--page-y:1rem]">
          <Content route={route} />
        </div>
      </main>
    </div>
  );
};

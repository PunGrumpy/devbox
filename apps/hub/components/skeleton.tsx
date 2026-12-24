"use client";

import { useSyncExternalStore } from "react";

import { Opener, PANEL, SHEET } from "@/components/frame";
import { MenuIcon } from "@/components/icons";
import { INTEGRATION_GROUPS } from "@/lib/integrations";
import { waiting } from "@/lib/machines";
import { MACHINE_TABS, router } from "@/lib/route";
import type { MachineTab, Route } from "@/lib/route";
import { sidePreference } from "@/lib/view";

const Skeleton = ({ className = "" }: { className?: string }) => (
  <span aria-hidden="true" className={`skeleton ${className}`} />
);

const PAGES = [
  ["home", "w-12"],
  ["agents", "w-14"],
  ["activity", "w-14"],
] as const;

const GROUPS = [
  ["machines", ["w-20", "w-16"]],
  ["integrations", ["w-24"]],
] as const;

const NavRow = ({ width }: { width: string }) => (
  <span className="flex h-7 items-center gap-2 px-2">
    <Skeleton className="rounded-chip size-3.5" />
    <Skeleton className={`h-3 ${width}`} />
  </span>
);

const Side = () => (
  <aside className="side max-side:hidden transition-none">
    <div className="mt-2 flex h-11 shrink-0 items-center gap-2 px-4">
      <Skeleton className="size-5 shrink-0 rounded-full" />
      <Skeleton className="h-3 w-20" />
    </div>
    <div className="flex min-h-0 flex-1 flex-col gap-4 px-3 pt-2 pb-4">
      <div className="flex flex-col gap-px">
        {PAGES.map(([page, width]) => (
          <NavRow key={page} width={width} />
        ))}
      </div>
      {GROUPS.map(([group, widths]) => (
        <div className="flex flex-col gap-px" key={group}>
          <span className="flex h-7 items-center px-2">
            <Skeleton className="h-3 w-16" />
          </span>
          {widths.map((width) => (
            <NavRow key={width} width={width} />
          ))}
        </div>
      ))}
    </div>
  </aside>
);

const FACTS = ["address", "name", "devbox", "hub"] as const;

const READINGS = ["cpu", "memory", "disk", "load", "network", "latency"];

const FIGURES = ["machines", "agents", "memory", "disk"] as const;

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
  <div className="@container flex flex-col gap-6">
    <div className="grid grid-cols-2 gap-2 @3xl:grid-cols-4">
      {FIGURES.map((figure) => (
        <span
          className={`${PANEL} flex h-28.5 flex-col gap-3 p-4`}
          key={figure}
        >
          <Skeleton className="h-3 w-16" />
          <Skeleton className="h-5 w-24 max-w-full" />
          <Skeleton className="h-1 rounded-full" />
          <Skeleton className="h-3 w-20" />
        </span>
      ))}
    </div>
    <div className="flex flex-col">
      <Skeleton className="rounded-panel mb-1 h-8" />
      {CARDS.map(([card, width]) => (
        <span
          className="grid items-center gap-x-6 gap-y-2 px-3 py-3 @4xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)_auto]"
          key={card}
        >
          <span className="flex items-center gap-3">
            <Skeleton className="size-5 shrink-0 rounded-(--radius-icon)" />
            <span className="flex min-w-0 flex-col">
              <span className="flex h-5.25 items-center">
                <Skeleton className={`h-4 ${width}`} />
              </span>
              <span className="flex h-4.5 items-center">
                <Skeleton className="h-3 w-40" />
              </span>
            </span>
          </span>
          <Line className="w-48" />
          <Skeleton className="h-3.5 w-56 max-w-full" />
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

const List = ({ sorts }: { sorts: boolean }) => (
  <>
    <Tabs tabs={LIST_TABS} />
    <div className="-my-1 flex min-h-8 items-center gap-2">
      <Skeleton className="h-8 w-65 max-w-full rounded-full" />
      {sorts ? <Skeleton className="h-8 w-23.5 rounded-full" /> : null}
    </div>
    <div className="-mx-(--page-x)">
      <div className="border-line h-10.5 border-y" />
      {ROWS.map((name) => (
        <span className="flex h-13 items-center gap-6 px-(--page-x)" key={name}>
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

const Overview = () => (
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
);

const TABLES = new Set<MachineTab>(["network", "processes", "services"]);

const Tab = ({ tab }: { tab: MachineTab }) => (
  <div className="flex flex-col gap-3 pt-2">
    <Opener />
    <span className="flex h-8 items-center">
      <Skeleton className="h-3.5 w-36" />
    </span>
    {tab === "services" ? (
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Skeleton className="h-8.5 w-94 max-w-full rounded-full" />
        <Skeleton className="max-side:w-full h-8 w-96 rounded-full" />
      </div>
    ) : null}
    <div className={`${PANEL} divide-line flex flex-col divide-y`}>
      {TABLES.has(tab) ? <span className="h-9.5" /> : null}
      {(TABLES.has(tab) ? ROWS : ["w-28"]).map((name) => (
        <span className="flex h-14 items-center gap-3 px-4" key={name}>
          <Skeleton className="size-7 shrink-0" />
          <Skeleton className={`h-3.5 ${name}`} />
        </span>
      ))}
    </div>
  </div>
);

const Machine = ({ tab }: { tab: MachineTab }) => (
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
    {tab === "overview" ? <Overview /> : <Tab tab={tab} />}
  </>
);

const Named = ({ className }: { className: string }) => (
  <span className={`flex items-center gap-3 ${className}`}>
    <Skeleton className="size-9 shrink-0" />
    <span className="flex min-w-0 flex-1 flex-col">
      <Line className="w-24" />
      <Line className="w-64" />
    </span>
    <Skeleton className="h-8 w-20 shrink-0 rounded-full" />
  </span>
);

const COLUMN = "mx-auto flex w-full max-w-(--measure) flex-col";

const Integration = () => (
  <div className={`${COLUMN} gap-6 pt-8`}>
    <Named className="h-12 max-sm:h-17" />
    <span className={`${PANEL} h-34`} />
  </div>
);

const Integrations = () => (
  <div className={`${COLUMN} gap-8 pt-8`}>
    <span className="flex h-12 flex-col gap-2 max-sm:h-17">
      <Skeleton className="h-6 w-28" />
      <Skeleton className="h-3.5 w-80 max-w-full" />
    </span>
    {INTEGRATION_GROUPS.map(({ ids, title }) => (
      <div className="flex flex-col gap-2" key={title}>
        <span className="flex h-5 items-center">
          <Skeleton className="h-3.5 w-20" />
        </span>
        <div className={`${PANEL} divide-line flex flex-col divide-y`}>
          {ids.map((id) => (
            <Named className="h-18.25 px-4 max-sm:h-28.25" key={id} />
          ))}
        </div>
      </div>
    ))}
  </div>
);

const BANKS = ["above", "below"];

const PEERS = ["first", "second", "third", "fourth"];

const Topology = () => (
  <div className="@container">
    <span className="mb-6 flex items-center justify-between gap-3 @max-xl:mb-12">
      <Skeleton className="h-6 w-36" />
      <Skeleton className="h-8 w-65 max-w-1/2 rounded-full" />
    </span>
    <div className="topology-switch">
      <span className={`${PANEL} topology-hub h-19 @max-xl:h-27`} />
      {BANKS.map((bank) => (
        <span className="topology-bank" key={bank}>
          {PEERS.map((peer) => (
            <span className="topology-tile" key={peer}>
              <span className={`${PANEL} block h-44.5 @max-xl:h-34`} />
            </span>
          ))}
        </span>
      ))}
    </div>
  </div>
);

const Content = ({ route }: { route: Route }) => {
  if (route.kind === "overview") {
    return <Home />;
  }

  if (route.kind === "machine") {
    return <Machine tab={route.tab} />;
  }

  if (
    route.kind === "machines" ||
    route.kind === "agents" ||
    route.kind === "activity"
  ) {
    return <List sorts={route.kind === "machines"} />;
  }

  if (route.kind === "topology") {
    return <Topology />;
  }

  return route.integration === undefined ? <Integrations /> : <Integration />;
};

const getServerSide = () => null;

/**
 * The page while the hub has not answered once, laid out as the page that comes: the sidebar with
 * its brand, search, pages and the foot, the bar over the page, and grey blocks the size of what
 * the address shows: Home's figures and machines, a list under its tabs, a machine's tab under its
 * name, the integrations in their column, or the map's tiles.
 * A screen reader hears one sentence instead. The HTML from the server names no side, and stays
 * unpainted on a wide window until the line of script in the layout has read the saved one.
 */
export const HubSkeleton = () => {
  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    router.getServerRoute
  );

  const side = useSyncExternalStore(
    sidePreference.subscribe,
    sidePreference.get,
    getServerSide
  );

  return (
    <div
      aria-busy="true"
      className="shell min-h-dvh transition-none"
      data-side={side ?? undefined}
      suppressHydrationWarning
    >
      <output className="sr-only">{waiting(false)}</output>
      <Side />
      <span
        aria-hidden="true"
        className="side:hidden text-muted fixed top-3 left-2 z-50 flex size-8 items-center justify-center"
      >
        <MenuIcon />
      </span>
      <main className={`${SHEET} transition-none`}>
        <div className="border-line side:h-11 side:pr-2 side:pl-4 flex h-14 items-center gap-2 border-b pr-4 pl-12">
          <Skeleton className="h-3.5 w-36" />
          <Skeleton className="max-side:hidden ml-auto size-7.5 rounded-full" />
          <Skeleton className="max-side:ml-auto side:w-36 h-8 w-20 rounded-full" />
        </div>
        <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 flex w-full flex-col gap-4 px-(--page-x) pt-(--page-y) pb-4 [--page-x:1rem] [--page-y:1rem]">
          <Content route={route} />
        </div>
      </main>
    </div>
  );
};

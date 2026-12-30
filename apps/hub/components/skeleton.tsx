"use client";

import { useEffect, useSyncExternalStore } from "react";

import { Bones } from "@/components/bones";
import { factoryPart } from "@/components/factory-part";
import { SHEET } from "@/components/frame";
import { useChords, useEarlyKey } from "@/components/go-keys";
import {
  HubLogo,
  MenuIcon,
  Outline,
  SearchIcon,
  SidebarIcon,
} from "@/components/icons";
import { SIDE_ROW, SIDE_TITLE } from "@/components/sidebar";
import { SearchBox, Word } from "@/components/skeleton-parts";
import { FIND_LABEL, MapBar } from "@/components/topology-frame";
import { useListed } from "@/components/use-listed";
import { loadTopology } from "@/components/use-topology-page";
import { waiting } from "@/lib/machines";
import { areasFor, currentOf, navLevelOf, SETTINGS_GROUPS } from "@/lib/nav";
import type { Area } from "@/lib/nav";
import { isThing, placesOf } from "@/lib/places";
import type { Places } from "@/lib/places";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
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

const SidePlaces = ({
  shown: { current, from, name, places },
}: {
  shown: Places;
}) => (
  <>
    <SideRow current={false} icon="back" {...from} />
    <div>
      <span className={SIDE_TITLE}>
        <span className="truncate">{name}</span>
      </span>
      <div className="flex flex-col gap-px">
        {places.map(({ icon, key, label, to }) => (
          <SideRow
            current={key === current}
            icon={icon}
            key={key}
            label={label}
            to={to}
          />
        ))}
      </div>
    </div>
  </>
);

const SideRows = ({ route }: SideProps) => {
  const isIn = useListed(route ?? router.getServerRoute());

  if (route !== null && isThing(route)) {
    return <SidePlaces shown={placesOf(route)} />;
  }

  const inSettings = route?.kind === "settings";

  return (
    <>
      {inSettings ? <SideBack /> : null}
      {(inSettings ? SETTINGS_GROUPS : areasFor(null, isIn)).map(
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
                  to={to}
                />
              ))}
            </div>
          </div>
        )
      )}
    </>
  );
};

const Side = ({ route }: SideProps) => (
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
      <SideRows route={route} />
    </div>
  </aside>
);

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

const EARLY: Partial<Record<Route["kind"], () => Promise<void>>> = {
  agents: factoryPart.ask,
  topology: loadTopology,
};

const getServerSide = () => null;
const getServerRoute = () => null;

/**
 * The page while the hub has not answered once: the menu, which it knows without the hub, and the
 * blocks of the page at the address. A screen reader hears one sentence instead.
 *
 * The HTML from the server is made before the browser says which address is open. A line of script in
 * the layout puts that page's blocks in before any other code is here, and leaves a wide window
 * unpainted until it has read the saved sidebar.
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

  useEffect(() => {
    if (route !== null) {
      void EARLY[route.kind]?.();
    }
  }, [route]);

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
      <main className={`${SHEET} transition-none`} inert>
        <Bones />
      </main>
    </div>
  );
};

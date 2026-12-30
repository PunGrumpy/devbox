"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { ReactNode, RefObject } from "react";

import { useFades } from "@/components/use-fades";
import { isByKey } from "@/lib/by-key";
import { navLevelOf } from "@/lib/nav";
import type { NavLevel } from "@/lib/nav";
import type { Route } from "@/lib/route";

const LEVELS = ["areas", "places", "settings"] as const satisfies NavLevel[];

interface Last {
  readonly at: Readonly<Partial<Record<NavLevel, Route>>>;
  readonly isStill: boolean;
  readonly level: NavLevel;
}

const useLast = (route: Route) => {
  const level = navLevelOf(route);

  const [last, setLast] = useState<Last>({
    level,
    at: { [level]: route },
    isStill: true,
  });

  const isAcross = last.level !== level;

  if (isAcross || last.at[level] !== route) {
    setLast({
      level,
      at: { ...last.at, [level]: route },
      isStill: isAcross ? isByKey() : last.isStill,
    });
  }

  return last;
};

const useFocusAcross = (
  lists: RefObject<HTMLDivElement | null>,
  level: NavLevel
) => {
  const cameFrom = useRef<HTMLElement | null>(null);

  useLayoutEffect(() => {
    const focused =
      lists.current?.querySelector<HTMLElement>("[inert] :focus") ?? null;

    const list = lists.current?.querySelector(`[data-level="${level}"]`);

    if (focused === null) {
      return;
    }

    if (level === "settings") {
      cameFrom.current = focused;
      list?.querySelector("a")?.focus();
    } else {
      const from = cameFrom.current;

      (from !== null && list?.contains(from) === true
        ? from
        : list?.querySelector<HTMLElement>("[aria-current]")
      )?.focus();
    }
  }, [level, lists]);
};

interface ListProps {
  children: ReactNode;
  isShown: boolean;
  level: NavLevel;
}

const List = ({ children, isShown, level }: ListProps) => {
  const box = useRef<HTMLDivElement>(null);
  const onScroll = useFades(box);

  return (
    <div
      className="side-list scroll-fade-y [scrollbar-width:none] overflow-y-auto overscroll-contain px-3 pt-2 pb-3"
      data-level={level}
      inert={!isShown}
      onScroll={onScroll}
      ref={box}
    >
      {children}
    </div>
  );
};

interface SideListsProps {
  children: (route: Route, level: NavLevel) => ReactNode;
  route: Route;
}

/**
 * The sidebar's list for the page that shows. Settings has one of its own in the same place, and so
 * has a machine, a project or a database, of its places. Going from one list to another crosses the
 * two, which a person can turn round halfway. Each keeps where it was scrolled to, and the one that
 * goes keeps the row that was pressed or open as the current one. Where a row of the old one had
 * focus, the new one's takes it.
 */
export const SideLists = ({ children, route }: SideListsProps) => {
  const lists = useRef<HTMLDivElement>(null);
  const { at, isStill, level } = useLast(route);

  useFocusAcross(lists, level);

  return (
    <div
      className="side-lists min-h-0 flex-1"
      data-still={isStill ? "" : undefined}
      ref={lists}
    >
      {LEVELS.map((each) => {
        const shown = each === "areas" ? route : at[each];

        return (
          <List isShown={level === each} key={each} level={each}>
            {shown === undefined ? null : children(shown, each)}
          </List>
        );
      })}
    </div>
  );
};

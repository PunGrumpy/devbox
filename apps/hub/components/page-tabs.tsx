"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PropsWithChildren, ReactNode } from "react";

import { TabRow } from "@/components/list";
import { RunMark, SeverityMark } from "@/components/mark";
import { hrefOf, router, tabAfter } from "@/lib/route";
import type { Route } from "@/lib/route";
import { tabIdsOf, useKeepPlace, useScrollPadding } from "@/lib/tabs";

/** Marks a tab that holds something that failed. */
export const Failed = ({ said }: { said: string }) => (
  <>
    <RunMark status="failed" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

/** Marks a tab that holds something still on its way. */
export const Going = ({ said }: { said: string }) => (
  <>
    <RunMark status="running" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

/** Marks a tab that holds something for the person to do. */
export const Waiting = ({ said }: { said: string }) => (
  <>
    <SeverityMark severity="warning" />
    <span className="sr-only">{`, ${said}`}</span>
  </>
);

/** One tab of a page, and the address it stands at. */
export interface PageTab<Tab extends string> {
  /** How many things the tab shows, muted after its label. */
  readonly count?: number;
  readonly key: Tab;
  readonly label: string;
  readonly mark?: ReactNode;
  readonly to: Route;
}

interface PageTabsProps<Tab extends string> {
  /** Set where the tabs stand in a column under the page's name, with no rule under them. */
  bare?: boolean;
  /** What the ids of this page's tabs and panels start with. */
  base: string;
  current: Tab;
  /** What the tabs are of, such as the machine's name. */
  label: string;
  tabs: readonly PageTab<Tab>[];
}

/**
 * The tabs of one machine's or one project's page, each at its own address. The arrow keys, Home
 * and End move between them, in place of the address before.
 */
export const PageTabs = <Tab extends string>({
  bare,
  base,
  current,
  label,
  tabs,
}: PageTabsProps<Tab>) => {
  const move = (event: KeyboardEvent<HTMLAnchorElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
      return;
    }

    const next = tabAfter(
      event.key,
      current,
      tabs.map(({ key }) => key)
    );

    const to = tabs.find(({ key }) => key === next)?.to;

    if (to === undefined) {
      return;
    }

    event.preventDefault();
    event.currentTarget
      .closest("[role=tablist]")
      ?.querySelector<HTMLAnchorElement>(`[data-tab="${next}"]`)
      ?.focus();
    router.navigate(to, { replace: true });
  };

  return (
    <TabRow
      bare={bare}
      current={current}
      label={label}
      onKeyDown={move}
      tabs={tabs.map(({ to, ...tab }) => {
        const ids = tabIdsOf(base, tab.key);

        return {
          ...tab,
          controls: ids.panel,
          href: hrefOf(to),
          id: ids.tab,
        };
      })}
    />
  );
};

interface PageTopProps {
  base: string;
  current: string;
  /** The page's name and how it stands, which stay over the tabs where the window is wide. */
  head: ReactNode;
  /** The page's `PageTabs`, which stay at the top alone on a phone. */
  tabs: ReactNode;
}

/**
 * The top of a page with tabs, which stays while the rest scrolls. While it shows, the page keeps a
 * scroll-padding-top as tall as what stays stuck, so focus never lands under it.
 */
export const PageTop = ({ base, current, head, tabs }: PageTopProps) => {
  const bar = useKeepPlace(tabIdsOf(base, current).panel);
  const top = useRef<HTMLDivElement>(null);

  useScrollPadding(top, bar);

  return (
    <div
      ref={top}
      className="page-top side:sticky side:top-0 side:z-20 side:-mx-6 side:-mt-3 side:px-6 side:pt-3 side:bg-page max-side:contents flex flex-col gap-3"
    >
      {head}
      <div
        className="max-side:sticky max-side:top-14 max-side:z-20 max-side:-mx-4 max-side:px-4 max-side:bg-page relative [--page-y:0rem]"
        ref={bar}
      >
        {tabs}
      </div>
    </div>
  );
};

const STOPS =
  "a[href], button:not(:disabled), input, select, summary, textarea, [tabindex='0']";

interface TabPanelProps extends PropsWithChildren {
  base: string;
  current: string;
  tab: string;
}

/**
 * What one tab shows. It stays in the page while another shows, so what was typed or ticked in it
 * is still there on the way back.
 */
export const TabPanel = ({ base, children, current, tab }: TabPanelProps) => {
  const ids = tabIdsOf(base, tab);
  const panel = useRef<HTMLElement>(null);
  const [empty, setEmpty] = useState(false);

  useEffect(() => {
    const look = () => {
      setEmpty(panel.current?.querySelector(STOPS) === null);
    };

    look();
    const observer = new MutationObserver(look);

    if (panel.current) {
      observer.observe(panel.current, { childList: true, subtree: true });
    }

    return () => {
      observer.disconnect();
    };
  }, []);

  return (
    <section
      aria-labelledby={ids.tab}
      className="flex flex-col gap-6 pt-2"
      hidden={tab !== current}
      id={ids.panel}
      ref={panel}
      role="tabpanel"
      tabIndex={empty ? 0 : -1}
    >
      {children}
    </section>
  );
};

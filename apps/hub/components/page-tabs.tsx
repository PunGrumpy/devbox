"use client";

import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent, PropsWithChildren } from "react";

import { TabRow } from "@/components/list";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { tabAfter } from "@/lib/tab-keys";
import { tabIdsOf } from "@/lib/tabs";

/** One tab of a page, and the address it stands at. */
export interface PageTab<Tab extends string> {
  /** How many things the tab shows, muted after its label. */
  readonly count?: number;
  readonly key: Tab;
  readonly label: string;
  readonly to: Route;
}

interface PageTabsProps<Tab extends string> {
  /** Set where the tabs stand in a column under the page's name, with no rule under them. */
  bare?: boolean;
  /** What the ids of this page's tabs and panels start with. */
  base: string;
  current: Tab;
  /** What the tabs are of, such as the setup's name. */
  label: string;
  tabs: readonly PageTab<Tab>[];
}

/**
 * The tabs of a page whose parts are read together, as a setup's are, each at its own address. The arrow keys, Home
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

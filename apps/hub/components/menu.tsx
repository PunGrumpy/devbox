"use client";

import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import { MenuIcon } from "@/components/icons";
import { MenuSearch, useSearchKey } from "@/components/search";
import { HubFoot, Nav, Wordmark } from "@/components/sidebar";
import type { FootProps, NavProps } from "@/components/sidebar";
import { isByKey } from "@/lib/by-key";
import { navLevelOf } from "@/lib/nav";
import type { NavLevel } from "@/lib/nav";
import type { Project } from "@/lib/projects";
import type { followPush } from "@/lib/push";
import type { Route } from "@/lib/route";

const SIDEBAR_SHOWS = "(min-width: 60rem)";
const TOUCHES = "(any-pointer: coarse)";

const subscribeWide = (onChange: () => void) => {
  const wide = matchMedia(SIDEBAR_SHOWS);

  wide.addEventListener("change", onChange);

  return () => {
    wide.removeEventListener("change", onChange);
  };
};

const isWide = () => matchMedia(SIDEBAR_SHOWS).matches;

const letPush = async (...push: Parameters<typeof followPush>) => {
  const { followPush: follow } = await import("@/lib/push");

  follow(...push);
};

const usePushAway = (isOpen: boolean, shut: () => void) => {
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const left = new AbortController();

    if (isOpen && panel.current !== null && matchMedia(TOUCHES).matches) {
      void letPush(panel.current, shut, left.signal);
    }

    return () => {
      left.abort();
    };
  }, [isOpen, shut]);

  return panel;
};

interface MenuProps extends NavProps, FootProps {
  now: number;
  onJump: (to: Route) => void;
  projects?: readonly Project[] | null;
}

/**
 * The phone's shell: a 32 px menu button at the left of the top bar that opens the sidebar over
 * the page, with the same brand row, search, pages and hub foot. A finger pushes it away again. The
 * keys that open search open it too, with its field focused, and then nothing slides. They do not
 * behind an open dialog, since the menu makes the page it stands over inert, and the dialog with it.
 * What it lists stays the same while it slides away, whichever page was picked. On a machine, a
 * project or a database it lists the areas, since the bar over that page has its places.
 */
export const Menu = ({
  checkedAt,
  failing,
  now,
  onJump,
  onRefresh,
  onSignOut,
  projects,
  signedInAs,
  placesAt: _,
  ...nav
}: MenuProps) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isStill, setIsStill] = useState(false);
  const [level, setLevel] = useState<NavLevel>(() => navLevelOf(nav.route));
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  const toggle = useRef<HTMLButtonElement>(null);

  const setOpen = useCallback((opens: boolean) => {
    setIsOpen(opens);
    setIsStill(isByKey());
  }, []);

  const close = useCallback(() => {
    setOpen(false);
  }, [setOpen]);

  if (isOpen && wide) {
    setOpen(false);
  }

  if (isOpen && level !== navLevelOf(nav.route)) {
    setLevel(navLevelOf(nav.route));
  }

  const field = useRef<HTMLInputElement>(null);
  const panel = usePushAway(isOpen, close);

  useSearchKey((event) => {
    if (wide) {
      return;
    }

    event.preventDefault();

    if (document.querySelector("dialog[open]") === null) {
      flushSync(() => {
        setOpen(true);
      });
      field.current?.focus();
      field.current?.select();
    }
  });

  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (isOpen && event.key === "Escape" && !event.defaultPrevented) {
      event.preventDefault();
      setOpen(false);
    }
  });

  useEffect(() => {
    const onMove = () => {
      setOpen(false);
    };

    document.addEventListener("keydown", onKey);
    window.addEventListener("hashchange", onMove);

    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("hashchange", onMove);
    };
  }, [setOpen]);

  useEffect(() => {
    const menu = panel.current;
    const button = toggle.current;
    const from = document.activeElement;

    const behind = [...(menu?.parentElement?.children ?? [])].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element !== menu && element !== button
    );

    for (const element of behind) {
      element.inert = isOpen;
    }

    return () => {
      for (const element of behind) {
        element.inert = false;
      }

      if (isOpen && menu?.contains(document.activeElement) === true) {
        const back =
          from instanceof HTMLElement &&
          from !== document.body &&
          from.isConnected
            ? from
            : button;

        back?.focus();
      }
    };
  }, [isOpen, panel]);

  const go = useCallback(
    (to: Route) => {
      flushSync(close);
      onJump(to);
    },
    [close, onJump]
  );

  return (
    <>
      <button
        aria-controls="menu"
        aria-expanded={isOpen}
        aria-label={isOpen ? "Close menu" : "Open menu"}
        className={`menu-toggle side:hidden hover:bg-fg/4 fixed top-3 left-2 z-50 flex size-8 cursor-pointer items-center justify-center rounded-full pointer-coarse:after:absolute pointer-coarse:after:-inset-2 ${isStill ? "[&_path]:transition-none" : ""}`}
        onClick={() => {
          setOpen(!isOpen);
        }}
        ref={toggle}
        type="button"
      >
        <MenuIcon />
      </button>
      <div
        className={`menu side:hidden bg-page fixed inset-0 z-40 flex flex-col ${isStill ? "transition-none" : ""}`}
        data-open={isOpen ? "" : undefined}
        id="menu"
        inert={!isOpen}
        ref={panel}
      >
        <div className="flex h-14 shrink-0 items-center pr-4 pl-12">
          <Wordmark />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-4">
          <MenuSearch
            input={field}
            machines={nav.machines}
            now={now}
            offers={nav.offers}
            onJump={go}
            projects={projects ?? undefined}
          >
            <Nav {...nav} level={level} onNavigate={close} />
          </MenuSearch>
        </div>
        <HubFoot
          checkedAt={checkedAt}
          failing={failing}
          onRefresh={onRefresh}
          onSignOut={() => {
            close();
            onSignOut();
          }}
          signedInAs={signedInAs}
        />
      </div>
    </>
  );
};

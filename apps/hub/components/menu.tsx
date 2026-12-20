"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";

import { MenuIcon } from "@/components/icons";
import { MenuSearch } from "@/components/search";
import { HubFoot, Nav, Wordmark } from "@/components/sidebar";
import type { FootProps, NavProps } from "@/components/sidebar";
import type { Route } from "@/lib/route";

const SIDEBAR_SHOWS = "(min-width: 46rem)";

const subscribeWide = (onChange: () => void) => {
  const wide = matchMedia(SIDEBAR_SHOWS);

  wide.addEventListener("change", onChange);

  return () => {
    wide.removeEventListener("change", onChange);
  };
};

const isWide = () => matchMedia(SIDEBAR_SHOWS).matches;

interface MenuProps extends NavProps, FootProps {
  now: number;
  onJump: (to: Route) => void;
}

/**
 * The phone's shell: a 32 px menu button at the left of the top bar that opens the sidebar over
 * the page, with the same brand row, search, pages, nested machines and hub foot.
 */
export const Menu = ({
  failing,
  now,
  onJump,
  onRefresh,
  onSignOut,
  signedInAs,
  status,
  ...nav
}: MenuProps) => {
  const [open, setOpen] = useState(false);
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  const toggle = useRef<HTMLButtonElement>(null);

  if (open && wide) {
    setOpen(false);
  }

  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setOpen(false);
      }
    };

    const onMove = () => {
      setOpen(false);
    };

    document.addEventListener("keydown", onKey);
    window.addEventListener("hashchange", onMove);

    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("hashchange", onMove);
    };
  }, []);

  useEffect(() => {
    const menu = panel.current;
    const button = toggle.current;

    const behind = [...(menu?.parentElement?.children ?? [])].filter(
      (element): element is HTMLElement =>
        element instanceof HTMLElement && element !== menu && element !== button
    );

    for (const element of behind) {
      element.inert = open;
    }

    return () => {
      for (const element of behind) {
        element.inert = false;
      }

      if (open && menu?.contains(document.activeElement) === true) {
        button?.focus();
      }
    };
  }, [open]);

  const close = () => {
    setOpen(false);
  };

  return (
    <>
      <button
        aria-controls="menu"
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        className="menu-toggle side:hidden hover:bg-wash fixed top-3 left-2 z-50 flex size-8 cursor-pointer items-center justify-center rounded-full"
        onClick={() => {
          setOpen(!open);
        }}
        ref={toggle}
        type="button"
      >
        <MenuIcon />
      </button>
      <div
        className="menu side:hidden bg-paper fixed inset-0 z-40 flex flex-col"
        data-open={open ? "" : undefined}
        id="menu"
        inert={!open}
        ref={panel}
      >
        <div className="flex h-14 shrink-0 items-center pr-4 pl-12">
          <Wordmark />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-0.5 pb-4">
          <MenuSearch
            machines={nav.machines}
            now={now}
            onJump={(to) => {
              close();
              onJump(to);
            }}
          >
            <Nav {...nav} onNavigate={close} />
          </MenuSearch>
        </div>
        <HubFoot
          failing={failing}
          onRefresh={onRefresh}
          onSignOut={() => {
            close();
            onSignOut();
          }}
          signedInAs={signedInAs}
          status={status}
        />
      </div>
    </>
  );
};

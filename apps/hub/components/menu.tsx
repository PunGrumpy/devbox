"use client";

import { useEffect, useState } from "react";

import { MenuIcon } from "@/components/icons";
import { MenuSearch } from "@/components/search";
import { Brand, HubFoot, Nav } from "@/components/sidebar";
import type { FootProps, NavProps } from "@/components/sidebar";
import type { Route } from "@/lib/route";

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

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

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
        type="button"
      >
        <MenuIcon />
      </button>
      <div
        className="menu side:hidden bg-paper fixed inset-0 z-40 flex flex-col"
        data-open={open ? "" : undefined}
        id="menu"
        inert={!open}
      >
        <div className="flex h-14 shrink-0 items-center pr-4 pl-12">
          <Brand />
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

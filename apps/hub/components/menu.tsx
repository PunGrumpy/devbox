"use client";

import { useEffect, useState } from "react";

import { MenuSearch } from "@/components/search";
import { Brand, Nav } from "@/components/sidebar";
import type { FootProps, NavProps } from "@/components/sidebar";
import type { Route } from "@/lib/route";

interface MenuProps extends NavProps, Omit<FootProps, "failing"> {
  now: number;
  onJump: (to: Route) => void;
}

export const Menu = ({
  now,
  onJump,
  onRefresh,
  onSignOut,
  status,
  ...nav
}: MenuProps) => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };

    document.addEventListener("keydown", onKey);

    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <>
      <header className="side:hidden flex items-center justify-between p-4">
        <Brand />
        <button
          aria-controls="menu"
          aria-expanded={open}
          aria-label={open ? "Close menu" : "Open menu"}
          className="menu-toggle bg-paper fixed top-3.5 right-2 z-50 flex size-10 cursor-pointer items-center justify-center rounded-full"
          onClick={() => {
            setOpen(!open);
          }}
          type="button"
        >
          <svg
            aria-hidden="true"
            fill="none"
            height="20"
            stroke="currentColor"
            strokeLinecap="round"
            strokeWidth="1.5"
            viewBox="0 0 20 20"
            width="20"
          >
            <path className="bar-top" d="M3.5 7.25h13" />
            <path className="bar-bottom" d="M3.5 12.75h13" />
          </svg>
        </button>
      </header>
      <div
        className="menu side:hidden bg-paper fixed inset-0 z-40"
        data-open={open ? "" : undefined}
        id="menu"
        inert={!open}
      >
        <div className="absolute top-4 left-4">
          <Brand />
        </div>
        <div className="menu-scroll absolute inset-0 overflow-y-auto overscroll-contain">
          <div className="mx-auto max-w-[38rem] px-6 pt-[6.75rem] pb-16">
            <MenuSearch
              machines={nav.machines}
              now={now}
              onJump={(to) => {
                setOpen(false);
                onJump(to);
              }}
            >
              <Nav
                {...nav}
                onNavigate={() => {
                  setOpen(false);
                }}
                size="menu"
              />
              <div className="flex flex-col items-start gap-3 pt-8">
                <button
                  className="text-menu text-soft hover:text-ink cursor-pointer text-left tabular-nums transition-[color] duration-100"
                  onClick={onRefresh}
                  type="button"
                >
                  {status}
                </button>
                <button
                  className="text-menu text-muted hover:text-ink cursor-pointer text-left transition-[color] duration-100"
                  onClick={() => {
                    setOpen(false);
                    onSignOut();
                  }}
                  type="button"
                >
                  Sign out
                </button>
              </div>
            </MenuSearch>
          </div>
        </div>
      </div>
    </>
  );
};

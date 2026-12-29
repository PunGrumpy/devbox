"use client";

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";

import { MenuIcon } from "@/components/icons";
import { MenuSearch, useSearchKey } from "@/components/search";
import { HubFoot, Nav, Wordmark } from "@/components/sidebar";
import type { FootProps, NavProps } from "@/components/sidebar";
import type { Project } from "@/lib/projects";
import type { Route } from "@/lib/route";

const SIDEBAR_SHOWS = "(min-width: 60rem)";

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
  projects?: readonly Project[] | null;
}

/**
 * The phone's shell: a 32 px menu button at the left of the top bar that opens the sidebar over
 * the page, with the same brand row, search, pages and hub foot. The keys that open search open it
 * too, with its field focused, and then nothing slides. They do not behind an open dialog, since the
 * menu makes the page it stands over inert, and the dialog with it.
 */
export const Menu = ({
  failing,
  now,
  onJump,
  onRefresh,
  onSignOut,
  projects,
  signedInAs,
  status,
  ...nav
}: MenuProps) => {
  const [open, setOpen] = useState(false);
  const [byKey, setByKey] = useState(false);
  const wide = useSyncExternalStore(subscribeWide, isWide, () => false);
  const toggle = useRef<HTMLButtonElement>(null);

  if (open && wide) {
    setOpen(false);
  }

  const panel = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);

  useSearchKey((event) => {
    if (wide) {
      return;
    }

    event.preventDefault();

    if (document.querySelector("dialog[open]") === null) {
      flushSync(() => {
        setByKey(true);
        setOpen(true);
      });
      field.current?.focus();
      field.current?.select();
    }
  });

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
    const from = document.activeElement;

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
        const back =
          from instanceof HTMLElement &&
          from !== document.body &&
          from.isConnected
            ? from
            : button;

        back?.focus();
      }
    };
  }, [open]);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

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
        aria-expanded={open}
        aria-label={open ? "Close menu" : "Open menu"}
        className={`menu-toggle side:hidden hover:bg-fg/4 fixed top-3 left-2 z-50 flex size-8 cursor-pointer items-center justify-center rounded-full pointer-coarse:after:absolute pointer-coarse:after:-inset-2 ${byKey ? "[&_path]:transition-none" : ""}`}
        onClick={() => {
          setByKey(false);
          setOpen(!open);
        }}
        ref={toggle}
        type="button"
      >
        <MenuIcon />
      </button>
      <div
        className={`menu side:hidden bg-page fixed inset-0 z-40 flex flex-col ${byKey ? "transition-none" : ""}`}
        data-open={open ? "" : undefined}
        id="menu"
        inert={!open}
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

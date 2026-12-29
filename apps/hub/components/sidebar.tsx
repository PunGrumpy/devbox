"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";

import { POPUP, POPUP_ITEM } from "@/components/frame";
import {
  ChevronIcon,
  HubLogo,
  Outline,
  SidebarIcon,
  UpDownIcon,
} from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Search } from "@/components/search";
import { Tip } from "@/components/tip";
import { needCount } from "@/lib/agents";
import type { SignedIn } from "@/lib/auth";
import { chordTo } from "@/lib/chords";
import { DOCS } from "@/lib/integrations";
import type { Machine } from "@/lib/machines";
import { areasFor, currentOf, SETTINGS_GROUPS } from "@/lib/nav";
import type { Area } from "@/lib/nav";
import type { Project } from "@/lib/projects";
import { hrefOf, router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { NO_OFFERS } from "@/lib/search";
import type { Offers } from "@/lib/search";
import { sidePeek, sidePreference, toggleSide } from "@/lib/view";

/** A round 28 px button that holds one glyph, as the two at the head of Linear's sidebar are. */
export const ROUND =
  "text-muted hover:text-fg hover:bg-fg/4 focus-visible:text-fg size-7 shrink-0 cursor-pointer place-items-center rounded-full";

/** Folds the sidebar away or brings it back, as the `[` key does. A touch screen has neither: its sidebar stays. */
export const SideToggle = ({ className = "" }: { className?: string }) => {
  const folded =
    useSyncExternalStore(
      sidePreference.subscribe,
      sidePreference.get,
      sidePreference.getServer
    ) === "folded";

  const label = folded ? "Show sidebar" : "Hide sidebar";

  return (
    <Tip keys={["["]} label={label}>
      <button
        aria-keyshortcuts="["
        aria-label={label}
        className={`${ROUND} ${className || "hidden pointer-fine:grid"}`}
        onClick={toggleSide}
        type="button"
      >
        <SidebarIcon className="size-4" />
      </button>
    </Tip>
  );
};

export const Wordmark = () => (
  <div className="flex items-center gap-2">
    <HubLogo className="size-[18px]" />
    <div className="text-base font-semibold">
      devbox <span className="text-muted font-medium">hub</span>
    </div>
  </div>
);

/** One row of the sidebar's lists, as tall as a finger needs on a touch screen. */
export const SIDE_ROW =
  "text-nav font-medium flex h-7 min-w-0 items-center gap-2 rounded-row px-2 pointer-coarse:h-11";

const CLASSES = {
  calm: "text-muted",
  group: "flex flex-col gap-px",
  link: `${SIDE_ROW} text-muted hover:text-fg hover:bg-fg/4 lit select-none`,
  urgent: "bg-destructive/12 text-fg",
  waiting:
    "text-tiny ml-auto min-w-4 rounded-full px-1 text-center tabular-nums",
};

/** The title over a group of rows, which is no button: the list is short enough to stay open. */
export const SIDE_TITLE =
  "text-muted flex h-7 items-center px-2 text-xs pointer-coarse:h-9";

interface RowProps extends Pick<NavProps, "onNavigate" | "route"> {
  area: Area;
  isUrgent: boolean;
  waiting: number;
}

const Row = ({
  area: { icon, label, to },
  isUrgent,
  onNavigate,
  route,
  waiting,
}: RowProps) => {
  const keys = chordTo(to);

  const link = (
    <PageLink
      aria-current={currentOf(route, to)}
      aria-keyshortcuts={keys?.join(" ")}
      className={CLASSES.link}
      draggable={false}
      href={hrefOf(to)}
      onClick={onNavigate}
    >
      <Outline className="size-3.5 shrink-0" name={icon} />
      <span className="min-w-0 truncate">{label}</span>
      {waiting === 0 ? null : (
        <span
          className={`${CLASSES.waiting} ${isUrgent ? CLASSES.urgent : CLASSES.calm}`}
        >
          {waiting}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </PageLink>
  );

  return keys === null ? (
    link
  ) : (
    <Tip keys={keys} label={`Go to ${label.toLowerCase()}`} side="right">
      {link}
    </Tip>
  );
};

export interface NavProps {
  looks?: number;
  machines: readonly Machine[];
  /** The pages this hub has beyond those every hub does: none when left out. */
  offers?: Offers;
  onNavigate?: () => void;
  route: Route;
  /** How many of `looks` need the person now, which turns their count red. */
  urgent?: number;
}

const MOVES = {
  ArrowDown: (at: number, count: number) => Math.min(at + 1, count - 1),
  ArrowUp: (at: number) => Math.max(at - 1, 0),
  End: (_: number, count: number) => count - 1,
  Home: () => 0,
} satisfies Record<string, (at: number, count: number) => number>;

const isMove = (key: string): key is keyof typeof MOVES =>
  Object.hasOwn(MOVES, key);

/** Lets the arrow keys, Home and End move between the links of the list its ref is on. */
export const useRowKeys = () => {
  const nav = useRef<HTMLElement>(null);

  useEffect(() => {
    const list = nav.current;

    const onKey = (event: KeyboardEvent) => {
      const { key, target } = event;

      if (
        !(target instanceof HTMLElement) ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey
      ) {
        return;
      }

      if (isMove(key)) {
        const rows = [...(list?.querySelectorAll<HTMLElement>("a") ?? [])];

        event.preventDefault();
        rows[MOVES[key](rows.indexOf(target), rows.length)]?.focus();
      }
    };

    list?.addEventListener("keydown", onKey);

    return () => {
      list?.removeEventListener("keydown", onKey);
    };
  }, []);

  return nav;
};

const Back = ({ onNavigate }: Pick<NavProps, "onNavigate">) => {
  const to = useSyncExternalStore(
    router.subscribe,
    router.getOutside,
    router.getServerRoute
  );

  return (
    <PageLink
      className={CLASSES.link}
      draggable={false}
      href={hrefOf(to)}
      onClick={onNavigate}
    >
      <Outline className="size-3.5 shrink-0" name="back" />
      Back
    </PageLink>
  );
};

/**
 * The hub's areas, which the desktop's sidebar and the phone's menu both list. The rows are the same
 * whatever the machines and projects do, so a person learns once where each one is, and the arrow
 * keys, Home and End move between them. Settings has a list of its own, which takes their place with a
 * way back to the page it was opened from.
 */
export const Nav = ({
  looks = 0,
  machines,
  offers = NO_OFFERS,
  onNavigate,
  route,
  urgent = 0,
}: NavProps) => {
  const list = useRowKeys();
  const id = useId();
  const counts = { looks, agents: needCount({ machines }) };
  const inSettings = route.kind === "settings";

  return (
    <nav
      aria-label={inSettings ? "Settings" : "Pages"}
      className="flex flex-col gap-4"
      ref={list}
    >
      {inSettings ? <Back onNavigate={onNavigate} /> : null}
      {(inSettings ? SETTINGS_GROUPS : areasFor(offers)).map(
        ({ areas, title }) => (
          <div
            aria-labelledby={title === null ? undefined : `${id}-${title}`}
            key={title}
            role={title === null ? undefined : "group"}
          >
            {title === null ? null : (
              <div className={SIDE_TITLE} id={`${id}-${title}`}>
                {title}
              </div>
            )}
            <div className={CLASSES.group}>
              {areas.map((area) => (
                <Row
                  area={area}
                  isUrgent={area.counts !== "looks" || urgent > 0}
                  key={area.label}
                  waiting={area.counts === undefined ? 0 : counts[area.counts]}
                  onNavigate={onNavigate}
                  route={route}
                />
              ))}
            </div>
          </div>
        )
      )}
    </nav>
  );
};

export interface FootProps {
  failing: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  /** The GitHub user the page is signed in as, or null when the hub does not say. */
  signedInAs: SignedIn | null;
  status: string;
}

/** A person by their GitHub picture, by a letter while it loads, or the hub when it does not say who. */
export const PersonMark = ({ user }: { user: SignedIn | null }) =>
  user === null ? (
    <span className="edge grid size-7 shrink-0 place-items-center rounded-full [--fill:var(--surface)]">
      <HubLogo className="size-4" />
    </span>
  ) : (
    <Avatar className="bg-fg/4 outline-line grid size-7 shrink-0 place-items-center overflow-hidden rounded-full outline outline-1 -outline-offset-1">
      {user.image === null ? null : (
        <AvatarImage
          alt=""
          className="size-full object-cover"
          src={user.image}
        />
      )}
      <AvatarFallback className="text-muted text-xs uppercase">
        {user.login.slice(0, 1)}
      </AvatarFallback>
    </Avatar>
  );

interface AccountItemsProps extends Pick<
  FootProps,
  "onRefresh" | "onSignOut" | "signedInAs"
> {
  item: string;
}

const AccountItems = ({
  item,
  onRefresh,
  onSignOut,
  signedInAs,
}: AccountItemsProps) => (
  <>
    <MenuItem
      className={item}
      onSelect={() => {
        router.navigate({ kind: "settings", section: "profile" });
      }}
      value="settings"
    >
      Settings
    </MenuItem>
    <MenuItem
      className={item}
      onSelect={() => {
        window.open(`${DOCS}/README.md`, "_blank", "noreferrer");
      }}
      value="docs"
    >
      Docs
    </MenuItem>
    <MenuItem className={item} onSelect={onRefresh} value="refresh">
      Refresh
    </MenuItem>
    <MenuItem className={item} onSelect={onSignOut} value="sign-out">
      <span className="min-w-0 truncate">
        {signedInAs === null ? "Sign out" : `Sign out ${signedInAs.login}`}
      </span>
    </MenuItem>
  </>
);

/**
 * The foot of the sidebar, 56 px: who the page is signed in as, by their GitHub picture and
 * name, over when the hub last answered, and a chevron that opens a menu to Settings, the docs, ask the
 * hub again or sign out. When the hub does not say who is signed in, it shows the hub instead.
 */
export const HubFoot = ({
  failing,
  onRefresh,
  onSignOut,
  signedInAs,
  status,
}: FootProps) => (
  <div className="border-line flex h-14 shrink-0 items-center border-t px-2">
    <Menu>
      <MenuTrigger className="hover:bg-fg/4 data-open:bg-fg/4 rounded-panel flex w-full min-w-0 cursor-pointer items-center gap-3 py-2 pr-3 pl-2 text-left transition-[background-color] duration-(--speed-quick)">
        <PersonMark user={signedInAs} />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm">
            {signedInAs === null
              ? "devbox hub"
              : signedInAs.name || signedInAs.login}
          </span>
          <span className="text-muted flex items-center gap-2 text-xs tabular-nums">
            {failing ? <SeverityMark severity="warning" /> : null}
            <span className="truncate">{status}</span>
          </span>
        </span>
        <UpDownIcon className="text-muted size-4 shrink-0" />
      </MenuTrigger>
      <MenuContent
        align="start"
        className={`${POPUP} max-w-52 outline-none`}
        side="top"
        sideOffset={6}
      >
        <AccountItems
          item={POPUP_ITEM}
          onRefresh={onRefresh}
          onSignOut={onSignOut}
          signedInAs={signedInAs}
        />
      </MenuContent>
    </Menu>
  </div>
);

const ACCOUNT_ITEM =
  "text-nav data-highlighted:bg-fg/8 rounded-row grid h-8 cursor-pointer items-center px-2 outline-none select-none";

const AccountMark = ({ image }: { image: string | null }) =>
  image === null ? (
    <HubLogo className="size-5 shrink-0" />
  ) : (
    <Avatar className="grid size-5 shrink-0 place-items-center overflow-hidden rounded-full">
      <AvatarImage alt="" className="size-full object-cover" src={image} />
      <AvatarFallback className="contents">
        <HubLogo className="size-5" />
      </AvatarFallback>
    </Avatar>
  );

const Account = ({
  failing,
  onRefresh,
  onSignOut,
  signedInAs,
  status,
}: FootProps) => (
  <Menu>
    <MenuTrigger
      aria-description={status}
      className="hover:bg-fg/4 data-open:bg-fg/4 rounded-row text-nav flex h-7 min-w-0 cursor-pointer items-center gap-2 pr-2 pl-1 text-left font-semibold"
    >
      <AccountMark image={signedInAs?.image ?? null} />
      <span className="truncate">
        {signedInAs === null
          ? "devbox hub"
          : signedInAs.name || signedInAs.login}
      </span>
      {failing ? <SeverityMark severity="warning" /> : null}
      <ChevronIcon className="text-muted size-2.5 shrink-0 rotate-180" />
    </MenuTrigger>
    <MenuContent
      align="start"
      className={`${POPUP} w-[14.125rem] origin-top-left transition-[opacity,scale] duration-(--speed-enter) outline-none data-starting-style:scale-[0.98] motion-reduce:scale-100`}
      side="bottom"
      sideOffset={4}
    >
      <AccountItems
        item={ACCOUNT_ITEM}
        onRefresh={onRefresh}
        onSignOut={onSignOut}
        signedInAs={signedInAs}
      />
    </MenuContent>
  </Menu>
);

const REST_MS = 420;

/**
 * The window's left edge while the sidebar is folded. A mouse that rests on it for 420 ms slides
 * the sidebar back over the page, as Linear's does, and one that only passes brings nothing.
 */
export const SideEdge = () => {
  const resting = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(
    () => () => {
      clearTimeout(resting.current);
    },
    []
  );

  return (
    <div
      aria-hidden="true"
      className="side-edge"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          resting.current = setTimeout(() => {
            sidePeek.set("open");
          }, REST_MS);
        }
      }}
      onPointerLeave={() => {
        clearTimeout(resting.current);
      }}
    />
  );
};

const hasOpenMenu = (side: HTMLElement) =>
  side.querySelector('[aria-expanded="true"][aria-haspopup]') !== null;

interface SidebarProps extends NavProps, FootProps {
  now: number;
  onJump: (to: Route) => void;
  projects?: readonly Project[] | null;
  shortcut: string;
}

export const Sidebar = ({
  failing,
  now,
  onJump,
  onRefresh,
  onSignOut,
  projects,
  shortcut,
  signedInAs,
  status,
  ...nav
}: SidebarProps) => {
  const peek = useSyncExternalStore(
    sidePeek.subscribe,
    sidePeek.get,
    sidePeek.getServer
  );

  return (
    <aside
      className="side max-side:hidden"
      data-peek={peek ?? undefined}
      onPointerLeave={(event) => {
        if (peek === "open" && !hasOpenMenu(event.currentTarget)) {
          sidePeek.set("shut");
        }
      }}
    >
      <div className="mt-2 flex h-11 shrink-0 items-center gap-1 px-3">
        <div className="flex min-w-0 flex-1">
          <Account
            failing={failing}
            onRefresh={onRefresh}
            onSignOut={onSignOut}
            signedInAs={signedInAs}
            status={status}
          />
        </div>
        <Search
          machines={nav.machines}
          now={now}
          offers={nav.offers}
          onJump={onJump}
          projects={projects ?? undefined}
          shortcut={shortcut}
        />
        <SideToggle />
      </div>
      <div className="min-h-0 flex-1 scroll-pt-3 scroll-pb-12 [scrollbar-width:none] overflow-y-auto mask-[linear-gradient(to_bottom,transparent,black_0.75rem,black_calc(100%-3rem),transparent)] px-3 pt-2 pb-12">
        <Nav {...nav} />
      </div>
    </aside>
  );
};

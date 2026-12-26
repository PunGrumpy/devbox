"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useEffect, useId, useRef, useSyncExternalStore } from "react";
import type { PropsWithChildren } from "react";

import { IntegrationMark } from "@/components/brand";
import { POPUP, POPUP_ITEM } from "@/components/frame";
import {
  ChevronIcon,
  HubLogo,
  MoreIcon,
  Outline,
  PlusIcon,
  SidebarIcon,
  UpDownIcon,
} from "@/components/icons";
import { SeverityMark, StandMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Search } from "@/components/search";
import { Skeleton, Word } from "@/components/skeleton-parts";
import { Tip } from "@/components/tip";
import type { SignedIn } from "@/lib/auth";
import { chordTo } from "@/lib/chords";
import type { Cloudflare } from "@/lib/machines";
import {
  currentOf,
  firstOf,
  integrationsOf,
  MACHINE_PAGES,
  machinesIn,
  PROJECT_PAGES,
  projectsIn,
} from "@/lib/nav";
import type { Fleet, Item } from "@/lib/nav";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";
import { NO_OFFERS } from "@/lib/search";
import type { Offers } from "@/lib/search";
import {
  groupPreferences,
  sidePeek,
  sidePreference,
  toggleSide,
} from "@/lib/view";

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
  group: "flex flex-col gap-px",
  link: `${SIDE_ROW} text-muted aria-[current]:text-fg hover:text-fg aria-[current=page]:bg-fg/8 hover:bg-fg/4`,
  waiting:
    "bg-destructive/12 text-fg text-tiny ml-auto min-w-4 rounded-full px-1 text-center tabular-nums",
};

const ItemMark = ({
  icon,
  integration,
  state,
}: Pick<Item, "icon" | "integration" | "state">) => {
  if (state !== undefined) {
    return <StandMark look={state.look} />;
  }

  return integration === undefined ? (
    <Outline className="size-3.5 shrink-0" name={icon} />
  ) : (
    <IntegrationMark className="size-3.5" id={integration} />
  );
};

const Stands = ({ state }: Required<Pick<Item, "state">>) => (
  <>
    <span className="sr-only">{`, ${state.said}`}</span>
    {state.word === undefined ? null : (
      <span
        aria-hidden="true"
        className="text-muted text-tiny ml-auto shrink-0"
      >
        {state.word}
      </span>
    )}
  </>
);

interface RowProps extends Pick<NavProps, "onNavigate" | "route"> {
  item: Item;
}

const Row = ({
  item: { icon, integration, label, state, to, waiting = 0 },
  onNavigate,
  route,
}: RowProps) => {
  const keys = chordTo(to);

  const link = (
    <PageLink
      aria-current={currentOf(route, to)}
      aria-keyshortcuts={keys?.join(" ")}
      className={CLASSES.link}
      href={hrefOf(to)}
      onClick={onNavigate}
    >
      <ItemMark icon={icon} integration={integration} state={state} />
      <span className="min-w-0 truncate">{label}</span>
      {state === undefined ? null : <Stands state={state} />}
      {waiting === 0 ? null : (
        <span className={CLASSES.waiting}>
          {waiting}
          <span className="sr-only"> waiting</span>
        </span>
      )}
    </PageLink>
  );

  if (state !== undefined) {
    return (
      <Tip label={`${label}, ${state.said}`} side="right">
        {link}
      </Tip>
    );
  }

  return keys === null ? (
    link
  ) : (
    <Tip keys={keys} label={`Go to ${label.toLowerCase()}`} side="right">
      {link}
    </Tip>
  );
};

export interface NavProps extends Fleet {
  cloudflare: Cloudflare | null;
  /** The pages this hub has beyond those every hub does: none when left out. */
  offers?: Offers;
  onNavigate?: () => void;
  route: Route;
  /** How many things across the hub need the person now. */
  urgent?: number;
}

interface RestProps {
  handleNavigate: (() => void) | undefined;
  of: string;
  rest: number;
  to: Route;
}

const Rest = ({ handleNavigate, of, rest, to }: RestProps) =>
  rest === 0 ? null : (
    <PageLink
      className={CLASSES.link}
      href={hrefOf(to)}
      onClick={handleNavigate}
    >
      <MoreIcon className="size-3.5 shrink-0" />
      <span>
        <span className="tabular-nums">{rest}</span> more
        <span className="sr-only">{` ${of}`}</span>
      </span>
    </PageLink>
  );

interface GroupProps
  extends PropsWithChildren, Pick<NavProps, "onNavigate" | "route"> {
  id: keyof typeof groupPreferences;
  items: readonly Item[];
  make?: Make | null;
  title: string;
}

interface Make {
  label: string;
  to: Route;
}

const MakeLink = ({
  handleNavigate,
  label,
  to,
}: Make & Pick<RestProps, "handleNavigate">) => (
  <Tip label={label} side="right">
    <PageLink
      aria-label={label}
      className={`${ROUND} grid opacity-0 transition-[opacity] duration-(--speed-quick) group-hover/head:opacity-100 focus-visible:opacity-100 pointer-coarse:size-11 pointer-coarse:opacity-100`}
      href={hrefOf(to)}
      onClick={handleNavigate}
    >
      <PlusIcon className="size-3.5" />
    </PageLink>
  </Tip>
);

const Group = ({
  children,
  id,
  items,
  make = null,
  title,
  ...row
}: GroupProps) => {
  const list = useId();
  const { choose, get, getServer, subscribe } = groupPreferences[id];
  const open = useSyncExternalStore(subscribe, get, getServer) === "open";

  const holds =
    !open && items.some(({ to }) => currentOf(row.route, to) !== undefined);

  return (
    <div className="mt-4">
      <div className="group/head flex items-center justify-between">
        <button
          aria-controls={open ? list : undefined}
          aria-expanded={open}
          className={`hover:text-fg rounded-row flex h-7 cursor-pointer items-center gap-1 px-2 text-xs pointer-coarse:h-11 ${holds ? "text-fg" : "text-muted"}`}
          onClick={() => {
            choose(open ? "shut" : "open");
          }}
          type="button"
        >
          {title}
          <ChevronIcon
            className={`size-2.5 ${open ? "rotate-180" : "rotate-90"}`}
          />
        </button>
        {make === null ? null : (
          <MakeLink {...make} handleNavigate={row.onNavigate} />
        )}
      </div>
      {open ? (
        <div className={CLASSES.group} id={list}>
          {items.map((item) => (
            <Row item={item} key={hrefOf(item.to)} {...row} />
          ))}
          {children}
        </div>
      ) : null}
    </div>
  );
};

const NEW_PROJECT = {
  label: "New project",
  to: { kind: "project-form", of: null },
} satisfies Make;

const NEW_MACHINE = {
  label: "New machine",
  to: { kind: "provision" },
} satisfies Make;

/** The rows of a group before the hub has said what is in it. */
export const WaitingRows = () =>
  [9, 7, 11].map((letters) => (
    <span aria-hidden="true" className={SIDE_ROW} key={letters}>
      <Skeleton className="size-3.5 rounded-full" />
      <Word letters={letters} />
    </span>
  ));

type ProjectRowsProps = Pick<NavProps, "onNavigate" | "projects" | "route">;

const ProjectGroup = ({ projects = null, ...row }: ProjectRowsProps) => {
  const { items, rest } = projectsIn(projects ?? [], row.route);

  return (
    <Group
      id="projects"
      items={[...PROJECT_PAGES, ...items]}
      make={NEW_PROJECT}
      title="Projects"
      {...row}
    >
      {projects === null ? <WaitingRows /> : null}
      <Rest
        handleNavigate={row.onNavigate}
        of="projects"
        rest={rest}
        to={{ kind: "projects" }}
      />
    </Group>
  );
};

const MOVES = {
  ArrowDown: (at: number, count: number) => Math.min(at + 1, count - 1),
  ArrowUp: (at: number) => Math.max(at - 1, 0),
  End: (_: number, count: number) => count - 1,
  Home: () => 0,
} satisfies Record<string, (at: number, count: number) => number>;

const isMove = (key: string): key is keyof typeof MOVES =>
  Object.hasOwn(MOVES, key);

const FOLDS = new Map([
  ["ArrowLeft", "true"],
  ["ArrowRight", "false"],
]);

const useRowKeys = () => {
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
        const rows = [
          ...(list?.querySelectorAll<HTMLElement>("a, button") ?? []),
        ];

        event.preventDefault();
        rows[MOVES[key](rows.indexOf(target), rows.length)]?.focus();
      } else if (
        FOLDS.has(key) &&
        target.getAttribute("aria-expanded") === FOLDS.get(key)
      ) {
        event.preventDefault();
        target.click();
      }
    };

    list?.addEventListener("keydown", onKey);

    return () => {
      list?.removeEventListener("keydown", onKey);
    };
  }, []);

  return nav;
};

/**
 * The hub's pages, which the desktop's sidebar and the phone's menu both list: what a person looks
 * at first with no title, then groups that fold, each with its own pages and the few things in it
 * that matter most now. The arrow keys, Home and End move between rows, and Left and Right shut and
 * open a group.
 */
export const Nav = ({
  cloudflare,
  machines,
  marks,
  offers = NO_OFFERS,
  projects,
  urgent,
  ...row
}: NavProps) => {
  const list = useRowKeys();
  const { items, rest } = machinesIn({ machines, marks }, row.route);

  return (
    <nav aria-label="Pages" ref={list}>
      <div className={CLASSES.group}>
        {firstOf(machines, urgent).map((item) => (
          <Row item={item} key={item.label} {...row} />
        ))}
      </div>
      {offers.has("projects") ? (
        <ProjectGroup projects={projects} {...row} />
      ) : null}
      <Group
        id="machines"
        items={[...MACHINE_PAGES, ...items]}
        make={offers.has("provision") ? NEW_MACHINE : null}
        title="Machines"
        {...row}
      >
        <Rest
          handleNavigate={row.onNavigate}
          of="machines"
          rest={rest}
          to={{ kind: "machines", state: null }}
        />
      </Group>
      <Group
        id="integrations"
        items={integrationsOf(cloudflare)}
        title="Integrations"
        {...row}
      />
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

const FootMark = ({ user }: { user: SignedIn | null }) =>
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

/**
 * The foot of the sidebar, 56 px: who the page is signed in as, by their GitHub picture and
 * name, over when the hub last answered, and a chevron that opens a menu to ask the hub again or
 * sign out. When the hub does not say who is signed in, it shows the hub instead.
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
        <FootMark user={signedInAs} />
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
        <MenuItem className={POPUP_ITEM} onSelect={onRefresh} value="refresh">
          Refresh
        </MenuItem>
        <MenuItem className={POPUP_ITEM} onSelect={onSignOut} value="sign-out">
          <span className="min-w-0 truncate">
            {signedInAs === null ? "Sign out" : `Sign out ${signedInAs.login}`}
          </span>
        </MenuItem>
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
      <MenuItem className={ACCOUNT_ITEM} onSelect={onRefresh} value="refresh">
        Refresh
      </MenuItem>
      <MenuItem className={ACCOUNT_ITEM} onSelect={onSignOut} value="sign-out">
        <span className="min-w-0 truncate">
          {signedInAs === null ? "Sign out" : `Sign out ${signedInAs.login}`}
        </span>
      </MenuItem>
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
  shortcut: string;
}

export const Sidebar = ({
  failing,
  now,
  onJump,
  onRefresh,
  onSignOut,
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
          projects={nav.projects ?? undefined}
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

"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { useId, useState, useSyncExternalStore } from "react";

import { SystemMark } from "@/components/brand";
import { POPUP, POPUP_ITEM } from "@/components/frame";
import {
  ChevronIcon,
  HubLogo,
  SidebarIcon,
  Solid,
  UpDownIcon,
} from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Search } from "@/components/search";
import { waitingCount } from "@/lib/agents";
import { SEVERITY_LABEL } from "@/lib/attention";
import type { Item as AttentionItem } from "@/lib/attention";
import type { SignedIn } from "@/lib/auth";
import { chordTo } from "@/lib/chords";
import { isTailscaleOnly, machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { hrefOf, scopedTo } from "@/lib/route";
import type { Route } from "@/lib/route";
import { sidePreference, toggleSide } from "@/lib/view";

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
    <button
      aria-keyshortcuts="["
      aria-label={label}
      className={`text-muted hover:text-fg hover:bg-fg/4 size-7 shrink-0 cursor-pointer place-items-center rounded-full transition-[color,background-color] duration-(--speed-quick) ${className || "hidden pointer-fine:grid"}`}
      onClick={toggleSide}
      type="button"
    >
      <SidebarIcon className="size-4" />
    </button>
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

const NESTED_MACHINES = 8;

const isCurrent = (route: Route, target: Route) => {
  if (target.kind === "activity") {
    return route.kind === "activity";
  }

  if (target.kind === "agents") {
    return route.kind === "agents";
  }

  if (target.kind === "machines") {
    return route.kind === "machines";
  }

  return hrefOf(route) === hrefOf(target);
};

interface Item {
  count?: number;
  icon: SolidName;
  label: string;
  to: Route;
  waiting?: number;
}

interface Group {
  items: readonly Item[];
  title: string | null;
}

const groupsOf = (machines: readonly Machine[]) => {
  const groups: Group[] = [
    {
      items: [
        { icon: "home", label: "Home", to: { kind: "overview" } },
        {
          count: machines.length,
          icon: "machines",
          label: "Machines",
          to: { kind: "machines", state: null },
        },
        { icon: "network", label: "Topology", to: { kind: "topology" } },
        {
          icon: "agents",
          label: "Agents",
          to: { kind: "agents", machine: null },
          waiting: waitingCount({ machines }),
        },
        {
          icon: "activity",
          label: "Activity",
          to: { kind: "activity", status: "all" },
        },
      ],
      title: null,
    },
    {
      items: [
        { icon: "api", label: "API", to: { kind: "api" } },
        { icon: "settings", label: "Settings", to: { kind: "settings" } },
      ],
      title: "Hub",
    },
  ];

  return groups;
};

const nestedOf = (machines: readonly Machine[], viewing: string | null) => {
  const first = machines
    .filter((machine) => !isTailscaleOnly(machine))
    .slice(0, NESTED_MACHINES);

  const shown = viewing === null ? null : machineNamed(machines, viewing);

  if (shown === null || first.includes(shown)) {
    return first;
  }

  return [...first.slice(0, NESTED_MACHINES - 1), shown];
};

const CLASSES = {
  count:
    "text-muted ml-auto text-xs tabular-nums pointer-fine:group-hover:hidden group-focus-visible:hidden",
  keys: "text-muted ml-auto hidden shrink-0 items-center gap-1 text-xs pointer-fine:group-hover:flex group-focus-visible:flex",
  group: "flex flex-col gap-px",
  link: "group text-sm font-medium text-muted aria-[current]:text-fg hover:text-fg aria-[current=page]:bg-fg/8 hover:bg-fg/4 flex h-7 min-w-0 items-center gap-2 rounded-chip px-2 pointer-coarse:h-11",
  list: "flex flex-col gap-4",
  title: "text-muted flex h-7 items-center px-2 text-xs font-medium",
  waiting:
    "bg-destructive/12 text-destructive ml-auto min-w-4 rounded-full px-1 text-center text-xs tabular-nums pointer-fine:group-hover:hidden group-focus-visible:hidden",
};

interface NestedProps {
  machines: readonly Machine[];
  marks: ReadonlyMap<string, AttentionItem>;
  onNavigate?: () => void;
  route: Route;
}

const NO_MARKS: ReadonlyMap<string, AttentionItem> = new Map();

const Needs = ({ item }: { item: AttentionItem | undefined }) =>
  item === undefined || item.severity === "info" ? null : (
    <span className="ml-auto flex shrink-0 items-center">
      <SeverityMark severity={item.severity} />
      <span className="sr-only">{`, ${SEVERITY_LABEL[item.severity]}`}</span>
    </span>
  );

const Nested = ({ machines, marks, onNavigate, route }: NestedProps) => {
  const viewing = route.kind === "machine" ? route.name : null;
  const shown = nestedOf(machines, viewing);
  const current = viewing === null ? null : machineNamed(machines, viewing);
  const [open, setOpen] = useState(true);
  const list = useId();

  return shown.length === 0 ? null : (
    <nav aria-label="Quick access" className={CLASSES.group}>
      <h2 className="flex">
        <button
          aria-controls={list}
          aria-expanded={open}
          className={`${CLASSES.title} group hover:text-fg flex cursor-pointer items-center gap-1`}
          onClick={() => {
            setOpen(!open);
          }}
          type="button"
        >
          Quick access
          <ChevronIcon className="size-3 shrink-0 rotate-90 transition-[rotate] duration-(--speed-turn) group-aria-expanded:rotate-180 motion-reduce:transition-none" />
        </button>
      </h2>
      <ul className={CLASSES.group} hidden={!open} id={list}>
        {shown.map((machine) => (
          <li className="min-w-0" key={machine.name}>
            <PageLink
              aria-current={machine === current ? "page" : undefined}
              className={CLASSES.link}
              href={hrefOf(
                route.kind === "machine"
                  ? scopedTo(route, machine.name)
                  : { kind: "machine", name: machine.name, tab: "overview" }
              )}
              onClick={onNavigate}
            >
              <SystemMark machine={machine} />
              <Clipped>{machine.name}</Clipped>
              {machine.state === "offline" ? (
                <>
                  <span className="sr-only">, </span>
                  <span className="ml-auto shrink-0 text-xs font-normal">
                    offline
                  </span>
                </>
              ) : (
                <Needs item={marks.get(machine.name)} />
              )}
            </PageLink>
          </li>
        ))}
        {machines.length > shown.length ? (
          <li>
            <PageLink
              className={CLASSES.link}
              href={hrefOf({ kind: "machines", state: null })}
              onClick={onNavigate}
            >
              {`All ${machines.length} machines`}
            </PageLink>
          </li>
        ) : null}
      </ul>
    </nav>
  );
};

const currentOf = (route: Route, to: Route) => {
  if (isCurrent(route, to)) {
    return "page";
  }

  return to.kind === "machines" && route.kind === "machine"
    ? "true"
    : undefined;
};

const KEY = "border-line rounded border px-1 font-sans";

const Keys = ({ to }: { to: Route }) => {
  const keys = chordTo(to);

  return keys === null ? null : (
    <span aria-hidden="true" className={CLASSES.keys}>
      <kbd className={KEY}>{keys[0]}</kbd>
      <kbd className={KEY}>{keys[1]}</kbd>
    </span>
  );
};

export interface NavProps {
  machines: readonly Machine[];
  /** The most urgent thing each machine has, by its name, which its row in the list marks. */
  marks?: ReadonlyMap<string, AttentionItem>;
  onNavigate?: () => void;
  route: Route;
}

/** Desktop and phone share the same pages and shortcuts. A shortcut preserves the current machine tab. */
export const Nav = ({
  machines,
  marks = NO_MARKS,
  onNavigate,
  route,
}: NavProps) => (
  <div className={CLASSES.list}>
    {groupsOf(machines).map(({ items, title }) => (
      <nav
        aria-label={title ?? "Pages"}
        className={CLASSES.group}
        key={title ?? "pages"}
      >
        {title === null ? null : <h2 className={CLASSES.title}>{title}</h2>}
        {items.map(({ count, icon, label, to, waiting = 0 }) => (
          <PageLink
            aria-current={currentOf(route, to)}
            aria-keyshortcuts={chordTo(to)?.join(" ")}
            className={CLASSES.link}
            href={hrefOf(to)}
            key={label}
            onClick={onNavigate}
          >
            <Solid className="size-3.5 shrink-0" name={icon} />
            {label}
            {count === undefined ? null : (
              <span className={CLASSES.count}>{count}</span>
            )}
            {waiting === 0 ? null : (
              <span className={CLASSES.waiting}>
                {waiting}
                <span className="sr-only"> waiting</span>
              </span>
            )}
            <Keys to={to} />
          </PageLink>
        ))}
      </nav>
    ))}
    <Nested
      machines={machines}
      marks={marks}
      onNavigate={onNavigate}
      route={route}
    />
  </div>
);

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
          Check again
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

const ACCOUNT_MARK = "size-5 shrink-0 rounded-full";

const AccountMark = ({ image }: { image: string | null }) =>
  image === null ? (
    <HubLogo className="size-4 shrink-0" />
  ) : (
    <Avatar className={`${ACCOUNT_MARK} overflow-hidden`}>
      <AvatarImage alt="" className="size-full object-cover" src={image} />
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
      className="hover:bg-fg/4 data-open:bg-fg/4 rounded-chip flex h-7 min-w-0 cursor-pointer items-center gap-2 px-2 text-left text-sm font-semibold transition-[background-color] duration-(--speed-quick)"
    >
      <AccountMark image={signedInAs?.image ?? null} />
      <span className="truncate">
        {signedInAs === null
          ? "devbox hub"
          : signedInAs.name || signedInAs.login}
      </span>
      {failing ? <SeverityMark severity="warning" /> : null}
      <ChevronIcon className="text-muted size-3 shrink-0 rotate-180" />
    </MenuTrigger>
    <MenuContent
      align="start"
      className={`${POPUP} max-w-52 outline-none`}
      side="bottom"
      sideOffset={6}
    >
      <MenuItem className={POPUP_ITEM} onSelect={onRefresh} value="refresh">
        Check again
      </MenuItem>
      <MenuItem className={POPUP_ITEM} onSelect={onSignOut} value="sign-out">
        <span className="min-w-0 truncate">
          {signedInAs === null ? "Sign out" : `Sign out ${signedInAs.login}`}
        </span>
      </MenuItem>
    </MenuContent>
  </Menu>
);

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
}: SidebarProps) => (
  <aside className="max-side:hidden sticky top-0 flex h-dvh flex-col pointer-fine:group-data-[side=folded]/shell:hidden">
    <div className="mt-2 flex h-14 shrink-0 items-center justify-between gap-2 px-3">
      <Account
        failing={failing}
        onRefresh={onRefresh}
        onSignOut={onSignOut}
        signedInAs={signedInAs}
        status={status}
      />
      <SideToggle />
    </div>
    <div className="px-3">
      <Search
        machines={nav.machines}
        now={now}
        onJump={onJump}
        shortcut={shortcut}
      />
    </div>
    <div className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto mask-[linear-gradient(to_bottom,transparent,black_0.75rem,black_calc(100%-3rem),transparent)] px-3 pt-3 pb-12">
      <Nav {...nav} />
    </div>
  </aside>
);

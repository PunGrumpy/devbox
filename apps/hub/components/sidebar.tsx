import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";

import { Dot, POPUP, POPUP_ITEM } from "@/components/frame";
import { HubLogo, Solid, UpDownIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Search } from "@/components/search";
import { waitingCount } from "@/lib/agents";
import { machineNamed } from "@/lib/machines";
import type { Machine } from "@/lib/machines";
import { hrefOf, scopedTo } from "@/lib/route";
import type { Route } from "@/lib/route";

export const Brand = () => (
  <div className="flex items-center gap-2.5">
    <HubLogo className="size-7" />
    <div className="text-nav">
      devbox <span className="text-soft">hub</span>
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
        { icon: "home", label: "Overview", to: { kind: "overview" } },
        {
          count: machines.length,
          icon: "machines",
          label: "Machines",
          to: { kind: "machines", state: null },
        },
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
  const first = machines.slice(0, NESTED_MACHINES);
  const shown = viewing === null ? null : machineNamed(machines, viewing);

  if (shown === null || first.includes(shown)) {
    return first;
  }

  return [...first.slice(0, NESTED_MACHINES - 1), shown];
};

const SIZES = {
  menu: {
    count: "text-nav text-muted ml-auto tabular-nums",
    group: "flex flex-col gap-1",
    link: "[&>svg]:size-5 [&>svg]:shrink-0 text-menu text-soft aria-[current]:text-ink hover:text-ink flex items-center gap-3 py-1 transition-[color] duration-(--speed-quick)",
    list: "flex flex-col gap-8",
    nest: "border-rule ml-2.5 flex flex-col border-l py-1 pl-5",
    row: "text-nav text-soft aria-[current=page]:text-ink hover:text-ink flex min-w-0 items-center gap-2.5 py-1.5 transition-[color] duration-(--speed-quick)",
    title: "text-nav text-muted pb-1",
    waiting:
      "bg-destructive text-paper text-nav ml-auto min-w-6 rounded-full px-2 text-center leading-6 tabular-nums",
  },
  side: {
    count: "text-muted ml-auto text-xs tabular-nums",
    group: "flex flex-col gap-1",
    link: "[&>svg]:size-4.5 [&>svg]:shrink-0 text-nav text-soft aria-[current]:bg-wash aria-[current]:text-ink hover:text-ink flex h-8 items-center gap-2.5 rounded-full px-2.5 transition-[color] duration-(--speed-quick)",
    list: "flex flex-col gap-4",
    nest: "border-rule ml-[1.1875rem] flex flex-col border-l pl-2.5",
    row: "text-nav text-soft aria-[current=page]:bg-wash aria-[current=page]:text-ink hover:text-ink flex h-7.5 min-w-0 items-center gap-2 rounded-full px-2.5 transition-[color] duration-(--speed-quick)",
    title:
      "text-muted px-2.5 pb-1 text-[0.6875rem] leading-normal tracking-[0.08em] uppercase",
    waiting:
      "bg-destructive text-paper ml-auto min-w-[1.125rem] rounded-full px-1.5 text-center text-xs/[1.125rem] tabular-nums",
  },
};

type Classes = (typeof SIZES)[keyof typeof SIZES];

interface NestedProps {
  classes: Classes;
  machines: readonly Machine[];
  onNavigate?: () => void;
  route: Route;
}

const Nested = ({ classes, machines, onNavigate, route }: NestedProps) => {
  const viewing = route.kind === "machine" ? route.name : null;
  const shown = nestedOf(machines, viewing);
  const current = viewing === null ? null : machineNamed(machines, viewing);

  return shown.length === 0 ? null : (
    <ul className={classes.nest}>
      {shown.map((machine) => (
        <li className="min-w-0" key={machine.name}>
          <PageLink
            aria-current={machine === current ? "page" : undefined}
            className={classes.row}
            href={hrefOf(
              route.kind === "machine"
                ? scopedTo(route, machine.name)
                : { kind: "machine", name: machine.name, tab: "overview" }
            )}
            onClick={onNavigate}
          >
            <Dot state={machine.state} />
            <Clipped>{machine.name}</Clipped>
          </PageLink>
        </li>
      ))}
      {machines.length > shown.length ? (
        <li>
          <PageLink
            className={`${classes.row} text-muted`}
            href={hrefOf({ kind: "machines", state: null })}
            onClick={onNavigate}
          >
            {`All ${machines.length} machines`}
          </PageLink>
        </li>
      ) : null}
    </ul>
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

export interface NavProps {
  machines: readonly Machine[];
  onNavigate?: () => void;
  route: Route;
}

/**
 * The hub's pages, as the sidebar and the phone's menu list them, each with its solid glyph. Under
 * Machines, the machines themselves on a tree line, each with its state; on a machine's page they
 * open the same tab for another, so the list does what a switch of machine would. The page that
 * shows is the current one; on a machine, Machines is marked as the section it is in.
 */
export const Nav = ({
  machines,
  onNavigate,
  route,
  size,
}: NavProps & { size: keyof typeof SIZES }) => {
  const classes = SIZES[size];

  return (
    <div className={classes.list}>
      {groupsOf(machines).map(({ items, title }) => (
        <nav
          aria-label={title ?? "Pages"}
          className={classes.group}
          key={title ?? "pages"}
        >
          {title === null ? null : <h2 className={classes.title}>{title}</h2>}
          {items.map(({ count, icon, label, to, waiting = 0 }) => (
            <div className="contents" key={label}>
              <PageLink
                aria-current={currentOf(route, to)}
                className={classes.link}
                href={hrefOf(to)}
                onClick={onNavigate}
              >
                <Solid name={icon} />
                {label}
                {count === undefined ? null : (
                  <span className={classes.count}>{count}</span>
                )}
                {waiting === 0 ? null : (
                  <span className={classes.waiting}>
                    {waiting}
                    <span className="sr-only"> waiting</span>
                  </span>
                )}
              </PageLink>
              {to.kind === "machines" ? (
                <Nested
                  classes={classes}
                  machines={machines}
                  onNavigate={onNavigate}
                  route={route}
                />
              ) : null}
            </div>
          ))}
        </nav>
      ))}
    </div>
  );
};

export interface FootProps {
  failing: boolean;
  onRefresh: () => void;
  onSignOut: () => void;
  /** The GitHub login the page is signed in as, or null with the hub token. */
  signedInAs: string | null;
  status: string;
}

/**
 * The foot of the sidebar, 56 px: the hub's round tile, its name over when it last answered, and
 * a chevron that opens a menu to ask the hub again or sign out.
 */
export const HubFoot = ({
  failing,
  onRefresh,
  onSignOut,
  signedInAs,
  status,
}: FootProps) => (
  <div className="border-rule-half flex h-14 shrink-0 items-center border-t px-2">
    <Menu>
      <MenuTrigger className="hover:bg-wash data-open:bg-wash press flex w-full min-w-0 cursor-pointer items-center gap-2.5 rounded-full py-1 pr-2.5 pl-1 text-left transition-[background-color] duration-(--speed-quick)">
        <span className="edge grid size-7 shrink-0 place-items-center rounded-full [--fill:var(--surface)]">
          <HubLogo className="size-4.5 shadow-none!" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="text-nav block">devbox hub</span>
          <span className="text-soft flex items-center gap-1.5 text-xs/normal tabular-nums">
            <span
              aria-hidden="true"
              className={`size-1.5 shrink-0 rounded-full ${failing ? "bg-accent" : "bg-soft"}`}
            />
            <span className="truncate">{status}</span>
          </span>
        </span>
        <UpDownIcon className="text-soft size-4 shrink-0" />
      </MenuTrigger>
      <MenuContent
        align="start"
        className={`${POPUP} outline-none`}
        side="top"
        sideOffset={6}
      >
        <MenuItem className={POPUP_ITEM} onSelect={onRefresh} value="refresh">
          Check again
        </MenuItem>
        <MenuItem className={POPUP_ITEM} onSelect={onSignOut} value="sign-out">
          {signedInAs === null ? "Sign out" : `Sign out ${signedInAs}`}
        </MenuItem>
      </MenuContent>
    </Menu>
  </div>
);

interface SidebarProps extends NavProps, FootProps {
  now: number;
  onJump: (to: Route) => void;
  shortcut: string;
}

/**
 * ServerOS's sidebar in Rex's colours: the brand in a 56 px row, the search, the pages with the
 * machines nested under Machines, and the hub's foot pinned to the bottom.
 */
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
  <aside className="max-side:hidden sticky top-0 flex h-dvh flex-col pt-2">
    <div className="flex h-14 shrink-0 items-center px-4">
      <Brand />
    </div>
    <div className="px-3 pt-0.5">
      <Search
        machines={nav.machines}
        now={now}
        onJump={onJump}
        shortcut={shortcut}
      />
    </div>
    <div className="min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto px-3 pt-2.5 pb-4">
      <Nav {...nav} size="side" />
    </div>
    <HubFoot
      failing={failing}
      onRefresh={onRefresh}
      onSignOut={onSignOut}
      signedInAs={signedInAs}
      status={status}
    />
  </aside>
);

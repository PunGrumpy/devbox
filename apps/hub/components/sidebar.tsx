import { Avatar, AvatarFallback, AvatarImage } from "@ui-sdk/react/avatar";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";

import { POPUP, POPUP_ITEM } from "@/components/frame";
import { HubLogo, Solid, UpDownIcon } from "@/components/icons";
import type { SolidName } from "@/components/icons";
import { SeverityMark } from "@/components/mark";
import { PageLink } from "@/components/page-link";
import { Clipped } from "@/components/popover";
import { Search } from "@/components/search";
import { waitingCount } from "@/lib/agents";
import type { SignedIn } from "@/lib/auth";
import { isTailscaleOnly, machineNamed } from "@/lib/machines";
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
        { icon: "home", label: "Home", to: { kind: "overview" } },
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
  count: "text-soft ml-auto text-xs tabular-nums",
  group: "flex flex-col gap-1",
  link: "[&>svg]:size-4.5 [&>svg]:shrink-0 text-nav text-soft aria-[current]:bg-wash aria-[current]:text-ink hover:text-ink flex h-8 items-center gap-2.5 rounded-full px-2.5 transition-[color] duration-(--speed-quick)",
  list: "flex flex-col gap-4",
  nest: "border-rule ml-[1.1875rem] flex flex-col border-l pl-2.5",
  row: "text-nav aria-[current=page]:bg-wash aria-[current=page]:text-ink hover:text-ink flex h-7.5 min-w-0 items-center gap-2 rounded-full px-2.5 transition-[color] duration-(--speed-quick)",
  title: "text-muted text-nav px-2.5 pb-1",
  waiting:
    "bg-destructive/12 text-destructive ml-auto min-w-[1.125rem] rounded-full px-1.5 text-center text-xs/[1.125rem] tabular-nums",
};

interface NestedProps {
  machines: readonly Machine[];
  onNavigate?: () => void;
  route: Route;
}

const Nested = ({ machines, onNavigate, route }: NestedProps) => {
  const viewing = route.kind === "machine" ? route.name : null;
  const shown = nestedOf(machines, viewing);
  const current = viewing === null ? null : machineNamed(machines, viewing);

  return shown.length === 0 ? null : (
    <ul className={CLASSES.nest}>
      {shown.map((machine) => (
        <li className="min-w-0" key={machine.name}>
          <PageLink
            aria-current={machine === current ? "page" : undefined}
            className={`${CLASSES.row} text-soft`}
            href={hrefOf(
              route.kind === "machine"
                ? scopedTo(route, machine.name)
                : { kind: "machine", name: machine.name, tab: "overview" }
            )}
            onClick={onNavigate}
          >
            <Clipped>{machine.name}</Clipped>
            {machine.state === "offline" ? (
              <>
                <span className="sr-only">, </span>
                <span className="ml-auto shrink-0 text-xs">offline</span>
              </>
            ) : null}
          </PageLink>
        </li>
      ))}
      {machines.length > shown.length ? (
        <li>
          <PageLink
            className={`${CLASSES.row} text-muted`}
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
export const Nav = ({ machines, onNavigate, route }: NavProps) => (
  <div className={CLASSES.list}>
    {groupsOf(machines).map(({ items, title }) => (
      <nav
        aria-label={title ?? "Pages"}
        className={CLASSES.group}
        key={title ?? "pages"}
      >
        {title === null ? null : <h2 className={CLASSES.title}>{title}</h2>}
        {items.map(({ count, icon, label, to, waiting = 0 }) => (
          <div className="contents" key={label}>
            <PageLink
              aria-current={currentOf(route, to)}
              className={CLASSES.link}
              href={hrefOf(to)}
              onClick={onNavigate}
            >
              <Solid name={icon} />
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
            </PageLink>
            {to.kind === "machines" ? (
              <Nested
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
      <HubLogo className="size-4.5 shadow-none!" />
    </span>
  ) : (
    <Avatar className="bg-wash grid size-7 shrink-0 place-items-center overflow-hidden rounded-full outline outline-1 -outline-offset-1 outline-black/10 dark:outline-white/10">
      {user.image === null ? null : (
        <AvatarImage
          alt=""
          className="size-full object-cover"
          src={user.image}
        />
      )}
      <AvatarFallback className="text-soft text-xs uppercase">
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
  <div className="border-rule-half flex h-14 shrink-0 items-center border-t px-2">
    <Menu>
      <MenuTrigger className="hover:bg-wash data-open:bg-wash rounded-panel flex w-full min-w-0 cursor-pointer items-center gap-2.5 py-1.5 pr-2.5 pl-1.5 text-left transition-[background-color] duration-(--speed-quick)">
        <FootMark user={signedInAs} />
        <span className="min-w-0 flex-1">
          <span className="text-nav block truncate">
            {signedInAs === null
              ? "devbox hub"
              : signedInAs.name || signedInAs.login}
          </span>
          <span className="text-soft flex items-center gap-1.5 text-xs/normal tabular-nums">
            {failing ? <SeverityMark severity="warning" /> : null}
            <span className="truncate">{status}</span>
          </span>
        </span>
        <UpDownIcon className="text-soft size-4 shrink-0" />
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
      <Nav {...nav} />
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

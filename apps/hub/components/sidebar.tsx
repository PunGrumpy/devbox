import type { ReactNode } from "react";

import { Dot } from "@/components/frame";
import {
  ActivityIcon,
  AgentsIcon,
  ApiIcon,
  HubLogo,
  MachinesIcon,
  OverviewIcon,
  SettingsIcon,
} from "@/components/icons";
import { Search } from "@/components/search";
import { waitingCount } from "@/lib/agents";
import { STATE_LABEL, STATES } from "@/lib/machines";
import type { Machine, MachineState } from "@/lib/machines";
import { hrefOf } from "@/lib/route";
import type { Route } from "@/lib/route";

export const Brand = () => (
  <div className="flex items-center gap-2.5">
    <HubLogo className="size-8" />
    <div>
      <b className="text-sm font-normal tracking-[-0.01em]">devbox</b>
      <span className="text-soft block text-xs/[1.2]">hub</span>
    </div>
  </div>
);

const isCurrent = (route: Route, target: Route) => {
  if (target.kind === "activity") {
    return route.kind === "activity";
  }

  if (target.kind === "agents") {
    return route.kind === "agents";
  }

  if (target.kind === "machines" && target.state === null) {
    return (
      route.kind === "machine" ||
      (route.kind === "machines" && route.state === null)
    );
  }

  return hrefOf(route) === hrefOf(target);
};

interface Item {
  count?: number;
  icon: ReactNode;
  label: string;
  to: Route;
  waiting?: number;
}

interface Group {
  items: readonly Item[];
  title: string | null;
}

const groupsOf = (
  machines: readonly Machine[],
  counts: Record<MachineState, number>
) => {
  const groups: Group[] = [
    {
      items: [
        { icon: <OverviewIcon />, label: "Overview", to: { kind: "overview" } },
        {
          count: machines.length,
          icon: <MachinesIcon />,
          label: "Machines",
          to: { kind: "machines", state: null },
        },
        {
          icon: <AgentsIcon />,
          label: "Agents",
          to: { kind: "agents", machine: null },
          waiting: waitingCount({ machines }),
        },
        {
          icon: <ActivityIcon />,
          label: "Activity",
          to: { kind: "activity", machine: null, status: "all" },
        },
      ],
      title: null,
    },
    {
      items: STATES.map((state) => ({
        count: counts[state],
        icon: <Dot state={state} />,
        label: STATE_LABEL[state],
        to: { kind: "machines", state },
      })),
      title: "State",
    },
    {
      items: [
        { icon: <ApiIcon />, label: "API", to: { kind: "api" } },
        { icon: <SettingsIcon />, label: "Settings", to: { kind: "settings" } },
      ],
      title: "Hub",
    },
  ];

  return groups;
};

const SIZES = {
  menu: {
    count: "text-nav text-muted ml-auto tabular-nums",
    group: "flex flex-col gap-1",
    link: "[&>svg]:size-5 [&>svg]:shrink-0 text-menu text-soft aria-[current=page]:text-ink hover:text-ink flex items-center gap-3 py-1 transition-[color] duration-100",
    list: "flex flex-col gap-8",
    title: "text-nav text-muted pb-1",
    waiting:
      "bg-destructive text-paper text-nav ml-auto min-w-6 rounded-full px-2 text-center leading-6 tabular-nums",
  },
  side: {
    count: "text-muted ml-auto text-xs tabular-nums",
    group: "flex flex-col gap-px",
    link: "[&>svg]:size-[15px] [&>svg]:shrink-0 text-soft aria-[current=page]:bg-wash aria-[current=page]:text-ink hover:text-ink flex items-center gap-2 rounded-lg px-2 py-[0.3125rem] text-sm/normal tracking-[-0.01em] transition-[color] duration-100",
    list: "flex flex-col gap-5",
    title: "text-muted px-2 pb-1 text-xs/normal",
    waiting:
      "bg-destructive text-paper ml-auto min-w-[1.125rem] rounded-full px-1.5 text-center text-xs/[1.125rem] tabular-nums",
  },
};

export interface NavProps {
  counts: Record<MachineState, number>;
  machines: readonly Machine[];
  onNavigate?: () => void;
  route: Route;
}

export const Nav = ({
  counts,
  machines,
  onNavigate,
  route,
  size,
}: NavProps & { size: keyof typeof SIZES }) => {
  const classes = SIZES[size];

  return (
    <div className={classes.list}>
      {groupsOf(machines, counts).map(({ items, title }) => (
        <nav
          aria-label={title ?? "Pages"}
          className={classes.group}
          key={title ?? "pages"}
        >
          {title === null ? null : <h2 className={classes.title}>{title}</h2>}
          {items.map(({ count, icon, label, to, waiting = 0 }) => (
            <a
              aria-current={isCurrent(route, to) ? "page" : undefined}
              className={classes.link}
              href={hrefOf(to)}
              key={label}
              onClick={onNavigate}
            >
              {icon}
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
            </a>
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
  status: string;
}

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
  status,
  ...nav
}: SidebarProps) => (
  <aside className="max-side:hidden sticky top-0 flex h-dvh [scrollbar-width:none] flex-col gap-5 overflow-y-auto pt-5 pr-3 pb-4 pl-5">
    <Brand />
    <Search
      machines={nav.machines}
      now={now}
      onJump={onJump}
      shortcut={shortcut}
    />
    <Nav {...nav} size="side" />
    <div className="text-soft mt-auto flex flex-col items-start gap-1 px-2 text-xs/normal">
      <button
        className="hover:text-ink flex cursor-pointer items-center gap-1.5 text-left tabular-nums transition-[color] duration-100"
        onClick={onRefresh}
        type="button"
      >
        <span
          aria-hidden="true"
          className={`size-1.5 shrink-0 rounded-full ${failing ? "bg-rule" : "bg-accent"}`}
        />
        {status}
      </button>
      <button
        className="hover:text-ink cursor-pointer text-left transition-[color] duration-100"
        onClick={onSignOut}
        type="button"
      >
        Sign out
      </button>
    </div>
  </aside>
);

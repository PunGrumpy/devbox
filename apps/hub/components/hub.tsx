"use client";

import "@/lib/no-eval";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode, RefObject } from "react";

import { AddDialogs } from "@/components/adding";
import { BackupSetup } from "@/components/backup-setup";
import { FleetBackups } from "@/components/backups";
import { Databases } from "@/components/databases";
import { Factory } from "@/components/factory";
import { QUIET_LINK, SHEET } from "@/components/frame";
import { useChords, useHeldKey } from "@/components/go-keys";
import { ChevronIcon, HubLogo } from "@/components/icons";
import { Invited } from "@/components/invited";
import { LoginGate } from "@/components/login";
import { NeedsALook } from "@/components/look";
import { useLooks } from "@/components/looks";
import type { Day } from "@/components/machine-card";
import { MachineView } from "@/components/machine-view";
import { SeverityMark } from "@/components/mark";
import { Marketplace } from "@/components/marketplace";
import { Menu } from "@/components/menu";
import { NewMachine } from "@/components/new-machine";
import { NewMenu } from "@/components/new-menu";
import { PageLink } from "@/components/page-link";
import {
  MachineList,
  NoMachines,
  NoSuchMachine,
  Overview,
  Refresh,
  TopRefresh,
} from "@/components/pages";
import { Clipped } from "@/components/popover";
import { ProjectActions } from "@/components/project";
import { Projects } from "@/components/projects";
import type { ProjectsRoute } from "@/components/projects";
import { Settings } from "@/components/settings";
import { Setups } from "@/components/setups";
import { Shell, SideEdge, SideOpener } from "@/components/side-fold";
import { Sidebar, Wordmark } from "@/components/sidebar";
import { HubSkeleton } from "@/components/skeleton";
import { Storage } from "@/components/storage";
import { SubjectMark } from "@/components/subject-mark";
import { Switcher } from "@/components/switcher";
import { HubActivity } from "@/components/timeline";
import { TopologyPage } from "@/components/topology-page";
import { UnwrittenSecrets } from "@/components/unwritten";
import { usePlaces } from "@/components/use-places";
import { accessStore } from "@/lib/access-store";
import { reachOf } from "@/lib/actions";
import { addingStore } from "@/lib/adding";
import { offerToAgents } from "@/lib/agent";
import { agentTokensStore } from "@/lib/agent-tokens-store";
import { attention, worstOf } from "@/lib/attention";
import type { SignedIn } from "@/lib/auth";
import { connectionsStore } from "@/lib/connections-store";
import { isDatabase } from "@/lib/databases";
import { setNames } from "@/lib/dotfiles-names";
import { daemonHubOf } from "@/lib/host";
import { loadIcons } from "@/lib/icon-store";
import { inviteLink } from "@/lib/invite-link";
import { invitesStore } from "@/lib/invites-store";
import { latencyBands, latencyPercentiles } from "@/lib/latency";
import { urgentCount } from "@/lib/look";
import {
  ago,
  hostnameIn,
  isSampled,
  latencyNote,
  machineNamed,
  strayTunnels,
  waiting,
} from "@/lib/machines";
import type { Machine, Made, Snapshot } from "@/lib/machines";
import { madeInvitesStore } from "@/lib/made-invites";
import { getServerMe, meStore } from "@/lib/me-store";
import { RoleContext, useMay } from "@/lib/my-role";
import { noticePlacesStore } from "@/lib/notice-places-store";
import {
  focusFollowed,
  goneLink,
  isFocusFree,
  noteMachine,
} from "@/lib/page-focus";
import type { FollowedLink } from "@/lib/page-focus";
import { refreshParts } from "@/lib/part-refresh";
import { peopleStore } from "@/lib/people-store";
import { isThing, placeLabelOf } from "@/lib/places";
import { PlacesContext } from "@/lib/places-around";
import { isProject } from "@/lib/projects";
import {
  getServerProjects,
  NO_PROJECTS,
  projectsStore,
} from "@/lib/projects-store";
import type { ProjectsState } from "@/lib/projects-store";
import { latencyReadouts } from "@/lib/readout";
import { recordStore } from "@/lib/record-store";
import type { Role } from "@/lib/roles";
import {
  hasActions,
  hrefOf,
  isBackups,
  isDatabases,
  isSetups,
  parseRoute,
  router,
  setupPageOf,
} from "@/lib/route";
import type {
  BackupsRoute,
  DatabasesRoute,
  Route,
  SetupsRoute,
} from "@/lib/route";
import { remember } from "@/lib/same";
import { anchorOf, offersOf } from "@/lib/search";
import { fleetSkills } from "@/lib/setup";
import { siblingsOf } from "@/lib/siblings";
import type { Fleet } from "@/lib/siblings";
import { stepsOf } from "@/lib/steps";
import type { Step } from "@/lib/steps";
import {
  getHubState,
  getNow,
  getServerHubState,
  getServerNow,
  refresh,
  signOut,
  subscribe,
} from "@/lib/store";
import type { HubStatus } from "@/lib/store";
import { DEFAULT_SORT, tableRows } from "@/lib/table";
import type { Row, Sort } from "@/lib/table";
import { followTheme } from "@/lib/theme";
import { machineUsage } from "@/lib/usage";

const getShortcut = () =>
  /Macintosh|Mac OS X/u.test(navigator.userAgent) ? "⌘K" : "Ctrl K";

const getServerShortcut = () => "Ctrl K";

const statusText = (snapshot: Snapshot, status: HubStatus, now: number) => {
  const checked = ago(snapshot.generatedAt, now);

  return status === "not-answering"
    ? `Not answering, checked ${checked}`
    : `Checked ${checked}`;
};

const dayOf = (snapshot: Snapshot, { name }: Machine, rows: readonly Row[]) => {
  const { history } = snapshot;
  const samples = history.latency[name] ?? [];

  return {
    month: rows.find(({ machine }) => machine.name === name)?.month,
    latency: {
      bands: latencyBands([samples], history.sampleSeconds),
      note: latencyNote(history, [name]),
      percentiles: latencyPercentiles(samples),
      readouts: latencyReadouts(snapshot, [name]),
    },
    sampled: isSampled(history.states[name] ?? ""),
  } satisfies Day;
};

const onRefresh = async () => {
  await Promise.all([
    refresh(),
    projectsStore.refresh(),
    recordStore.refresh(),
    peopleStore.refresh(),
    invitesStore.refresh(),
    accessStore.refresh(),
    agentTokensStore.refresh(),
    noticePlacesStore.refresh(),
    meStore.refresh(),
    refreshParts(),
  ]);
};

const onAskProjects = () => {
  void projectsStore.refresh();
};

const jump = (to: Route) => {
  router.navigate(to);
};

const CONTENT = "content";

const MINUTE_MS = 60_000;

const HUB_TITLE = "devbox hub";

const SkipLink = () => (
  <a
    className="bg-surface border-line text-fg fixed top-2 left-2 z-50 flex h-8 -translate-y-16 items-center rounded-full border px-4 text-sm focus-visible:translate-y-0"
    href={`#${CONTENT}`}
    onClick={(event) => {
      event.preventDefault();
      document.querySelector<HTMLElement>(`#${CONTENT}`)?.focus();
    }}
  >
    Skip to content
  </a>
);

const STEP_LINK =
  "text-muted hover:text-fg transition-[color] duration-(--speed-quick)";

const StepText = ({ step }: { step: Step }) => {
  const text = (
    <>
      {step.subject === undefined ? null : (
        <SubjectMark subject={step.subject} />
      )}
      <Clipped>{step.label}</Clipped>
    </>
  );

  const shown =
    step.href === null ? (
      <span
        aria-current="page"
        className="text-fg flex min-w-0 items-center gap-2"
      >
        {text}
      </span>
    ) : (
      <PageLink
        className={`${STEP_LINK} relative flex min-w-0 items-center gap-2 after:absolute after:-inset-x-1 after:-inset-y-2 pointer-coarse:after:-inset-y-3`}
        href={step.href}
      >
        {text}
      </PageLink>
    );

  return step.title === true ? (
    <h1 className="flex min-w-0">{shown}</h1>
  ) : (
    shown
  );
};

const NO_FLEET: Fleet = { machines: [] };

interface CrumbProps {
  route: Route;
  /** What the page can switch between, or nothing when left out. */
  fleet?: Fleet;
  /** The machine the page shows or is scoped to, as the hub knows it, or null. */
  viewing: Machine | null;
}

const useSetNames = () =>
  useSyncExternalStore(
    setNames.subscribe,
    setNames.getState,
    setNames.getServerState
  );

const roomFor = ({ href }: Step, index: number) => {
  if (index === 0 && href !== null) {
    return "shrink-0 max-[22.5rem]:hidden";
  }

  return index === 2 ? "shrink-0" : "min-w-0";
};

/**
 * Where the page sits, in the top bar: the hub's tile and devbox, then the section, then on a
 * machine, a project or a database its mark and name, a way to another one, and which of its places
 * shows. On a phone what is under a section starts at the section, since the menu beside it leads
 * Home and the name needs the room, and the bar under it says the place. The section's or the
 * thing's name is the page's one title.
 */
export const Crumb = ({ fleet = NO_FLEET, route, viewing }: CrumbProps) => {
  const siblings = siblingsOf(route, fleet);

  const steps: readonly Step[] = stepsOf(route, viewing, {
    ...fleet,
    sets: useSetNames(),
  });

  const deep = steps.length > 1;

  const place =
    isThing(route) && steps.at(-1)?.title === true ? placeLabelOf(route) : null;

  return (
    <nav aria-label="Breadcrumb" className="min-w-0">
      <ol className="side:text-nav side:font-medium flex min-w-0 items-center gap-2 text-sm whitespace-nowrap">
        <li className={`flex shrink-0 ${deep ? "max-side:hidden" : ""}`}>
          <PageLink
            className={`${STEP_LINK} relative flex items-center gap-2 after:absolute after:-inset-1 pointer-coarse:after:-inset-4`}
            href={hrefOf({ kind: "overview" })}
          >
            <HubLogo className="size-4" />
            <span className="max-side:sr-only">devbox</span>
          </PageLink>
        </li>
        {steps.map((step, index) => (
          <li
            className={`flex items-center gap-2 ${roomFor(step, index)}`}
            key={step.label}
          >
            <ChevronIcon
              className={`text-muted size-3 shrink-0 rotate-90 ${deep && index === 0 ? "max-side:hidden" : ""}`}
            />
            <StepText step={step} />
          </li>
        ))}
        {siblings.length === 0 ? null : (
          <li className="-ml-1 flex shrink-0">
            <Switcher of={route.kind} siblings={siblings} />
          </li>
        )}
        {place === null ? null : (
          <li
            className="max-side:hidden flex shrink-0 items-center gap-2"
            data-place
          >
            <ChevronIcon className="text-muted size-3 shrink-0 rotate-90" />
            {place}
          </li>
        )}
      </ol>
    </nav>
  );
};

const isSamePage = (left: Route, route: Route) => {
  if (left.kind === "project" && route.kind === "project") {
    return isProject(left, route);
  }

  if (left.kind === "database" && route.kind === "database") {
    return isDatabase(left, route);
  }

  if (
    left.kind === route.kind &&
    (route.kind === "agents" || route.kind === "topology")
  ) {
    return true;
  }

  if (isSetups(left) && isSetups(route)) {
    return setupPageOf(left) === setupPageOf(route);
  }

  return (
    left.kind === "machine" &&
    route.kind === "machine" &&
    left.name === route.name
  );
};

const isOpenedBy = (route: Route, { href }: FollowedLink) =>
  hrefOf(route) === href || isSamePage(route, parseRoute(href));

const usePlaceOnRoute = (route: Route) => {
  const last = useRef<Route | null>(null);
  const followed = useRef(new Map<string, FollowedLink>());

  useLayoutEffect(() => {
    const left = last.current;
    last.current = route;
    noteMachine(route.kind === "machine" ? route.name : null);

    if (left !== null && isSamePage(left, route)) {
      return () => null;
    }

    const link = goneLink();

    if (left !== null && link !== null) {
      followed.current.set(hrefOf(left), link);
    }

    const row =
      left?.kind === "machine" && route.kind !== "machine"
        ? document.querySelector(`#${CSS.escape(anchorOf(left.name))}`)
        : null;

    if (row === null) {
      window.scrollTo(0, 0);
    } else {
      row.scrollIntoView({ block: "center" });
    }

    if (left === null || !isFocusFree()) {
      return () => null;
    }

    const place = row?.querySelector("a") ?? null;
    const back = followed.current.get(hrefOf(route));

    if (place === null && back !== undefined && isOpenedBy(left, back)) {
      return focusFollowed(back);
    }

    const content = document.querySelector<HTMLElement>(`#${CONTENT}`);

    (place ?? content)?.focus({ preventScroll: true });

    return () => null;
  }, [route]);
};

interface StillSignedInProps {
  known: boolean;
  notice: RefObject<HTMLDivElement | null>;
  onAgain: () => Promise<void>;
}

const StillSignedIn = ({ known, notice, onAgain }: StillSignedInProps) => (
  <div
    className="edge rounded-panel side:mx-6 side:mt-6 side:scroll-mt-6 mx-4 mt-4 flex scroll-mt-18 flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 text-sm [--fill:var(--hover)]"
    ref={notice}
    role="alert"
  >
    <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-4">
      <SeverityMark severity="warning" />
      <p>
        {known
          ? "The hub did not sign you out."
          : "The hub may not have signed you out."}{" "}
        <span className="text-muted">
          {known
            ? "This browser can still open it."
            : "This browser may still open it."}
        </span>
      </p>
    </div>
    <Refresh label="Sign out again" onRefresh={onAgain} />
  </div>
);

const Stale = ({ checked }: { checked: string }) => (
  <output className="stale edge rounded-panel sticky bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 text-sm [--fill:var(--hover)]">
    <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-4">
      <SeverityMark severity="warning" />
      <p>
        The hub stopped answering.{" "}
        <span className="text-muted">{`What you see is from ${checked}.`}</span>
      </p>
    </div>
    <Refresh label="Try again" onRefresh={onRefresh} />
  </output>
);

const Strays = ({ tunnels }: { tunnels: readonly Made[] }) => {
  const may = useMay();

  return (
    <output className="edge rounded-panel flex flex-wrap items-center gap-x-4 gap-y-2 py-3 pr-3 pl-4 text-sm [--fill:var(--hover)]">
      <div className="flex min-w-0 flex-[1_1_16rem] items-start gap-4">
        <SeverityMark severity="warning" />
        <p className="min-w-0 wrap-anywhere">
          {`${tunnels.map(hostnameIn).join(", ")} may still answer on the internet.`}
        </p>
      </div>
      {may("take-down") ? (
        <PageLink
          className={QUIET_LINK}
          href={hrefOf({ entry: "cloudflare", kind: "marketplace" })}
        >
          Take it down
        </PageLink>
      ) : null}
    </output>
  );
};

type MachineRoute = Extract<Route, { kind: "machine" }>;

interface PageProps {
  snapshot: Snapshot;
  status: HubStatus;
}

const PROJECTS_PAGES: ReadonlySet<Route["kind"]> = new Set([
  "domains",
  "project",
  "project-form",
  "projects",
  "releases",
]);

const isProjects = (route: Route): route is ProjectsRoute =>
  PROJECTS_PAGES.has(route.kind);

interface DeployedProps {
  now: number;
  route: DatabasesRoute | ProjectsRoute;
  snapshot: Snapshot;
  state: ProjectsState;
}

const Deployed = ({ now, route, snapshot, state }: DeployedProps) => {
  const shared = {
    hub: daemonHubOf(snapshot.enroll, snapshot.key),
    onRetry: onAskProjects,
    now,
    state,
  };

  return isDatabases(route) ? (
    <Databases {...shared} machines={snapshot.machines} route={route} />
  ) : (
    <Projects {...shared} route={route} snapshot={snapshot} />
  );
};

interface BackupsProps {
  now: number;
  projects: ProjectsState;
  route: BackupsRoute;
  snapshot: Snapshot;
}

const Backups = ({ now, projects, route, snapshot }: BackupsProps) =>
  route.kind === "backups" ? (
    <FleetBackups
      now={now}
      onRetry={onAskProjects}
      projects={projects}
      snapshot={snapshot}
    />
  ) : (
    <BackupSetup
      key={route.machine ?? ""}
      machine={route.machine}
      machines={snapshot.machines}
    />
  );

const useLeaving = () => {
  const [refusals, setRefusals] = useState(0);
  const notice = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (refusals > 0) {
      notice.current?.scrollIntoView({ block: "nearest" });
    }
  }, [refusals]);

  return {
    leave: async () => {
      const left = await signOut();
      setRefusals((before) => (left ? 0 : before + 1));
    },
    notice,
    refusals,
  };
};

const useTitle = (route: Route, viewing: Machine | null) => {
  const sets = useSetNames();
  const last = stepsOf(route, viewing, { machines: [], sets }).at(-1);
  const title = `${last?.label} · ${HUB_TITLE}`;

  useEffect(() => {
    document.title = title;

    return () => {
      document.title = HUB_TITLE;
    };
  }, [title]);
};

interface SetUpProps {
  now: number;
  route: Extract<Route, { kind: "provision" }> | SetupsRoute;
  snapshot: Snapshot;
}

const SetUp = ({
  now,
  route,
  snapshot: { enroll, key: hubKey, machines },
}: SetUpProps) =>
  route.kind === "provision" ? (
    <NewMachine
      box={route.box}
      enroll={enroll}
      hubKey={hubKey}
      machines={machines}
      way={route.way}
    />
  ) : (
    <Setups
      machines={machines}
      now={now}
      route={route}
      trust={{ hubKey, hub: daemonHubOf(enroll, hubKey) }}
    />
  );

const needsMachines = (route: Route) =>
  isBackups(route) ||
  isDatabases(route) ||
  ["agents", "look", "storage", "topology"].includes(route.kind);

const useRows = (snapshot: Snapshot) =>
  useMemo(
    () => tableRows(snapshot, Date.parse(snapshot.generatedAt)),
    [snapshot]
  );

interface OneMachineProps extends Pick<
  Parameters<typeof MachineView>[0],
  "items" | "layout" | "now"
> {
  picked: ReturnType<typeof usePlaces>["picked"];
  route: MachineRoute;
  rows: ReturnType<typeof tableRows>;
  snapshot: Snapshot;
  viewing: Machine | null;
}

const OneMachine = ({
  items,
  layout,
  now,
  picked,
  route: { name, tab },
  rows,
  snapshot,
  viewing,
}: OneMachineProps) => {
  const { cloudflare, enroll, key: hubKey, latest, machines } = snapshot;

  const day = useMemo(
    () => (viewing === null ? null : dayOf(snapshot, viewing, rows)),
    [rows, snapshot, viewing]
  );

  if (viewing === null || day === null) {
    return layout(null, <NoSuchMachine name={name} />);
  }

  return (
    <MachineView
      {...day}
      cloudflare={cloudflare}
      enroll={enroll}
      fleet={fleetSkills(machines)}
      hubKey={hubKey}
      items={items.filter(({ machine }) => machine === viewing.name)}
      key={viewing.name}
      latest={latest.t3}
      latestT3os={latest.t3os}
      layout={layout}
      machine={viewing}
      machines={machines}
      now={now}
      outages={snapshot.outages}
      tab={tab}
      unit={picked.unit}
      user={picked.user}
      usage={machineUsage(snapshot, viewing.name)}
    />
  );
};

interface HubPageProps extends PageProps {
  /** What the hub deploys, or that it deploys nothing when left out. */
  projects?: ProjectsState;
  route: Route;
  user?: SignedIn | null;
}

/** The signed-in hub at one address: the sidebar, the top bar, and the page the route names. */
export const HubPage = ({
  projects = NO_PROJECTS,
  route,
  snapshot,
  status,
  user = null,
}: HubPageProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);

  const shortcut = useSyncExternalStore(
    subscribe,
    getShortcut,
    getServerShortcut
  );

  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const { leave, notice, refusals } = useLeaving();
  const { generatedAt, machines } = snapshot;

  const minute = Math.round(now / MINUTE_MS) * MINUTE_MS;

  const rows = useRows(snapshot);

  const items = useMemo(() => attention(snapshot, minute), [minute, snapshot]);

  const viewing =
    route.kind === "machine" ? machineNamed(machines, route.name) : null;

  const scoped =
    route.kind === "agents" && route.machine !== null
      ? machineNamed(machines, route.machine)
      : viewing;

  usePlaceOnRoute(route);
  useChords();
  useHeldKey();

  useTitle(route, viewing);

  useLayoutEffect(() => {
    router.tidy(route);
    addingStore.close();
  }, [route]);

  const marks = useMemo(() => worstOf(items), [items]);
  const reach = useMemo(() => reachOf(snapshot), [snapshot]);
  const strays = strayTunnels(snapshot);

  const onSignOut = () => {
    void leave();
  };

  const deploys = projects.phase !== "absent";

  const role = user?.role;
  const looks = useLooks(snapshot, items, projects, { now: minute, role });

  const offers = useMemo(() => offersOf({ deploys }, role), [deploys, role]);

  const { picked, placesAt } = usePlaces(route, items, projects, snapshot);
  const fleet = { machines, marks, projects: projects.projects };

  const around = isThing(route)
    ? { shown: placesAt(route), siblings: siblingsOf(route, fleet) }
    : null;

  const nav = {
    projects: projects.projects ?? (projects.phase === "failed" ? [] : null),
    status: statusText(snapshot, status, now),
    looks: looks.length,
    urgent: urgentCount(looks),
    signedInAs: user,
    machines,
    offers,
    onRefresh,
    onSignOut,
    placesAt,
    route,
  };

  const panel = {
    onSort: setSort,
    marks,
    now,
    reach,
    sort,
  };

  const page = () => {
    if (machines.length === 0 && needsMachines(route)) {
      return <NoMachines />;
    }

    if (route.kind === "machines") {
      return <MachineList {...panel} rows={rows} state={route.state} />;
    }

    if (route.kind === "look") {
      return <NeedsALook {...panel} looks={looks} />;
    }

    if (route.kind === "activity") {
      return (
        <HubActivity
          machines={machines}
          now={now}
          projects={projects.projects ?? []}
          show={route.show}
        />
      );
    }

    if (route.kind === "agents") {
      return (
        <Factory
          machines={machines}
          now={minute}
          readAt={generatedAt}
          route={route}
        />
      );
    }

    if (route.kind === "storage") {
      return <Storage machines={machines} now={minute} />;
    }

    if (route.kind === "marketplace") {
      return (
        <Marketplace
          looks={looks}
          now={now}
          route={route}
          snapshot={snapshot}
        />
      );
    }

    if (isSetups(route) || route.kind === "provision") {
      return <SetUp now={now} route={route} snapshot={snapshot} />;
    }

    if (isDatabases(route) || isProjects(route)) {
      return (
        <Deployed
          now={now}
          route={route}
          snapshot={snapshot}
          state={projects}
        />
      );
    }

    if (isBackups(route)) {
      return (
        <Backups
          now={now}
          projects={projects}
          route={route}
          snapshot={snapshot}
        />
      );
    }

    if (route.kind === "topology") {
      return (
        <TopologyPage
          machines={machines}
          phase={projects.phase}
          pick={route.pick}
          projects={projects.projects}
          snapshot={snapshot}
        />
      );
    }

    if (route.kind === "settings") {
      return (
        <Settings
          offers={offers}
          onSignOut={onSignOut}
          search={shortcut}
          section={route.section}
          user={user}
        />
      );
    }

    return (
      <Overview
        {...panel}
        looks={looks}
        items={items}
        rows={rows}
        tailscale={snapshot.tailscale}
      />
    );
  };

  const layout = (actions: ReactNode, content: ReactNode) => (
    <main
      className={`group/page ${SHEET} outline-none`}
      id={CONTENT}
      tabIndex={-1}
    >
      <div className="border-line side:h-11 side:pr-2 side:pl-4 pointer-fine:side:group-data-[side=folded]/shell:pl-2 bg-page sticky top-0 z-20 flex h-14 items-center gap-2 border-b pr-4 pl-12">
        <SideOpener {...nav} />
        <Crumb fleet={fleet} route={route} viewing={scoped} />
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <TopRefresh onRefresh={onRefresh} status={nav.status} />
          {actions}
          <NewMenu
            className={hasActions(route) ? "max-side:hidden" : ""}
            offers={offers}
            onJump={jump}
          />
        </div>
      </div>
      {refusals > 0 ? (
        <StillSignedIn
          known={status !== "not-answering"}
          notice={notice}
          onAgain={leave}
        />
      ) : null}
      <div className="side:[--page-x:1.5rem] side:[--page-y:1.5rem] side:pb-8 flex w-full flex-col gap-4 px-(--page-x) pt-(--page-y) pb-4 [--page-x:1rem] [--page-y:1rem]">
        <UnwrittenSecrets />
        {strays.length === 0 ? null : <Strays tunnels={strays} />}
        <PlacesContext value={around}>{content}</PlacesContext>
        {status === "not-answering" ? (
          <Stale checked={ago(snapshot.generatedAt, now)} />
        ) : null}
      </div>
    </main>
  );

  return (
    <Shell>
      <SkipLink />
      <SideEdge />
      <Sidebar
        {...nav}
        failing={status === "not-answering"}
        now={now}
        onJump={jump}
        shortcut={shortcut}
      />
      <Menu
        {...nav}
        failing={status === "not-answering"}
        now={now}
        onJump={jump}
      />
      {route.kind === "machine" ? (
        <OneMachine
          items={items}
          layout={layout}
          now={now}
          picked={picked}
          route={route}
          rows={rows}
          snapshot={snapshot}
          viewing={viewing}
        />
      ) : (
        layout(
          <ProjectActions
            machines={machines}
            projects={projects.projects}
            route={route}
          />,
          page()
        )
      )}
      <AddDialogs now={now} projects={projects} snapshot={snapshot} />
    </Shell>
  );
};

interface HubContentProps extends PageProps {
  projects: ProjectsState;
  user: SignedIn | null;
}

const machineFor = remember((machine: Machine, role: Role) => ({
  ...machine,
  role,
}));

const withRole = (snapshot: Snapshot, role: Role | undefined) =>
  role === undefined
    ? snapshot
    : ({
        ...snapshot,
        machines: snapshot.machines.map((machine) => machineFor(machine, role)),
      } satisfies Snapshot);

const HubContent = ({ snapshot, user, ...page }: HubContentProps) => {
  const role = user?.role;
  const shown = useMemo(() => withRole(snapshot, role), [role, snapshot]);

  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    router.getServerRoute
  );

  return (
    <RoleContext value={role ?? null}>
      <HubPage {...page} route={route} snapshot={shown} user={user} />
    </RoleContext>
  );
};

const NotAnswering = () => (
  <main className="mx-auto flex min-h-dvh max-w-[26rem] flex-col justify-center px-6 py-16">
    <Wordmark />
    <p className="text-muted mt-6 text-sm">{waiting(true)}</p>
    <div className="mt-4">
      <Refresh label="Try again" onRefresh={onRefresh} />
    </div>
  </main>
);

const subscribeNothing = () => () => null;

export const Hub = () => {
  const { snapshot, status } = useSyncExternalStore(
    subscribe,
    getHubState,
    getServerHubState
  );

  const projects = useSyncExternalStore(
    status === "signed-out" ? subscribeNothing : projectsStore.subscribe,
    projectsStore.getState,
    getServerProjects
  );

  const { asked, user } = useSyncExternalStore(
    status === "signed-out" ? subscribeNothing : meStore.subscribe,
    meStore.getState,
    getServerMe
  );

  const invite = useSyncExternalStore(
    inviteLink.subscribe,
    inviteLink.getState,
    inviteLink.getServerState
  );

  const account = user?.id ?? null;

  useEffect(() => {
    madeInvitesStore.keepFor(account);
  }, [account]);

  const isOut = status === "signed-out";

  useEffect(() => {
    if (isOut) {
      connectionsStore.forget();
    } else if (account !== null) {
      connectionsStore.keepFor(account);
    }
  }, [account, isOut]);

  useEffect(followTheme, []);

  useEffect(() => {
    void loadIcons();
  }, []);

  useEffect(() => {
    const offered = new AbortController();
    void offerToAgents(offered.signal);

    return () => {
      offered.abort();
    };
  }, []);

  if (invite !== null) {
    return <Invited held={invite} key={invite.token} />;
  }

  if (status === "signed-out") {
    return <LoginGate />;
  }

  if (snapshot === null) {
    return status === "not-answering" ? <NotAnswering /> : <HubSkeleton />;
  }

  return asked ? (
    <HubContent
      projects={projects}
      snapshot={snapshot}
      status={status}
      user={user}
    />
  ) : (
    <HubSkeleton />
  );
};

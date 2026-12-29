import { useMemo, useSyncExternalStore } from "react";

import { AddDialogs } from "@/components/adding";
import { Databases } from "@/components/databases";
import { MarketPage } from "@/components/market-page";
import { ProjectActions } from "@/components/project";
import { Projects } from "@/components/projects";
import type { ProjectsRoute } from "@/components/projects";
import { Settings } from "@/components/settings";
import { UnwrittenSecrets } from "@/components/unwritten";
import type { SignedIn } from "@/lib/auth";
import { daemonHubOf } from "@/lib/host";
import type { Snapshot } from "@/lib/machines";
import { getServerMe, meStore } from "@/lib/me-store";
import { RoleContext } from "@/lib/my-role";
import { getServerProjects, projectsStore } from "@/lib/projects-store";
import { isDatabases, router } from "@/lib/route";
import type { Route } from "@/lib/route";
import { offersOf } from "@/lib/search";
import {
  getHubState,
  getNow,
  getServerHubState,
  getServerNow,
  signOut,
  subscribe,
} from "@/lib/store";

const onRetry = () => {
  void projectsStore.refresh();
};

const onSignOut = () => {
  void signOut();
};

const isProjects = (route: Route): route is ProjectsRoute =>
  ["domains", "project", "project-form", "projects", "releases"].includes(
    route.kind
  );

interface PartProps {
  route: Route;
  snapshot: Snapshot;
  user: SignedIn | null;
}

const Part = ({ route, snapshot, user }: PartProps) => {
  const now = useSyncExternalStore(subscribe, getNow, getServerNow);

  const state = useSyncExternalStore(
    projectsStore.subscribe,
    projectsStore.getState,
    getServerProjects
  );

  const hub = daemonHubOf(snapshot.enroll, snapshot.key);
  const shared = { hub, now, onRetry, state };

  if (isDatabases(route)) {
    return <Databases {...shared} machines={snapshot.machines} route={route} />;
  }

  if (isProjects(route)) {
    return (
      <>
        <ProjectActions
          machines={snapshot.machines}
          projects={state.projects}
          route={route}
        />
        <Projects {...shared} route={route} snapshot={snapshot} />
      </>
    );
  }

  if (route.kind === "marketplace") {
    return (
      <>
        <MarketPage looks={[]} now={now} route={route} snapshot={snapshot} />
        <AddDialogs now={now} projects={state} snapshot={snapshot} />
      </>
    );
  }

  return route.kind === "settings" ? (
    <Settings
      offers={offersOf({ deploys: true }, user?.role)}
      onSignOut={onSignOut}
      search="⌘K"
      section={route.section}
      user={user}
    />
  ) : null;
};

/**
 * What the hub's page holds under its top bar, over the stores the whole page reads. Without the
 * bar, the sidebar and the menu it draws many times faster, and none of those send anything here.
 */
export const Area = () => {
  const { snapshot, status } = useSyncExternalStore(
    subscribe,
    getHubState,
    getServerHubState
  );

  const { asked, user } = useSyncExternalStore(
    meStore.subscribe,
    meStore.getState,
    getServerMe
  );

  const route = useSyncExternalStore(
    router.subscribe,
    router.getRoute,
    router.getServerRoute
  );

  const role = user?.role;

  const shown = useMemo(
    () =>
      snapshot !== null && role !== undefined
        ? {
            ...snapshot,
            machines: snapshot.machines.map((each) => ({ ...each, role })),
          }
        : snapshot,
    [role, snapshot]
  );

  if (status === "signed-out") {
    return <p>Signed out</p>;
  }

  return shown === null || !asked ? null : (
    <RoleContext value={role ?? null}>
      <UnwrittenSecrets />
      <Part route={route} snapshot={shown} user={user} />
    </RoleContext>
  );
};

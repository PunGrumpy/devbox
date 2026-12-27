import type { FetchLike } from "@/lib/auth";
import { requestConnect } from "@/lib/database-ops";
import type { ConnectAsked } from "@/lib/database-ops";
import { databaseNamed, isDatabase, isFree } from "@/lib/databases";
import type { DatabaseName } from "@/lib/databases";
import type { Snapshot } from "@/lib/machines";
import { isProject } from "@/lib/projects";
import { projectsStore } from "@/lib/projects-store";
import { getHubState, markSignedOut, subscribe, until } from "@/lib/store";

type ConnectPhase = "refused" | "sending" | "sent" | "waiting";

/**
 * A project this page connects to a database. It waits while the database is on its way, since a
 * machine takes no connection until then, and `sent` is one the machine took.
 */
export interface Connect {
  readonly asked: ConnectAsked;
  readonly database: DatabaseName;
  readonly message: string | null;
  /** The project's newest release when it was asked for, which has no address of it yet. */
  readonly newest: string | null;
  readonly phase: ConnectPhase;
}

const isConnect = (one: Connect, other: Connect) =>
  isDatabase(one.database, other.database) &&
  one.asked.project === other.asked.project;

interface Hub {
  readonly getSnapshot: () => Snapshot | null;
  readonly newestOf: (machine: string, project: string) => string | null;
  readonly onSignedOut: () => void;
  readonly refreshProjects: () => Promise<void>;
  readonly subscribe: (listener: () => void) => () => void;
  readonly until: (shows: (snapshot: Snapshot) => boolean) => Promise<boolean>;
}

/**
 * What this page connects, as a store React can follow. A new database takes no project until it is
 * up, so its project waits here, wherever in the hub the person goes meanwhile, and is lost with the
 * page. What was sent stays listed, so each page can offer the deploy that brings the address in.
 */
export const createConnects = (request: FetchLike, hub: Hub) => {
  const listeners = new Set<() => void>();
  let connects: readonly Connect[] = [];
  let unwatch: (() => void) | null = null;

  const set = (next: readonly Connect[]) => {
    connects = next;

    for (const listener of listeners) {
      listener();
    }
  };

  const put = (connect: Connect) => {
    set([...connects.filter((each) => !isConnect(each, connect)), connect]);
  };

  const drop = (connect: Connect) => {
    set(connects.filter((each) => !isConnect(each, connect)));
  };

  const send = async (connect: Connect) => {
    const { asked, database } = connect;
    const newest = hub.newestOf(database.machine, asked.project);

    put({ ...connect, newest, phase: "sending" });

    const outcome = await requestConnect(database, asked, request);

    if (outcome.ok) {
      await Promise.all([
        hub.until(
          ({ machines }) =>
            databaseNamed(machines, database)?.projects?.some(
              ({ connected, project }) => connected && project === asked.project
            ) === true
        ),
        hub.refreshProjects(),
      ]);
      put({ ...connect, newest, phase: "sent" });
    } else if (outcome.signedOut) {
      drop(connect);
      hub.onSignedOut();
    } else {
      put({ ...connect, newest, message: outcome.message, phase: "refused" });
    }
  };

  const look = () => {
    const waiting = connects.filter(({ phase }) => phase === "waiting");
    const machines = hub.getSnapshot()?.machines ?? [];

    if (waiting.length === 0) {
      unwatch?.();
      unwatch = null;

      return;
    }

    for (const connect of waiting) {
      const database = databaseNamed(machines, connect.database);

      if (database !== null && isFree(database)) {
        void send(connect);
      }
    }
  };

  return {
    connect: (database: DatabaseName, asked: ConnectAsked) => {
      const { machine, name } = database;

      put({
        asked,
        database: { machine, name },
        message: null,
        newest: null,
        phase: "waiting",
      });

      unwatch ??= hub.subscribe(look);
      look();
    },
    forget: drop,
    getConnects: () => connects,
    subscribe: (listener: () => void) => {
      listeners.add(listener);

      return () => {
        listeners.delete(listener);
      };
    },
  };
};

export const connectsStore = createConnects(
  async (url, init) => await fetch(url, init),
  {
    getSnapshot: () => getHubState().snapshot,
    newestOf: (machine, name) =>
      projectsStore
        .getState()
        .projects?.find((each) => isProject(each, { machine, name }))
        ?.releases.at(0)?.id ?? null,
    onSignedOut: markSignedOut,
    refreshProjects: projectsStore.refresh,
    subscribe,
    until,
  }
);

const NONE: readonly Connect[] = [];

export const getServerConnects = () => NONE;

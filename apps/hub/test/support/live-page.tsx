import { afterAll, afterEach, beforeAll } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import type { Root } from "react-dom/client";

import { HubPage } from "@/components/hub";
import { HubSkeleton } from "@/components/skeleton";
import type { Machine, Outage, Snapshot } from "@/lib/machines";
import { RoleContext } from "@/lib/my-role";
import { NO_PROJECTS } from "@/lib/projects-store";
import type { ProjectsState } from "@/lib/projects-store";
import type { Role } from "@/lib/roles";
import { parseRoute } from "@/lib/route";
import type { HubStatus } from "@/lib/store";

import { step } from "./step";

/** A machine online with nothing to say of it, changed by `over`. */
export const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    name,
    ...over,
  }) satisfies Machine;

const SNAPSHOT = {
  cloudflare: null,
  enroll: false,
  generatedAt: "2026-12-02T10:00:00Z",
  history: {
    latency: {},
    vitals: {},
    sampleSeconds: 60,
    startedAt: "2026-12-02T10:00:00Z",
    states: {},
  },
  key: "pub-key-123",
  latest: { t3: null },
  looping: {},
  machines: [machine("edge-7")],
  tailscale: true,
} satisfies Snapshot;

/**
 * The whole page in a window `width` pixels wide, signed in to a hub with one machine, edge-7, or
 * with `machines` and their `outages`, or as `status` says the hub stands. With a `role` the hub
 * deploys projects too, and has none. `load` shows it as it is before the hub has answered.
 * Every request it makes is answered 503 inside the window, so nothing leaves the test.
 */
export const livePage = (width: number, height = 768) => {
  let root: Root | null = null;
  let at = { address: "", route: parseRoute("") };

  beforeAll(() => {
    GlobalRegistrator.register({
      settings: {
        fetch: {
          interceptor: {
            beforeAsyncRequest: async ({ window }) => {
              await Promise.resolve();

              return new window.Response(null, { status: 503 });
            },
          },
        },
      },
      url: "https://hub.example.com/",
      height,
      width,
    });
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  });

  const leave = async () => {
    await step(() => {
      root?.unmount();
    });
    root = null;
  };

  afterEach(async () => {
    await leave();
    document.body.replaceChildren();
  });

  afterAll(async () => {
    await GlobalRegistrator.unregister();
  });

  const rootHere = async () => {
    if (root === null) {
      const { createRoot } = await import("react-dom/client");
      const host = document.createElement("div");

      document.body.append(host);
      root = createRoot(host);
    }

    return root;
  };

  const load = async () => {
    const shown = await rootHere();

    await step(() => {
      shown.render(<HubSkeleton />);
    });
  };

  const show = async (
    address: string,
    machines: readonly Machine[] = SNAPSHOT.machines,
    outages: readonly Outage[] = [],
    status: HubStatus = "signed-in",
    role?: Role,
    projects: ProjectsState = role === undefined
      ? NO_PROJECTS
      : { phase: "ready", projects: [] }
  ) => {
    const shown = await rootHere();

    if (at.address !== address) {
      at = { address, route: parseRoute(address) };
    }

    const { route } = at;

    await step(() => {
      shown.render(
        <RoleContext value={role ?? null}>
          <HubPage
            projects={projects}
            route={route}
            snapshot={{
              ...SNAPSHOT,
              machines: machines.map((each) =>
                role === undefined ? each : { ...each, role }
              ),
              outages: [...outages],
            }}
            status={status}
            user={
              role === undefined
                ? null
                : { id: "4242", image: null, login: "octocat", name: "", role }
            }
          />
        </RoleContext>
      );
    });
  };

  return { leave, load, show };
};

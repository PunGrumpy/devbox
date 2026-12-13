import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  test,
} from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { act } from "react";
import type { ReactNode } from "react";
import type { Root } from "react-dom/client";

import type { Item } from "@/lib/attention";
import type { Machine } from "@/lib/machines";
import { hrefOf } from "@/lib/route";

const NOW = Date.parse("2026-12-02T10:00:00Z");
const GB = 1024 ** 3;

const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    name,
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    ...over,
  }) satisfies Machine;

const busy = (name: string, cpu: number) =>
  machine(name, {
    vitals: {
      cpu,
      disk: { total: 100 * GB, used: 10 * GB },
      load: 0.2,
      memory: { total: 8 * GB, used: 2 * GB },
      network: null,
    },
  });

const offline = (name: string) =>
  ({
    at: null,
    for: "2h",
    kind: "offline",
    machine: name,
    severity: "warning",
  }) satisfies Item;

let root: Root | null = null;

const step = async (run: () => void) => {
  await act(async () => {
    run();
    await Promise.resolve();
  });
};

beforeAll(() => {
  GlobalRegistrator.register({ url: "https://hub.example.com/" });
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
});

afterEach(async () => {
  await step(() => {
    root?.unmount();
  });
  root = null;
  document.body.replaceChildren();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

const mount = async (page: ReactNode) => {
  const { createRoot } = await import("react-dom/client");
  const host = document.createElement("div");

  document.body.append(host);
  root = createRoot(host);

  await step(() => {
    root?.render(page);
  });
};

const button = (name: string) => {
  const found = [...document.querySelectorAll("button")].find(
    ({ textContent }) => textContent === name
  );

  if (found === undefined) {
    throw new Error(`no button named ${name}`);
  }

  return found;
};

const rows = () =>
  [...document.querySelectorAll("li")].map(
    ({ textContent }) => textContent ?? ""
  );

describe("Needs a look on the Overview", () => {
  const names = ["a-1", "b-2", "c-3", "d-4", "e-5", "f-6"];

  test("View all shows every row and says nothing else needs a look, and Show fewer takes them back", async () => {
    const { NeedsAttention } = await import("@/components/attention");

    await mount(
      <NeedsAttention
        items={names.map(offline)}
        machines={names.map((name) => machine(name, { state: "offline" }))}
        now={NOW}
      />
    );

    expect(rows()).toHaveLength(4);
    expect(document.body.textContent).not.toContain(
      "Nothing else needs a look."
    );

    await step(() => {
      button("View all").click();
    });

    expect(rows()).toHaveLength(6);
    expect(rows().at(-1)).toContain("f-6");
    expect(button("Show fewer").getAttribute("aria-expanded")).toBe("true");
    expect(document.body.textContent).toContain("Nothing else needs a look.");

    await step(() => {
      button("Show fewer").click();
    });

    expect(rows()).toHaveLength(4);
  });
});

describe("Top 5 by CPU on the Overview", () => {
  test("names each of the five busiest machines under its bar, busiest first, with its figure", async () => {
    const { TopByCpu } = await import("@/components/home");

    await mount(
      <TopByCpu
        machines={[
          busy("a-1", 12),
          busy("b-2", 64),
          busy("c-3", 3),
          busy("d-4", 88),
          busy("e-5", 97),
          busy("f-6", 41),
        ]}
      />
    );

    const links = [...document.querySelectorAll("a")];

    expect(document.querySelector("h2")?.textContent).toBe("Top 5 by CPU");
    expect(links.map(({ textContent }) => textContent)).toEqual([
      "e-5, 97% CPU",
      "d-4, 88% CPU",
      "b-2, 64% CPU",
      "f-6, 41% CPU",
      "a-1, 12% CPU",
    ]);
    expect(links[0]?.getAttribute("href")).toBe(
      hrefOf({ kind: "machine", name: "e-5", tab: "overview" })
    );
  });

  test("is titled By CPU when fewer than five machines report it", async () => {
    const { TopByCpu } = await import("@/components/home");

    await mount(<TopByCpu machines={[busy("a-1", 12)]} />);

    expect(document.querySelector("h2")?.textContent).toBe("By CPU");
  });

  test("names each machine once to a screen reader", async () => {
    const { TopByCpu } = await import("@/components/home");

    await mount(<TopByCpu machines={[busy("a-1", 12), busy("d-4", 88)]} />);

    for (const hidden of document.querySelectorAll('[aria-hidden="true"]')) {
      hidden.remove();
    }

    const heard = document.body.textContent ?? "";

    expect(heard.split("d-4")).toHaveLength(2);
    expect(heard.split("a-1")).toHaveLength(2);
  });

  test("says so in one line when no machine that is online reports its CPU", async () => {
    const { TopByCpu } = await import("@/components/home");

    await mount(<TopByCpu machines={[machine("edge-7")]} />);

    expect(document.body.textContent).toContain(
      "No machine that is online reports its CPU."
    );
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });
});

const withAgents = (
  name: string,
  statuses: readonly ("blocked" | "working" | "idle")[]
) =>
  machine(name, {
    rex: {
      dnsName: null,
      sessions: [
        {
          id: "s1",
          label: "api",
          programs: statuses.map((status) => ({
            app: "codex",
            name: "codex",
            status,
          })),
        },
      ],
      startedAt: "2026-12-02T08:00:00Z",
      version: "0.1.0",
    },
  });

const updating = (
  name: string,
  updates: { pending: number; security: number } | null
) =>
  machine(name, {
    host: {
      disks: [],
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T10:00:00Z",
      root: true,
      services: [],
      swap: null,
      updates:
        updates === null
          ? null
          : {
              checkedAt: "2026-12-02T09:00:00Z",
              pending: updates.pending,
              rebootRequired: false,
              security: updates.security,
            },
    },
  });

const link = (name: string) =>
  [...document.querySelectorAll("a")].find(
    ({ textContent }) => textContent === name
  );

describe("Agents on the Overview", () => {
  test("names who waits for you first, then who works, and opens the Agents page from its foot", async () => {
    const { AgentsPanel } = await import("@/components/home");

    await mount(
      <AgentsPanel
        machines={[
          withAgents("build-2", ["working"]),
          withAgents("edge-7", ["idle", "blocked"]),
        ]}
      />
    );

    expect(document.querySelector("header")?.textContent).toContain(
      "1 waiting, 1 working"
    );
    expect(rows()).toEqual([
      "Codex in apiedge-7 · Waiting for you",
      "Codex in apibuild-2 · Working",
    ]);
    expect(link("View agents")?.getAttribute("href")).toBe(
      hrefOf({ kind: "agents", machine: null })
    );
  });

  test("says in one line when no agent waits or works", async () => {
    const { AgentsPanel } = await import("@/components/home");

    await mount(<AgentsPanel machines={[withAgents("edge-7", ["idle"])]} />);

    expect(document.body.textContent).toContain(
      "No agent is waiting for you or working."
    );
  });
});

describe("Updates on the Overview", () => {
  test("lists the machines with updates waiting, the most for security first, and opens the worst one's Updates tab", async () => {
    const { UpdatesPanel } = await import("@/components/home");

    await mount(
      <UpdatesPanel
        machines={[
          updating("edge-7", { pending: 14, security: 0 }),
          updating("build-2", { pending: 6, security: 4 }),
          updating("node-8", { pending: 0, security: 0 }),
          updating("win-1", null),
        ]}
      />
    );

    expect(document.querySelector("header")?.textContent).toContain(
      "20 waiting, 4 for security"
    );
    expect(rows()).toEqual([
      "build-26 updates, 4 for security",
      "edge-714 updates",
    ]);
    expect(link("Open build-2's updates")?.getAttribute("href")).toBe(
      hrefOf({ kind: "machine", name: "build-2", tab: "updates" })
    );
  });

  test("says every machine that reports is up to date, and leaves out one that sends no count", async () => {
    const { UpdatesPanel } = await import("@/components/home");

    await mount(
      <UpdatesPanel
        machines={[
          updating("node-8", { pending: 0, security: 0 }),
          updating("win-1", null),
        ]}
      />
    );

    expect(document.body.textContent).toContain(
      "Every machine that reports its updates is up to date."
    );
    expect(link("win-1")).toBeUndefined();
  });

  test("says so when no machine reports its updates", async () => {
    const { UpdatesPanel } = await import("@/components/home");

    await mount(<UpdatesPanel machines={[updating("win-1", null)]} />);

    expect(document.body.textContent).toContain(
      "No machine reports its system updates."
    );
    expect(document.querySelectorAll("a")).toHaveLength(0);
  });
});

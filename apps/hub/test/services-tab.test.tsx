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

import type { Service } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";

const NOW = Date.parse("2026-12-09T12:00:00.000Z");
const MIB = 1024 ** 2;

const service = (over: Partial<Service> & Pick<Service, "unit">) =>
  ({
    active: "active",
    description: "",
    restarts: 0,
    since: "2026-12-01T00:00:00.000Z",
    sub: "running",
    ...over,
  }) satisfies Service;

const HOST: Host = {
  disks: [],
  ops: [],
  ports: [],
  processes: [],
  receivedAt: new Date(NOW - 30_000).toISOString(),
  root: true,
  services: [],
  swap: null,
  updates: null,
};

const machine = (host: Partial<Host>) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    host: { ...HOST, ...host },
    installed: null,
    kind: "vm",
    name: "edge-7",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
  }) satisfies Machine;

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
  const box = document.createElement("div");

  document.body.append(box);
  root = createRoot(box);

  await step(() => {
    root?.render(page);
  });
};

const text = () => document.body.textContent ?? "";

const columns = () =>
  [...document.querySelectorAll("thead th")].map(
    (each) => each.textContent?.trim() ?? ""
  );

const services = async (m: Machine) => {
  const { Services } = await import("@/components/services");

  await mount(<Services host={m.host ?? HOST} machine={m} now={NOW} />);
};

const network = async (m: Machine) => {
  const { Ports } = await import("@/components/host");

  await mount(<Ports host={m.host ?? HOST} name={m.name} />);
};

const UNLISTED = machine({
  ports: [],
  services: [service({ cpu: 1, memory: 40 * MIB, unit: "ssh.service" })],
});

const SILENT = machine({
  ports: [],
  services: [
    service({ cpu: 1, memory: 40 * MIB, ports: [], unit: "ssh.service" }),
  ],
});

describe("a machine whose devboxd could not list its sockets", () => {
  test("has no Ports column in Services, and the section says why", async () => {
    await services(UNLISTED);

    expect(columns()).not.toContain("Ports");
    expect(text()).toContain(
      "devboxd could not list this machine's sockets, so no service's ports are shown."
    );
  });

  test("is not said to listen on nothing in Network", async () => {
    await network(UNLISTED);

    expect(text()).toContain(
      "devboxd on edge-7 could not list its sockets, so the hub does not know which ports it listens on."
    );
    expect(text()).not.toContain("Nothing listens");
  });

  test("has no count of listening ports on its Overview", async () => {
    const { MachineAside } = await import("@/components/machine-aside");

    await mount(
      <MachineAside
        hubKey={null}
        latest={null}
        machine={UNLISTED}
        now={NOW}
        p50={null}
      />
    );

    const jump = [...document.querySelectorAll("a")].find((each) =>
      each.textContent?.startsWith("Network")
    );

    expect(jump?.textContent).toBe("Network");
  });
});

describe("a machine whose services listen on nothing", () => {
  test("keeps the Ports column, and Network says nothing listens", async () => {
    await services(SILENT);

    expect(columns()).toContain("Ports");
    expect(text()).not.toContain("could not list");

    await network(SILENT);

    expect(text()).toContain("Nothing listens on edge-7.");
  });
});

const facts = () =>
  new Map(
    [...document.querySelectorAll("dt")].map((term) => [
      term.textContent?.trim() ?? "",
      term.nextElementSibling?.textContent?.trim() ?? "",
    ])
  );

const open = async (name: string) => {
  const row = [...document.querySelectorAll("th button[aria-expanded]")].find(
    (each) => each.querySelector(".font-medium")?.textContent === name
  );

  await step(() => {
    if (row instanceof HTMLButtonElement) {
      row.click();
    }
  });
};

describe("an opened row", () => {
  test("says the service's CPU, memory, uptime and ports, which a phone hides from the row", async () => {
    await services(
      machine({
        services: [
          service({
            cpu: 12,
            memory: 380 * MIB,
            ports: [{ port: 6379, protocol: "tcp" }],
            unit: "redis-server.service",
          }),
          service({ cpu: 0, memory: 2 * MIB, ports: [], unit: "cron.service" }),
        ],
      })
    );
    await open("redis-server");

    expect(Object.fromEntries(facts())).toMatchObject({
      CPU: "12% of one core",
      "Listens on": "6379/tcp",
      Memory: "380 MiB",
      "Running for": "8d 12h",
    });

    await open("redis-server");
    await open("cron");

    expect(facts().get("Listens on")).toBe("Nothing");
  });
});

const uptimeSaid = (name: string) => {
  const row = [...document.querySelectorAll("tbody tr")].find(
    (each) => each.querySelector(".font-medium")?.textContent === name
  );

  return row?.children[4]?.querySelector(".sr-only")?.textContent;
};

describe("the Uptime column", () => {
  test("says it does not know how long a running service has run where systemd does not say", async () => {
    await services(
      machine({
        services: [
          service({
            cpu: 1,
            memory: MIB,
            ports: [],
            since: null,
            unit: "a.service",
          }),
          service({
            active: "inactive",
            ports: [],
            since: null,
            sub: "dead",
            unit: "b.service",
          }),
        ],
      })
    );

    expect(uptimeSaid("a")).toBe("Not known");
    expect(uptimeSaid("b")).toBe("Not running");
  });
});

describe("a row", () => {
  test("opens from a click anywhere on it, as from its button", async () => {
    await services(
      machine({
        services: [
          service({ cpu: 1, memory: MIB, ports: [], unit: "a.service" }),
        ],
      })
    );

    const row = document.querySelector("tbody tr");
    const status = row?.children[1];

    await step(() => {
      if (status instanceof HTMLElement) {
        status.click();
      }
    });

    expect(
      document.querySelector("th button")?.getAttribute("aria-expanded")
    ).toBe("true");
    expect(facts().get("Unit")).toBe("a.service");

    await step(() => {
      const button = document.querySelector("th button");

      if (button instanceof HTMLElement) {
        button.click();
      }
    });

    expect(facts().has("Unit")).toBe(false);
  });
});

const shown = () =>
  [...document.querySelectorAll("tbody th .font-medium")].map(
    (each) => each.textContent
  );

const choose = async (label: string) => {
  const choice = [...document.querySelectorAll("[role=radio]")].find((each) =>
    each.textContent?.startsWith(label)
  );

  await step(() => {
    if (choice instanceof HTMLElement) {
      choice.click();
    }
  });
};

const search = async (query: string) => {
  await step(() => {
    const box = document.querySelector("input[type=search]");

    if (box instanceof HTMLInputElement) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(box, query);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

describe("the filter and search above the table", () => {
  test("change the rows a person sees", async () => {
    await services(
      machine({
        services: [
          service({
            cpu: 2,
            memory: MIB,
            ports: [],
            unit: "postgresql.service",
          }),
          service({ cpu: 1, memory: MIB, ports: [], unit: "mongod.service" }),
          service({ active: "failed", sub: "failed", unit: "nginx.service" }),
          service({
            active: "inactive",
            since: null,
            sub: "dead",
            unit: "cups.service",
          }),
        ],
      })
    );

    expect(shown()).toEqual(["nginx", "mongod", "postgresql", "cups"]);

    await choose("Problems");

    expect(shown()).toEqual(["nginx"]);

    await choose("All");
    await search("database");

    expect(shown()).toEqual(["mongod", "postgresql"]);

    await search("mongodb");

    expect(shown()).toEqual(["mongod"]);

    await choose("Stopped");

    expect(text()).toContain("No service matches.");
  });
});

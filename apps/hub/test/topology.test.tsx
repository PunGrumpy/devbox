import { afterEach, describe, expect, spyOn, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import { parseRoute } from "@/lib/route";
import { idOf } from "@/lib/topology";

import { database, databaseMachine } from "./support/databases";
import { livePage, machine } from "./support/live-page";
import { project } from "./support/projects";
import { step } from "./support/step";

const { show } = livePage(1280);

const peer = machine("desk", {
  kind: "windows",
  spoke: null,
  tailscale: {
    dns: "desk.tail1234.ts.net",
    ip: "tailscale-ip-21",
    lastSeen: null,
    online: true,
    os: "windows",
  },
});

const HOST = {
  disks: [],
  ops: [],
  processes: [],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  swap: null,
  updates: null,
};

const socket = (process: string, port: number, address = "*") => ({
  address,
  port,
  process,
  protocol: "tcp",
});

const listening = (name: string, over: Partial<Machine> = {}) =>
  machine(name, {
    host: {
      ...HOST,
      ports: [
        socket("caddy", 443),
        socket("caddy", 2019, "localhost"),
        socket("redis", 6379, "localhost"),
      ],
      services: [],
    },
    ...over,
  });

const EDGE = databaseMachine("edge-7", [
  database("shop-db", {
    projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
  }),
  database("spare"),
]);

const things = () => [
  ...document.querySelectorAll<HTMLElement>("main [data-thing]"),
];

const thing = (id: string) =>
  document.querySelector<HTMLElement>(`main [data-thing="${id}"]`);

const panel = () => document.querySelector("main .topology-panel");

const lit = () =>
  things().flatMap((each) =>
    each.dataset.lit === undefined ? [] : [each.dataset.thing]
  );

const search = async (query: string) => {
  await step(() => {
    const box = document.querySelector("main input[type=search]");

    if (box instanceof HTMLInputElement) {
      Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        "value"
      )?.set?.call(box, query);
      box.dispatchEvent(new Event("input", { bubbles: true }));
    }
  });
};

const ready = (projects: readonly Project[]) =>
  ({ phase: "ready", projects: [...projects] }) satisfies ProjectsState;

const SHOP = ready([project("shop"), project("wiki")]);

const press = async (element: Element | null) => {
  await step(() => {
    element?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key: "Escape" })
    );
  });
};

const found = () =>
  things().flatMap((each) =>
    each.dataset.found === undefined ? [] : [each.dataset.thing]
  );

const order = () =>
  things().flatMap(({ dataset }) =>
    dataset.thing?.startsWith("machine/") === true
      ? [dataset.thing.split("/").at(-1) ?? ""]
      : []
  );

const lineOf = (name: string) =>
  thing(`machine/${name}/${name}`)?.closest("li")?.textContent;

const at = async (
  address: string,
  machines: readonly Machine[] = [EDGE, peer],
  projects: ProjectsState = SHOP
) => {
  await show(address, machines, [], "signed-in", undefined, projects);
};

afterEach(() => {
  location.hash = "";
});

describe("the map", () => {
  test("has the machines that tell something first, and a line for each other one", async () => {
    await at("#/topology", [
      peer,
      listening("edge-7", { here: true }),
      machine("desk-wsl", { kind: "wsl", latencyMs: 0 }),
      machine("far-3", { state: "offline" }),
      listening("away-1", { state: "offline" }),
    ]);

    expect(order()).toEqual(["away-1", "edge-7", "desk", "desk-wsl", "far-3"]);

    const [, edge, desk, wsl, far] = order().map(lineOf);

    expect(edge).toContain("Hub");
    expect(edge).toContain("Every addresscaddy:443 +1 and 1 more port");
    expect(edge).toContain("This machine onlyredis:6379");
    expect(desk).toBe(
      "deskOnlineTailscale only. devboxd does not run on Windows."
    );
    expect(wsl).toBe(
      "desk-wslOnline0 msIts daemon is not root. Install devboxd as root on desk-wsl"
    );
    expect(far).toContain("OfflineNever told what runs on it.");
  });

  test("holds each machine where it is when it tells more or goes offline", async () => {
    const quiet = machine("away-1");

    await at("#/topology", [EDGE, peer, quiet]);
    expect(order()).toEqual(["edge-7", "away-1", "desk"]);

    await at("#/topology", [
      { ...EDGE, state: "offline" },
      peer,
      listening("away-1"),
    ]);
    expect(order()).toEqual(["edge-7", "away-1", "desk"]);
    expect(lineOf("away-1")).toBe(
      "away-1OnlineIt has told more since. Show it of away-1"
    );

    await step(() => {
      [...document.querySelectorAll<HTMLElement>("main button")]
        .find(({ textContent }) => textContent === "Show it of away-1")
        ?.click();
    });
    expect(order()).toEqual(["away-1", "edge-7", "desk"]);
    expect(lineOf("away-1")).toContain("caddy:443");
    expect(document.activeElement).toBe(thing("machine/away-1/away-1"));
  });

  test("shows what a link leads to on a machine that has told since", async () => {
    await at("#/topology", [EDGE, machine("away-1")]);
    await at("#/topology/service/away-1/caddy", [EDGE, listening("away-1")]);

    expect(order()).toEqual(["away-1", "edge-7"]);
    expect(thing("service/away-1/caddy")?.getAttribute("aria-current")).toBe(
      "true"
    );
  });

  test("counts who answers the hub, and does not mistake a silent machine for one that does", async () => {
    const remembered = {
      ...peer,
      lastHeard: "2026-12-02T09:59:30Z",
      name: "build-2",
    };

    await at("#/topology", [EDGE, peer, remembered]);

    const main = document.querySelector("main")?.textContent;

    expect(main).toContain("1 answers the hub");
    expect(main).toContain("1 on Tailscale only");
    expect(main).toContain("1 does not report");
  });

  test("says what leads to what in words, also to who cannot see the lines", async () => {
    await at("#/topology");

    expect(thing("domain/edge-7/shop.example.com")?.textContent).toBe(
      "shop.example.com, Certificate valid. Leads to shop"
    );
    expect(thing("project/edge-7/shop")?.textContent).toBe(
      "shop, Live. Uses shop-db"
    );
  });

  test("puts what is broken first, with its machine", async () => {
    await at(
      "#/topology",
      [EDGE],
      ready([project("shop", { running: false }), project("wiki")])
    );

    expect(panel()?.querySelector("h2")?.textContent).toBe("Broken or waiting");
    expect(panel()?.querySelector("a")?.textContent).toBe(
      "shop on edge-7Not running"
    );
  });

  test("says so when the hub could not list its projects", async () => {
    await at("#/topology", [EDGE], { phase: "failed", projects: null });

    expect(document.querySelector("main")?.textContent).toContain(
      "The hub could not list its projects, so they are not on the map."
    );
  });
});

describe("a map whose projects are still to come", () => {
  const asking = { phase: "asking", projects: null } satisfies ProjectsState;

  test("waits for them, so nothing on it moves when they are there", async () => {
    await at("#/topology", [EDGE, peer], asking);

    expect(things()).toEqual([]);
    expect(document.querySelector("main output")?.textContent).toBe(
      "Asking the hub for its projects."
    );

    await at("#/topology", [EDGE, peer]);

    expect(thing("project/edge-7/shop")).not.toBeNull();
  });

  test("goes to what the address names once they are there", async () => {
    const scroll = spyOn(HTMLElement.prototype, "scrollIntoView");

    await at("#/topology/project/edge-7/shop", [EDGE, peer], asking);
    expect(scroll).not.toHaveBeenCalled();

    await at("#/topology/project/edge-7/shop", [EDGE, peer]);
    expect(scroll.mock.contexts).toEqual([thing("project/edge-7/shop")]);

    scroll.mockRestore();
  });
});

describe("a pick", () => {
  test("lights what the thing needs and what needs it, and says what stops", async () => {
    await at("#/topology/database/edge-7/shop-db");

    expect(lit()).toEqual([
      "machine/edge-7/edge-7",
      "project/edge-7/shop",
      "domain/edge-7/shop.example.com",
      "database/edge-7/shop-db",
    ]);
    expect(thing("database/edge-7/shop-db")?.getAttribute("aria-current")).toBe(
      "true"
    );
    expect(panel()?.textContent).toContain(
      "If shop-db stops, 1 domain and 1 project may stop with it."
    );
  });

  test("opens every thing at the address its link has", async () => {
    await at("#/topology", [EDGE, listening("edge-8"), peer]);

    const links = things().map((each) => ({
      id: each.dataset.thing,
      to: each.getAttribute("href") ?? "",
    }));

    expect(links.length).toBeGreaterThan(8);

    for (const { id, to } of links) {
      const route = parseRoute(to);

      expect(
        route.kind === "topology" && route.pick !== undefined
          ? idOf(route.pick)
          : null
      ).toBe(id ?? "");
    }
  });

  test.each([
    "machine/edge-7/edge-7",
    "domain/edge-7/shop.example.com",
    "project/edge-7/shop",
    "database/edge-7/shop-db",
    "service/edge-8/caddy",
  ])("marks %s where its link leads", async (id) => {
    const fleet = [EDGE, listening("edge-8"), peer];

    await at("#/topology", fleet);
    await at(thing(id)?.getAttribute("href") ?? "", fleet);

    expect(
      document.querySelector<HTMLElement>("[aria-current=true]")?.dataset.thing
    ).toBe(id);
  });

  test("takes the focus to its words, and gives it back to the thing", async () => {
    await at("#/topology");
    thing("project/edge-7/shop")?.focus();

    await at("#/topology/project/edge-7/shop");
    expect(document.activeElement).toBe(panel());

    await at("#/topology");
    expect(document.activeElement).toBe(thing("project/edge-7/shop"));
  });

  test("takes no focus where the page opens on it", async () => {
    await at("#/topology/project/edge-7/shop");

    expect(document.activeElement).toBe(document.body);
  });

  test("is left with Escape, and with nothing typed in the search", async () => {
    await at("#/topology");
    location.hash = "#/topology/project/edge-7/shop";
    await at("#/topology/project/edge-7/shop");

    await press(document.querySelector("main input"));
    expect(location.hash).toBe("#/topology/project/edge-7/shop");

    await press(panel());
    expect(location.hash).toBe("#/topology");
  });

  test("of what is not there says so, with the way back", async () => {
    await at("#/topology/project/edge-7/gone");

    expect(panel()?.textContent).toContain(
      "The map has no project of this name on edge-7."
    );
    expect(lit()).toEqual([]);
    expect(
      [...(panel()?.querySelectorAll("a") ?? [])].map((link) =>
        link.getAttribute("href")
      )
    ).toEqual(["#/topology", "#/topology"]);
  });

  test("warns once of a firewall where a service listens on every address", async () => {
    await at("#/topology/service/edge-8/caddy", [listening("edge-8")]);

    expect(
      document.querySelector("main")?.textContent.split("A firewall may").length
    ).toBe(2);
    expect(panel()?.textContent).toContain("Every address:443");
    expect(panel()?.textContent).toContain("This machine only:2019");
  });
});

describe("a poll", () => {
  test("leaves the order, the focus and the nodes as they were", async () => {
    const first = listening("lab-01");
    const second = listening("lab-1");

    await at("#/topology", [first, second]);

    const before = things();
    const held = thing("service/lab-1/redis");
    held?.focus();

    await at("#/topology", [second, { ...first, state: "offline" }]);

    expect(things()).toEqual(before);
    expect(document.activeElement).toBe(held);
  });

  test("keeps the focus while the fleet outgrows the map that names each service", async () => {
    const fleet = Array.from({ length: 8 }, (_, i) => listening(`build-${i}`));

    await at("#/topology", fleet);

    const held = thing("machine/build-4/build-4");
    held?.focus();

    await at("#/topology", [...fleet, peer]);
    expect(thing("service/build-4/redis")).toBeNull();
    expect(document.activeElement).toBe(held);
  });

  test("does not take the focus to what is picked", async () => {
    await at("#/topology/project/edge-7/shop");
    thing("project/edge-7/wiki")?.focus();

    await at("#/topology/project/edge-7/shop", [{ ...EDGE }, peer]);

    expect(document.activeElement).toBe(thing("project/edge-7/wiki"));
  });
});

describe("the search", () => {
  const fleet = [
    ...Array.from({ length: 12 }, (_, i) => listening(`build-${i}`)),
    EDGE,
    peer,
  ];

  test("finds a machine by its name, and gives the map back", async () => {
    await at("#/topology", fleet);
    const before = things().length;

    await search(" DESK ");
    expect(found()).toEqual(["machine/desk/desk"]);
    expect(things()).toHaveLength(1);

    await search("missing");
    expect(things()).toHaveLength(0);

    const clear = [
      ...document.querySelectorAll<HTMLElement>("main button"),
    ].find((button) => button.textContent === "Clear the search");

    await step(() => {
      clear?.click();
    });
    expect(things()).toHaveLength(before);
  });

  test("finds a project, a database, and a service by its port", async () => {
    await at("#/topology", fleet);

    await search("shop");
    expect(found()).toEqual([
      "project/edge-7/shop",
      "domain/edge-7/shop.example.com",
      "database/edge-7/shop-db",
    ]);

    await search("6379");
    expect(found()).toHaveLength(12);
  });
});

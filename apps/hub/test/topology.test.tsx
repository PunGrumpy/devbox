import { afterEach, describe, expect, spyOn, test } from "bun:test";

import type { Host, Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import type { Role } from "@/lib/roles";
import { parseRoute } from "@/lib/route";
import { pickIdOf } from "@/lib/topology";

import { database, databaseMachine } from "./support/databases";
import { livePage, machine } from "./support/live-page";
import { project } from "./support/projects";
import { step } from "./support/step";

const { show } = livePage(1280);

const onTailnet = (name: string, at: number) => ({
  dns: `${name}.tail1234.ts.net`,
  ip: `tailscale-ip-${at}`,
  lastSeen: null,
  online: true,
  os: "linux",
});

const peer = machine("desk", {
  kind: "windows",
  spoke: null,
  tailscale: { ...onTailnet("desk", 21), os: "windows" },
});

const HOST = {
  disks: [],
  ops: ["journal", "restart-unit"],
  ports: [],
  processes: [],
  receivedAt: "2026-12-02T09:59:30Z",
  root: true,
  services: [],
  swap: null,
  updates: null,
} satisfies Host;

const socket = (process: string, port: number, address = "*") => ({
  address,
  port,
  process,
  protocol: "tcp",
});

const running = (unit: string, port: number) => ({
  active: "active",
  description: "",
  ports: [{ protocol: "tcp", port }],
  restarts: 0,
  since: "2026-12-01T00:00:00Z",
  sub: "running",
  unit,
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
    },
    ...over,
  });

const server = (name: string, over: Partial<Machine> = {}) =>
  machine(name, {
    host: {
      ...HOST,
      disks: [
        { device: "/dev/vda1", fs: "ext4", mount: "/", total: 100, used: 91 },
      ],
      ports: [socket("sshd", 22)],
      services: [running("ssh.service", 22)],
    },
    tailscale: onTailnet(name, 3),
    ...over,
  });

const EDGE = databaseMachine("edge-7", [
  database("shop-db", {
    projects: [{ connected: true, env: "DATABASE_URL", project: "shop" }],
  }),
  database("spare"),
]);

const things = () => [
  ...document.querySelectorAll<HTMLElement>("main .topology-map [data-thing]"),
];

const thing = (id: string) =>
  document.querySelector<HTMLElement>(`main [data-thing="${id}"]`);

const machineAt = (name: string) => thing(`machine/${name}/${name}`);

const panel = () => document.querySelector("main .topology-panel");

const textOf = (element: Element | null | undefined) =>
  element?.textContent.replaceAll(/\s+/gu, " ") ?? "";

const having = (mark: "found" | "lit") =>
  things().flatMap(({ dataset }) =>
    dataset[mark] === undefined ? [] : [dataset.thing ?? ""]
  );

const actions = () =>
  [
    ...(panel()?.querySelectorAll<HTMLElement>(
      ".topology-part:first-of-type :is(a, button), .topology-panel-head + .topology-part :is(a, button)"
    ) ?? []),
  ].map((each) => each.getAttribute("aria-label") ?? each.textContent);

const buttonOf = (words: string) =>
  [...document.querySelectorAll<HTMLElement>("main button")].find(
    ({ textContent }) => textContent.includes(words)
  );

const box = () =>
  document.querySelector<HTMLInputElement>("main input[type=search]");

const search = async (query: string) => {
  await step(() => {
    Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value"
    )?.set?.call(box(), query);
    box()?.dispatchEvent(new Event("input", { bubbles: true }));
  });
};

const press = async (element: Element | null | undefined, key: string) => {
  await step(() => {
    element?.dispatchEvent(
      new KeyboardEvent("keydown", { bubbles: true, key })
    );
  });
};

const click = async (element: HTMLElement | null | undefined) => {
  await step(() => {
    element?.click();
  });
};

const ready = (projects: readonly Project[]) =>
  ({ phase: "ready", projects: [...projects] }) satisfies ProjectsState;

const SHOP = ready([project("shop"), project("wiki")]);

const at = async (
  address: string,
  machines: readonly Machine[] = [EDGE, peer],
  projects: ProjectsState = SHOP,
  role?: Role
) => {
  await show(address, machines, [], "signed-in", role, projects);
};

const YOURS = [server("cloud-2"), listening("box-1"), peer];

afterEach(() => {
  location.hash = "";
});

describe("the map", () => {
  test("has the ways in on one side and the machines on the other", async () => {
    await at("#/topology", YOURS);

    const [ways, machines] = ["Ways in", "Machines"].map((label) =>
      [
        ...document.querySelectorAll<HTMLElement>(
          `main ul[aria-label="${label}"] [data-thing]`
        ),
      ].map((each) => each.dataset.thing)
    );

    expect(ways).toEqual(["internet", "tailscale", "machine/desk/desk"]);
    expect(machines).toEqual([
      "machine/box-1/box-1",
      "service/box-1/caddy",
      "machine/cloud-2/cloud-2",
      "service/cloud-2/ssh.service",
    ]);
  });

  test("says in words who reaches each thing, to who cannot see the lines", async () => {
    await at("#/topology", YOURS);

    expect(textOf(thing("service/box-1/caddy"))).toContain(
      "The internet may reach it"
    );
    expect(textOf(machineAt("cloud-2"))).toContain("Tailscale");

    await at("#/topology");
    expect(textOf(thing("project/edge-7/shop"))).toContain(
      "The internet, at shop.example.com"
    );
    expect(textOf(thing("database/edge-7/shop-db"))).toContain("Only shop");
  });

  test("counts what is on it, and leads to what needs a look", async () => {
    await at("#/topology", YOURS);

    const [sum] = document.querySelectorAll("main .topology-sum");
    const wanted = sum?.parentElement?.querySelector("a");

    expect(textOf(sum?.parentElement)).toBe(
      "2 machines, 1 other device,1 needs a look"
    );
    expect(wanted?.getAttribute("href")).toBe(
      machineAt("cloud-2")?.getAttribute("href")
    );
    expect(textOf(machineAt("cloud-2"))).toContain("91%, ");
  });

  test("folds what only the machine itself reaches, and opens it", async () => {
    await at("#/topology", YOURS);
    expect(thing("service/box-1/redis")).toBeNull();

    const fold = buttonOf("1 more, for this machine only");

    expect(fold?.getAttribute("aria-expanded")).toBe("false");

    await click(fold);
    expect(thing("service/box-1/redis")).not.toBeNull();
    expect(fold?.getAttribute("aria-expanded")).toBe("true");

    await click(fold);
    expect(thing("service/box-1/redis")).toBeNull();
  });

  test("shrinks machines with nothing wrong once there are many", async () => {
    const fleet = Array.from({ length: 9 }, (_, i) => listening(`build-${i}`));

    await at("#/topology", [...fleet, server("cloud-2")]);

    expect(thing("service/cloud-2/ssh.service")).not.toBeNull();
    expect(thing("service/build-4/caddy")).toBeNull();
    expect(textOf(document.querySelector("main h2"))).toBe("Machines");

    await at("#/topology/machine/build-4/build-4", [
      ...fleet,
      server("cloud-2"),
    ]);
    expect(thing("service/build-4/caddy")).not.toBeNull();
    expect(thing("service/build-5/caddy")).toBeNull();
  });

  test("says so when the hub could not list its projects", async () => {
    await at("#/topology", [EDGE], { phase: "failed", projects: null });

    expect(textOf(document.querySelector("main"))).toContain(
      "The hub could not list its projects, so they are not on the map."
    );
  });

  test("waits for its projects, so nothing on it moves when they are there", async () => {
    await at("#/topology", [EDGE, peer], { phase: "asking", projects: null });

    expect(things()).toEqual([]);
    expect(document.querySelector("main output")?.textContent).toBe(
      "Asking the hub for its projects."
    );

    await at("#/topology");
    expect(thing("project/edge-7/shop")).not.toBeNull();
  });
});

describe("a pick", () => {
  test("lights what the thing needs and what needs it, and says what stops", async () => {
    await at("#/topology/database/edge-7/shop-db");

    expect(having("lit").toSorted()).toEqual([
      "database/edge-7/shop-db",
      "domain/edge-7/shop.example.com",
      "internet",
      "machine/edge-7/edge-7",
      "project/edge-7/shop",
    ]);
    expect(thing("database/edge-7/shop-db")?.getAttribute("aria-current")).toBe(
      "true"
    );
    expect(textOf(panel())).toContain(
      "If shop-db stops, 1 domain and 1 project may stop with it."
    );
  });

  test("opens every thing at the address its link has", async () => {
    await at("#/topology", [EDGE, listening("edge-8"), peer]);

    const links = things().map((each) => ({
      id: each.dataset.thing ?? "",
      to: each.getAttribute("href") ?? "",
    }));

    expect(links.length).toBeGreaterThan(8);

    for (const { id, to } of links) {
      const route = parseRoute(to);

      expect(
        route.kind === "topology" && route.pick !== undefined
          ? pickIdOf(route.pick)
          : null
      ).toBe(id);
    }
  });

  test.each([
    "internet",
    "tailscale",
    "machine/edge-7/edge-7",
    "machine/desk/desk",
    "domain/edge-7/shop.example.com",
    "project/edge-7/shop",
    "database/edge-7/shop-db",
    "service/edge-8/caddy",
  ])(
    "marks %s where its link leads, and lets go at a second press",
    async (id) => {
      const fleet = [EDGE, listening("edge-8"), peer];

      await at("#/topology", fleet);
      await at(thing(id)?.getAttribute("href") ?? "", fleet);

      expect(
        document.querySelector<HTMLElement>("main .topology-map [aria-current]")
          ?.dataset.thing
      ).toBe(id);
      expect(thing(id)?.getAttribute("href")).toBe("#/topology");
      expect(panel()?.querySelector("h2")).not.toBeNull();
    }
  );

  test("brings a folded thing out of its fold", async () => {
    await at("#/topology/service/box-1/redis", YOURS);

    expect(thing("service/box-1/redis")?.getAttribute("aria-current")).toBe(
      "true"
    );
    expect(textOf(panel())).toContain("This machine only");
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

  test("is left with Escape, and not while a person types in the search", async () => {
    await at("#/topology");
    location.hash = "#/topology/project/edge-7/shop";
    await at("#/topology/project/edge-7/shop");

    await press(box(), "Escape");
    expect(location.hash).toBe("#/topology/project/edge-7/shop");

    await press(panel(), "Escape");
    expect(location.hash).toBe("#/topology");
  });

  test("of what is not there says so, with the way back", async () => {
    await at("#/topology/project/edge-7/gone");

    expect(textOf(panel())).toContain(
      "The map has no project of this name on edge-7."
    );
    expect(having("lit")).toEqual([]);
    expect(
      [...(panel()?.querySelectorAll("a") ?? [])].map((link) =>
        link.getAttribute("href")
      )
    ).toEqual(["#/topology", "#/topology"]);
  });

  test("warns once of a firewall where a service listens on every address", async () => {
    await at("#/topology/service/edge-8/caddy", [listening("edge-8")]);

    expect(
      textOf(document.querySelector("main")).split("A firewall may")
    ).toHaveLength(2);
    expect(textOf(panel())).toContain(":443");
    expect(textOf(panel())).toContain(":2019");
  });

  test("of a device says which machines it can reach over Tailscale", async () => {
    await at("#/topology/machine/desk/desk", YOURS);

    expect(textOf(panel())).toContain("Can reach over Tailscale");
    expect(
      panel()?.querySelector(
        `a[href="${machineAt("cloud-2")?.getAttribute("href")}"]`
      )
    ).not.toBeNull();
    expect(textOf(panel())).toContain("desk.tail1234.ts.net");
  });
});

describe("what a person can do about a pick", () => {
  const SSH = "#/topology/service/cloud-2/ssh.service";

  test("is what the machine allows and the role may do", async () => {
    await at(SSH, [server("cloud-2", { role: "owner" })]);
    expect(actions()).toEqual(["Open services", "Logs", "Restart"]);

    await at(SSH, [server("cloud-2", { role: "viewer" })]);
    expect(actions()).not.toContain("Restart");
    expect(actions()).toContain("Open services");
  });

  test("leaves out what root on the machine does not allow", async () => {
    const mute = server("cloud-2", { role: "owner" });

    await at(SSH, [{ ...mute, host: { ...HOST, ...mute.host, ops: [] } }]);

    expect(actions()).toEqual(["Open services"]);
  });

  test("asks before it restarts a service, as its own page does", async () => {
    await at(SSH, [server("cloud-2", { role: "owner" })]);
    await click(buttonOf("Restart"));

    expect(textOf(document.body)).toContain("Restart ssh.service on cloud-2?");
  });

  test("leads to a project, a database and a domain", async () => {
    await at("#/topology/project/edge-7/shop");
    expect(
      panel()?.querySelector('a[href="#/projects/edge-7/shop"]')
    ).not.toBeNull();

    await at("#/topology/database/edge-7/shop-db");
    expect(
      panel()?.querySelector('a[href="#/databases/edge-7/shop-db"]')
    ).not.toBeNull();

    await at("#/topology/domain/edge-7/shop.example.com");
    expect(
      panel()?.querySelector('a[href="https://shop.example.com"]')
    ).not.toBeNull();
  });
});

describe("the keyboard", () => {
  test("steps through the map with the arrows, and to its ends", async () => {
    await at("#/topology", YOURS);

    const stops: (Element | null)[] = [
      ...document.querySelectorAll("main .topology-map :is(a, button)"),
    ];

    const [first] = stops;
    const last = stops.length - 1;

    const walked = [
      { key: "ArrowDown", to: 1 },
      { key: "ArrowDown", to: 2 },
      { key: "ArrowUp", to: 1 },
      { key: "End", to: last },
      { key: "ArrowDown", to: last },
      { key: "Home", to: 0 },
      { key: "ArrowUp", to: 0 },
    ];

    if (first instanceof HTMLElement) {
      first.focus();
    }

    expect(
      walked.map(({ key }) => {
        document.activeElement?.dispatchEvent(
          new KeyboardEvent("keydown", { bubbles: true, key })
        );

        return stops.indexOf(document.activeElement);
      })
    ).toEqual(walked.map(({ to }) => to));
  });
});

describe("a poll", () => {
  test("leaves the order, the focus and the nodes as they were", async () => {
    const first = listening("lab-01");
    const second = listening("lab-1");

    await at("#/topology", [first, second]);

    const before = things();
    const held = thing("service/lab-1/caddy");
    held?.focus();

    await at("#/topology", [second, { ...first, state: "offline" }]);

    expect(things()).toEqual(before);
    expect(document.activeElement).toBe(held);
  });

  test("draws no line again when only a number moved", async () => {
    await at("#/topology", YOURS);

    const lines = document.querySelector("main .topology-wires");
    const seen: MutationRecord[] = [];

    const watch = new MutationObserver((records) => {
      seen.push(...records);
    });

    expect(lines?.querySelectorAll("path").length).toBeGreaterThan(0);

    if (lines !== null) {
      watch.observe(lines, {
        attributes: true,
        childList: true,
        subtree: true,
      });
    }

    await at("#/topology", [
      server("cloud-2", { latencyMs: 12 }),
      listening("box-1", { latencyMs: 31 }),
      { ...peer },
    ]);

    seen.push(...watch.takeRecords());
    watch.disconnect();
    expect(seen).toEqual([]);
  });

  test("keeps the focus while the fleet outgrows the map that names each service, and back", async () => {
    const fleet = Array.from({ length: 8 }, (_, i) => listening(`build-${i}`));

    await at("#/topology", fleet);

    machineAt("build-4")?.focus();

    await at("#/topology", [...fleet, listening("build-8")]);
    expect(thing("service/build-4/caddy")).toBeNull();
    expect(document.activeElement).toBe(machineAt("build-4"));

    const failing = listening("build-4", {
      host: {
        ...HOST,
        services: [
          { ...running("caddy.service", 443), active: "failed", sub: "failed" },
        ],
      },
    });

    await at("#/topology", [
      ...fleet.filter(({ name }) => name !== "build-4"),
      listening("build-8"),
      failing,
    ]);
    expect(thing("service/build-4/caddy.service")).not.toBeNull();
    expect(document.activeElement).toBe(machineAt("build-4"));
  });

  test("does not take the focus to what is picked", async () => {
    await at("#/topology/project/edge-7/shop");
    thing("project/edge-7/wiki")?.focus();

    await at("#/topology/project/edge-7/shop", [{ ...EDGE }, peer]);

    expect(document.activeElement).toBe(thing("project/edge-7/wiki"));
  });

  test("moves the page to a pick once, and not again", async () => {
    const scroll = spyOn(HTMLElement.prototype, "scrollIntoView");

    await at("#/topology/project/edge-7/shop");
    const times = scroll.mock.calls.length;

    await at("#/topology/project/edge-7/shop", [{ ...EDGE }, peer]);
    expect(scroll.mock.calls).toHaveLength(times);

    scroll.mockRestore();
  });
});

describe("the search", () => {
  const fleet = [
    ...Array.from({ length: 12 }, (_, i) => listening(`build-${i}`)),
    EDGE,
    peer,
  ];

  test("finds a thing on the map and leaves the others where they are", async () => {
    await at("#/topology", fleet);
    const before = things();

    await search(" DESK ");
    expect(having("found")).toEqual(["machine/desk/desk"]);
    expect(things()).toEqual(before);
    expect(textOf(document.querySelector("main .topology"))).toContain(
      "1 thing found"
    );

    await search("missing");
    expect(having("found")).toEqual([]);
    expect(textOf(document.querySelector("main"))).toContain(
      "No name or port on the map holds “missing”."
    );

    await click(buttonOf("Clear the search"));
    expect(box()?.value).toBe("");
    expect(things()).toEqual(before);
  });

  test("finds a project with what it leads to, and a folded service by its port", async () => {
    await at("#/topology", fleet);

    await search("shop");
    expect(having("found").toSorted()).toEqual([
      "database/edge-7/shop-db",
      "domain/edge-7/shop.example.com",
      "project/edge-7/shop",
    ]);

    await search("6379");
    expect(having("found")).toHaveLength(12);
  });

  test("picks the first it found with Enter", async () => {
    await at("#/topology", YOURS);

    await press(box(), "Enter");
    expect(location.hash).toBe("");

    await search("22");
    await press(box(), "Enter");
    expect(location.hash).toBe("#/topology/service/cloud-2/ssh.service");
  });

  test("gives focus to what it picked, and not to where the person was before", async () => {
    await at("#/topology", YOURS);
    thing("service/box-1/caddy")?.focus();
    box()?.focus();
    await search("22");
    await press(box(), "Enter");
    await at("#/topology/service/cloud-2/ssh.service", YOURS);
    expect(document.activeElement).toBe(panel());

    await at("#/topology", YOURS);
    expect(document.activeElement).toBe(thing("service/cloud-2/ssh.service"));
  });

  test("lets go of what is picked", async () => {
    await at("#/topology", YOURS);
    location.hash = "#/topology/tailscale";
    await at("#/topology/tailscale", YOURS);

    await search("caddy");
    expect(location.hash).toBe("#/topology");
  });
});

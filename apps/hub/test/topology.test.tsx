import { afterEach, beforeAll, describe, expect, spyOn, test } from "bun:test";

import { loadTopology } from "@/components/use-topology-page";
import { countWords } from "@/lib/host";
import type { Host, Machine } from "@/lib/machines";
import type { Project } from "@/lib/projects";
import type { ProjectsState } from "@/lib/projects-store";
import type { Role } from "@/lib/roles";
import { parseRoute } from "@/lib/route";
import { pickIdOf } from "@/lib/topology";

import { database, databaseMachine } from "./support/databases";
import { DEVICES, MACHINES, mixesOf, namesOf } from "./support/kinds";
import { livePage, machine } from "./support/live-page";
import { project } from "./support/projects";
import { puttingOff } from "./support/put-off";
import { step } from "./support/step";

const { show } = livePage(1280);

beforeAll(loadTopology);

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

const REM = 16;
const AT = /translate\((?<x>[\d.]+)rem, (?<y>[\d.]+)rem\)/u;

const standing = ({ style }: HTMLElement) => {
  const { x = 0, y = 0 } = AT.exec(style.transform)?.groups ?? {};

  const [height, width] = [style.height, style.width].map(
    (each) => (Number(each.replace("rem", "")) || 2) * REM
  );

  return new DOMRect(Number(x) * REM, Number(y) * REM, width, height);
};

const placeOf = (id: string) => {
  const element = thing(id);

  return element === null ? undefined : standing(element);
};

const fold = () =>
  document.querySelector<HTMLElement>("main .topology [aria-expanded]");

const panel = () => document.querySelector("main .topology-panel");

const isMoving = () =>
  document.querySelector("main .topology-map[data-opening]") !== null;

const outline = () =>
  things().flatMap((each) => {
    const label = each.closest("ul")?.getAttribute("aria-label");

    return label === undefined ? [] : [[label, each.dataset.thing]];
  });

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

const LOCAL = machine("lab-1", {
  host: {
    ...HOST,
    ports: Array.from({ length: 20 }, (_, each) =>
      socket(`local-${each}`, 9000 + each, "localhost")
    ),
  },
});

const YOURS = [server("cloud-2"), listening("box-1"), peer];

afterEach(() => {
  location.hash = "";
});

describe("the map", () => {
  test("is a list too: what is outside, and each machine with its zones and what is in them", async () => {
    await at("#/topology", YOURS);

    expect(outline()).toEqual([
      ["Outside", "internet"],
      ["Devices", "machine/desk/desk"],
      ["Machines on Tailscale", "machine/cloud-2/cloud-2"],
      ["Internet may reach, on cloud-2", "service/cloud-2/ssh.service"],
      ["Machines not on Tailscale", "machine/box-1/box-1"],
      ["Internet may reach, on box-1", "service/box-1/caddy"],
      ["This machine only, on box-1", "service/box-1/redis"],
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

  test.each(
    mixesOf(MACHINES).map(
      (own) => [namesOf(own), own, countWords(own.length, "machine")] as const
    )
  )(
    "counts these machines as Home and Machines do, and two devices apart: %s",
    async (_names, own, said) => {
      await at("#/topology", [...own, ...DEVICES], ready([]));

      expect(textOf(document.querySelector("main .topology p"))).toStartWith(
        `${said}, 2 other devices`
      );
    }
  );

  test("counts a device a project names as no machine either", async () => {
    await at(
      "#/topology",
      [EDGE, peer],
      ready([project("shop", { machine: "desk" })])
    );

    expect(textOf(document.querySelector("main .topology p"))).toStartWith(
      "1 machine, 1 other device"
    );
  });

  test("counts what is on it, and leads to what needs a look", async () => {
    await at("#/topology", YOURS);

    const sum = document.querySelector("main .topology p");
    const wanted = sum?.querySelector("a");

    expect(textOf(sum)).toBe("2 machines, 1 other device, 1 needs a look");
    expect(wanted?.getAttribute("href")).toBe(
      machineAt("cloud-2")?.getAttribute("href")
    );
    expect(textOf(machineAt("cloud-2"))).toContain(
      "Disk 91% full. Over Tailscale"
    );
  });

  test("folds what only the machine itself reaches where that is much, and opens it", async () => {
    await at("#/topology", [LOCAL]);
    expect(thing("service/lab-1/local-19")).toBeNull();

    expect(fold()?.getAttribute("aria-expanded")).toBe("false");
    expect(textOf(fold())).toContain("more on lab-1");
    fold()?.focus();

    await click(fold());
    expect(thing("service/lab-1/local-19")).not.toBeNull();
    expect(fold()?.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(fold());

    await click(fold());
    expect(thing("service/lab-1/local-19")).toBeNull();
  });

  test("moves what is on it to make room for what a person opens, and for nothing else", async () => {
    await at("#/topology", [LOCAL]);
    expect(isMoving()).toBe(false);

    await click(fold());
    expect(isMoving()).toBe(true);

    await at("#/topology", [LOCAL, listening("box-1")]);
    expect(thing("service/box-1/caddy")).not.toBeNull();
    expect(isMoving()).toBe(false);
  });

  test("shrinks machines with nothing wrong once there are many", async () => {
    const fleet = Array.from({ length: 9 }, (_, i) => listening(`build-${i}`));

    await at("#/topology", [...fleet, server("cloud-2")]);

    expect(thing("service/cloud-2/ssh.service")).not.toBeNull();
    expect(thing("service/build-4/caddy")).toBeNull();
    expect(
      machineAt("build-4")?.closest("ul")?.getAttribute("aria-label")
    ).toBe("9 more machines not on Tailscale");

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

  test("of a domain marks the project that answers there", async () => {
    await at("#/topology/domain/edge-7/shop.example.com");

    expect(thing("project/edge-7/shop")?.getAttribute("aria-current")).toBe(
      "true"
    );
    expect(textOf(panel()?.querySelector("h2"))).toBe("shop.example.com");
  });

  test("numbers the way to it on the map and in words", async () => {
    await at("#/topology/database/edge-7/shop-db");

    const steps = [...(panel()?.querySelectorAll("ol li") ?? [])].map(
      (each) => [
        textOf(each.querySelector(".topology-step")),
        textOf(each.lastElementChild),
      ]
    );

    expect(steps).toEqual([
      ["1", "Someone on the internet opens shop.example.com"],
      ["2", "shop answers"],
      ["3", "shop-db keeps the data of shop"],
    ]);

    expect(
      ["internet", "project/edge-7/shop", "database/edge-7/shop-db"].map((id) =>
        textOf(thing(id)?.querySelector(".topology-step"))
      )
    ).toEqual(["1", "2", "3"]);
  });

  test("brings a folded thing out of its fold", async () => {
    await at("#/topology/service/lab-1/local-19", [LOCAL]);

    expect(thing("service/lab-1/local-19")?.getAttribute("aria-current")).toBe(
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

  test("of a way out that nothing takes says what would", async () => {
    await at("#/topology/s3");

    expect(textOf(panel())).toContain(
      "No machine keeps its agents’ memory there."
    );
    expect(having("lit")).toEqual([]);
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
  test("steps to what is next to it on the map, and to its ends", async () => {
    await at("#/topology", [LOCAL]);

    for (const each of things()) {
      each.getBoundingClientRect = () => standing(each);
    }

    const from = "service/lab-1/local-0";
    const all = things();
    thing(from)?.focus();

    const walked = [
      "ArrowRight",
      "ArrowDown",
      "ArrowLeft",
      "ArrowUp",
      "End",
      "Home",
      "ArrowUp",
    ].map((key) => {
      document.activeElement?.dispatchEvent(
        new KeyboardEvent("keydown", { bubbles: true, key })
      );

      return document.activeElement;
    });

    const [right, down, left, up, end, home, stay] = walked.map((each) =>
      each instanceof HTMLElement ? (each.dataset.thing ?? "") : ""
    );

    const spots = [from, right, down, left, up].map((id) => placeOf(id ?? ""));
    const [first, second, third, fourth, fifth] = spots;

    expect(second?.y).toBe(first?.y);
    expect(second?.x).toBeGreaterThan(first?.x ?? 0);
    expect(third?.x).toBe(second?.x);
    expect(third?.y).toBeGreaterThan(second?.y ?? 0);
    expect(fourth?.y).toBe(third?.y);
    expect(fourth?.x).toBe(first?.x);
    expect(fifth).toEqual(first);

    expect(end).toBe(all.at(-1)?.dataset.thing);
    expect(home).toBe(all[0]?.dataset.thing);
    expect(stay).toBe(home);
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

  test("leaves a service that fails where it was, though it listens on nothing", async () => {
    await at("#/topology", YOURS);

    const [order, spots] = [
      outline(),
      things().map((each) => each.style.transform),
    ];

    await at("#/topology", [
      server("cloud-2", {
        host: {
          ...HOST,
          services: [
            { ...running("ssh.service", 22), active: "failed", ports: [] },
          ],
        },
      }),
      listening("box-1"),
      peer,
    ]);

    expect(textOf(thing("service/cloud-2/ssh.service"))).toContain("Failed");
    expect(outline()).toEqual(order);
    expect(things().map((each) => each.style.transform)).toEqual(spots);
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

const ENOUGH_FOR_MANY_SLICES = 24;

describe("a large map", () => {
  const webs = Array.from(
    { length: ENOUGH_FOR_MANY_SLICES },
    (_, each) => `web-${each}`
  );

  const databases = webs.map((name) =>
    database(`${name}-db`, {
      projects: [{ connected: true, env: "DATABASE_URL", project: name }],
    })
  );

  const large = ["large-1", "large-2", "large-3"].map((name) =>
    databaseMachine(name, databases)
  );

  const projects = ready(
    large.flatMap(({ name }) =>
      webs.map((each) => project(each, { machine: name }))
    )
  );

  test("waits as its skeleton, and then keeps all it showed until the next is ready", async () => {
    const off = puttingOff();

    await at("#/topology", large.slice(1), projects);
    expect(things()).toHaveLength(0);
    expect(document.querySelector("main [aria-busy=true]")).not.toBeNull();

    await step(off.finish);
    expect(machineAt("large-2")).not.toBeNull();

    const before = outline();

    await at("#/topology/machine/large-1", large, projects);
    expect(outline()).toEqual(before);
    expect(panel()).toBeNull();

    await step(off.finish);
    expect(machineAt("large-1")?.getAttribute("aria-current")).toBe("true");
    expect(textOf(panel())).toContain("large-1");
    off.stop();
  });

  test("gives a pick no focus once the person went on to something else", async () => {
    const off = puttingOff();

    await at("#/topology", large.slice(2), projects);
    await step(off.finish);
    machineAt("large-3")?.focus();

    await at("#/topology/machine/large-2", large.slice(1), projects);
    expect(panel()).toBeNull();
    await step(off.finish);
    expect(document.activeElement).toBe(panel());

    await at("#/topology/machine/large-1", large, projects);
    machineAt("large-3")?.focus();
    await step(off.finish);

    expect(textOf(panel())).toContain("large-1");
    expect(document.activeElement).toBe(machineAt("large-3"));
    off.stop();
  });

  test("shows a state that changes at once", async () => {
    const off = puttingOff();

    await at("#/topology", large, projects);
    await step(off.finish);

    await at(
      "#/topology",
      large.map((each) => ({ ...each, state: "offline" as const })),
      projects
    );

    expect(machineAt("large-1")?.dataset.off).toBe("");
    expect(off.left()).toBe(0);
    off.stop();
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

  test("finds a project with what it leads to, and a service of a small machine by its port", async () => {
    await at("#/topology");

    await search("shop");
    expect(having("found").toSorted()).toEqual([
      "database/edge-7/shop-db",
      "project/edge-7/shop",
    ]);

    await at("#/topology", fleet);

    await search("shop");
    expect(having("found")).toEqual(["machine/edge-7/edge-7"]);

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

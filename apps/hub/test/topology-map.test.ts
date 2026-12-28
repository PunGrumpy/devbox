import { describe, expect, test } from "bun:test";

import type { Host, Machine } from "@/lib/machines";
import type { Talk } from "@/lib/talks";
import { graphOf, idOf } from "@/lib/topology";
import type { Fleet, Graph, ThingKind } from "@/lib/topology";
import { linksOf, litOf, partsOf } from "@/lib/topology-links";
import type { Look } from "@/lib/topology-links";
import {
  FEW_MACHINES,
  firstOn,
  formOf,
  mapOf,
  troubledIn,
  wantedIn,
} from "@/lib/topology-map";
import type { Card, Drawing, Shown } from "@/lib/topology-map";
import { dOf } from "@/lib/topology-wires";
import { peersText } from "@/lib/topology-words";

import { seeded } from "../../../packages/cli/test/search/search";
import { database, databaseMachine } from "./support/databases";
import { fleetIn } from "./support/fleet";
import { machine } from "./support/machine";
import { project } from "./support/projects";

const SEEDS = Array.from({ length: 150 }, (_, seed) => seed);
const FORMS = ["wide", "narrow", "phone"] as const;
const DISK = 500_000_000_000;

const NOTHING = {
  form: "wide",
  line: null,
  open: new Set<string>(),
  out: new Set<string>(),
  whole: new Set<string>(),
} satisfies Shown;

const drawn = (graph: Graph, shown: Partial<Shown> = {}) =>
  mapOf(graph, linksOf(graph, []), {
    ...NOTHING,
    whole: new Set(troubledIn(graph)),
    ...shown,
  });

const everyRow = ({ fold, rows }: Card) => [...rows, ...(fold?.rows ?? [])];

const rowIds = ({ cards }: Drawing) =>
  cards.flatMap((card) => everyRow(card).map(({ id }) => id));

const idFor = (kind: ThingKind, name: string, on: string) =>
  idOf({ kind, name, machine: on });

const peersOf = (graph: Graph, id: string) => {
  const thing = graph.things.get(id);

  return thing === undefined ? "missing" : peersText(graph, thing);
};

type Port = Host["ports"][number];

const socket = (process: string, port: number, address = "*") =>
  ({ address, port, process, protocol: "tcp" }) satisfies Port;

const service = (
  unit: string,
  ports: readonly number[],
  state: "failed" | "running" = "running"
) =>
  ({
    active: state === "failed" ? "failed" : "active",
    description: "",
    ports: ports.map((port) => ({ port, protocol: "tcp" })),
    restarts: 0,
    since: null,
    sub: state,
    unit,
  }) satisfies Host["services"][number];

const onTailnet = (name: string) => ({
  dns: `${name}.tailnet.example`,
  ip: `tailscale-${name}`,
  lastSeen: null,
  online: true,
  os: "linux",
});

interface ServerOver {
  ports?: readonly Port[];
  services?: Host["services"];
  used?: number;
}

const server = (
  name: string,
  { ports = [], services = [], used = 60 }: ServerOver = {}
) => {
  const { host } = databaseMachine(name, []);

  if (host === undefined) {
    throw new Error("a machine with databases reports");
  }

  return machine(name, {
    host: {
      ...host,
      disks: [
        {
          device: "/dev/vda1",
          fs: "ext4",
          mount: "/",
          total: DISK,
          used: (DISK * used) / 100,
        },
      ],
      ports: [...ports],
      services: [...services],
    },
    tailscale: onTailnet(name),
  }) satisfies Machine;
};

const T3 = service("t3code@demo.service", [3773]);
const SSH = service("ssh.service", [22]);
const TAILSCALED = service("tailscaled.service", [41_641]);

const YOURS = {
  machines: [
    server("box-1", {
      ports: [
        socket("node", 3773),
        socket("sshd", 22),
        socket("Xvnc", 5999),
        socket("tailscaled", 41_641),
        socket("containerd", 44_479, "127.0.0.1"),
      ],
      services: [SSH, T3, TAILSCALED, service("containerd.service", [44_479])],
    }),
    server("cloud-2", {
      ports: [socket("sshd", 22), socket("tailscaled", 41_641)],
      services: [SSH, TAILSCALED],
      used: 91,
    }),
    machine("laptop", {
      kind: "mac",
      spoke: null,
      t3: null,
      tailscale: onTailnet("laptop"),
    }),
  ],
  projects: [],
} satisfies Fleet;

const namesOf = ({ things }: Graph, rows: Card["rows"]) =>
  rows.map(({ id }) => things.get(id)?.name);

const cardOf = ({ cards }: Drawing, id: string) => {
  const card = cards.find((each) => each.id === id);

  if (card === undefined) {
    throw new Error(`no card ${id}`);
  }

  return card;
};

const endsIn = ({ cards, wires }: Drawing, look: Look) => {
  const right = Math.max(...cards.map(({ x }) => x));

  return dOf(wires, look).split(`H${right}`).length - 1;
};

const cardFor = (drawing: Drawing, name: string) =>
  cardOf(drawing, idFor("machine", name, name));

describe("the map of any fleet", () => {
  test("gives each thing one row, or counts it in a fold", () => {
    for (const seed of SEEDS) {
      const graph = graphOf(fleetIn(seeded(seed)));
      const { servers } = partsOf(graph);
      const drawing = drawn(graph);
      const ids = rowIds(drawing);

      expect({ seed, twice: ids.length - new Set(ids).size }).toEqual({
        seed,
        twice: 0,
      });

      for (const { machine: self, things } of servers) {
        const { fold, rows } = cardOf(drawing, self.id);

        expect({ seed, held: rows.length + (fold?.count ?? 0) }).toEqual({
          seed,
          held: things.length,
        });
      }
    }
  });

  test("keeps its cards clear of each other and inside its size", () => {
    for (const seed of SEEDS) {
      const graph = graphOf(fleetIn(seeded(seed)));
      const open = new Set(graph.sites.map((site) => site.machine.id));

      for (const form of FORMS) {
        const { cards, height, width } = drawn(graph, { form, open });

        const outside = cards.filter(
          (card) =>
            card.x < 0 ||
            card.y < 0 ||
            card.x + card.width > width ||
            card.y + card.height > height + 1
        );

        const over = cards.filter((card) =>
          cards.some(
            (other) =>
              other !== card &&
              other.x === card.x &&
              other.y <= card.y &&
              other.y + other.height > card.y
          )
        );

        expect({
          form,
          seed,
          outside: form === "phone" ? [] : outside,
          over: form === "phone" ? [] : over,
        }).toEqual({ form, seed, outside: [], over: [] });
      }
    }
  });

  test("draws every link that leads in, and none of them twice", () => {
    for (const seed of SEEDS) {
      const graph = graphOf(fleetIn(seeded(seed)));
      const links = linksOf(graph, []);
      const { wires } = drawn(graph);

      expect({
        seed,
        keys: wires.flatMap(({ keys }) => keys).toSorted(),
      }).toEqual({ seed, keys: links.map(({ key }) => key).toSorted() });
    }
  });

  test("says the same for a poll that only moved a number", () => {
    for (const seed of SEEDS) {
      const fleet = fleetIn(seeded(seed));

      const moved = {
        ...fleet,
        machines: fleet.machines.map((each) => ({ ...each, latencyMs: 41 })),
      };

      expect(drawn(graphOf(moved))).toEqual(drawn(graphOf(fleet)));
    }
  });
});

describe("two servers with no projects", () => {
  const graph = graphOf(YOURS);
  const drawing = drawn(graph);

  test("show what a person runs, and fold what only the machine itself reaches", () => {
    const { fold, rows } = cardFor(drawing, "box-1");

    expect(namesOf(graph, rows)).toEqual(["T3 Code", "OpenSSH", "Xvnc"]);
    expect(fold).toEqual({
      count: 2,
      hasTailscale: true,
      isOpen: false,
      rows: [],
    });
  });

  test("have the laptop on the card of Tailscale, and not among the servers", () => {
    expect(namesOf(graph, cardOf(drawing, "tailscale").rows)).toEqual([
      "laptop",
    ]);
    expect(drawing.cards.map(({ kind }) => kind)).toEqual([
      "internet",
      "tailscale",
      "machine",
      "machine",
    ]);
  });

  test("have a line that may be to each open port, and one that is to each machine", () => {
    expect(cardOf(drawing, "internet").notes).toEqual(["4 ports may be open"]);
    expect(endsIn(drawing, "may")).toBe(4);
    expect(endsIn(drawing, "known")).toBe(2);
    expect(dOf(drawing.wires, "broken")).toBe("");
  });

  test("end a line at the middle of its row", () => {
    const card = cardFor(drawing, "box-1");
    const link = `leads internet ${idFor("service", "ssh.service", "box-1")}`;

    const dot = drawing.dots.find(
      ({ keys, look }) => look === "may" && keys.includes(link)
    );

    expect(dot).toMatchObject({ x: card.x, y: card.y + 50 + 36 + 18 });
  });

  test("have a line from the laptop to the service it is connected to", () => {
    const ssh = idFor("service", "ssh.service", "box-1");
    const laptop = idFor("machine", "laptop", "laptop");

    const talk = {
      agoMs: 0,
      from: { holders: [], kind: "machine", machine: "laptop" },
      id: "laptop to ssh",
      open: 1,
      port: 22,
      to: {
        holders: [{ kind: "service", name: "ssh.service" }],
        kind: "machine",
        machine: "box-1",
      },
    } satisfies Talk;

    const links = linksOf(graph, [talk]);
    const key = `talks ${laptop} ${ssh}`;
    const talked = mapOf(graph, links, NOTHING);
    const ways = cardOf(talked, "tailscale");
    const box = cardFor(talked, "box-1");

    expect(links.map((link) => link.key)).toContain(key);
    expect(
      talked.dots.flatMap(({ keys, x }) => (keys.includes(key) ? [x] : []))
    ).toEqual([box.x, ways.x + ways.width]);
    expect(litOf(graph, links, laptop)?.ids.has(ssh)).toBe(true);
    expect(talked.cards).toEqual(
      mapOf(graph, linksOf(graph, []), NOTHING).cards
    );
  });

  test("name the machines and devices that reach one over Tailscale", () => {
    const [box, ssh, containerd] = [
      idFor("machine", "box-1", "box-1"),
      idFor("service", "ssh.service", "box-1"),
      idFor("service", "containerd.service", "box-1"),
    ].map((id) => peersOf(graph, id));

    expect(box).toBe("cloud-2 and laptop");
    expect(ssh).toBe("cloud-2 and laptop");
    expect(containerd).toBeNull();
  });

  test("give the first of what a search found from the top, whichever way it lists them", () => {
    const [ssh, box] = [
      idFor("service", "ssh.service", "cloud-2"),
      idFor("machine", "box-1", "box-1"),
    ];

    expect(firstOn(drawing, new Set([ssh, box]))).toBe(box);
    expect(firstOn(drawing, new Set([ssh]))).toBe(ssh);
    expect(firstOn(drawing, new Set(["gone"]))).toBeNull();
  });

  test("say that a full disk wants a look", () => {
    expect(troubledIn(graph)).toEqual([idFor("machine", "cloud-2", "cloud-2")]);
    expect(
      graph.things.get(idFor("machine", "cloud-2", "cloud-2"))
    ).toMatchObject({ text: "Disk 91% full", trouble: "look" });
  });

  test("bring a folded thing out once it is picked, and leave the rest in", () => {
    const id = idFor("service", "containerd.service", "box-1");

    const { fold, rows } = cardFor(
      drawn(graph, { out: new Set([id]) }),
      "box-1"
    );

    expect(namesOf(graph, rows)).toContain("containerd");
    expect(fold?.count).toBe(1);
  });

  test("keep the end of the card where it was when a person opens it", () => {
    const { id } = cardFor(drawing, "box-1");
    const { fold, rows } = cardOf(drawn(graph, { open: new Set([id]) }), id);

    expect(rows).toHaveLength(3);
    expect(namesOf(graph, fold?.rows ?? [])).toEqual([
      "containerd",
      "Tailscale",
    ]);
  });
});

describe("a service that failed", () => {
  const graph = graphOf({
    machines: [
      server("box-1", {
        services: [
          service("backup-home.service", [], "failed"),
          service("cron.service", []),
        ],
      }),
    ],
    projects: [],
  });

  test("has a row though it listens on nothing, and one that runs has none", () => {
    expect(namesOf(graph, cardFor(drawn(graph), "box-1").rows)).toEqual([
      "backup-home",
    ]);
    expect(troubledIn(graph)).toHaveLength(1);
  });
});

test("what failed comes before what only wants a look", () => {
  const graph = graphOf({
    machines: [
      server("box-1", { used: 91 }),
      server("cloud-2", { services: [service("web.service", [], "failed")] }),
    ],
    projects: [],
  });

  expect(wantedIn(graph).map(({ name }) => name)).toEqual(["web", "box-1"]);
});

test("a database whose last backup failed wants a look while it runs", () => {
  const graph = graphOf({
    machines: [
      databaseMachine("edge-7", [
        database("calm"),
        database("shop-db", {
          backup: {
            dumps: [],
            last: {
              at: "2026-12-02T03:40:00Z",
              last: "failed",
              workedAt: null,
            },
            running: false,
          },
        }),
      ]),
    ],
    projects: [],
  });

  expect(wantedIn(graph).map(({ name, text }) => [name, text])).toEqual([
    ["shop-db", "Last backup failed"],
  ]);
});

describe("projects", () => {
  const graph = graphOf({
    machines: [
      databaseMachine("edge-7", [
        database("shop-db", {
          projects: [
            { connected: true, project: "shop", env: "DATABASE_URL" },
            { connected: true, project: "api", env: "DATABASE_URL" },
          ],
        }),
        database("alone"),
      ]),
    ],
    projects: [
      project("api", { running: false }),
      project("blog"),
      project("shop"),
    ],
  });

  test("stand in the order a visitor goes through them", () => {
    expect(namesOf(graph, cardFor(drawn(graph), "edge-7").rows)).toEqual([
      "api.example.com",
      "api",
      "shop.example.com",
      "shop",
      "shop-db",
      "blog.example.com",
      "blog",
      "alone",
    ]);
  });

  test("have a broken line only at the end that leads to what does not answer", () => {
    const drawing = drawn(graph);
    const broken = dOf(drawing.wires, "broken");

    expect(endsIn(drawing, "broken")).toBe(1);
    expect(broken).toStartWith("M");
    expect(broken).not.toContain("V");
    expect(endsIn(drawing, "known")).toBe(2);
  });

  test("stay lit with all they need, and leave the others out", () => {
    const links = linksOf(graph, []);
    const lit = litOf(graph, links, idFor("project", "shop", "edge-7"));

    const names = [...(lit?.ids ?? [])].flatMap(
      (id) => graph.things.get(id)?.name ?? id
    );

    expect(names.toSorted()).toEqual([
      "edge-7",
      "internet",
      "shop",
      "shop-db",
      "shop.example.com",
    ]);
    expect(lit?.links.size).toBe(1);
  });
});

describe("what stays lit", () => {
  const graph = graphOf(YOURS);
  const links = linksOf(graph, []);

  const litBy = (id: string) => {
    const lit = litOf(graph, links, id);

    return {
      lines: lit?.links.size,
      things: [...(lit?.ids ?? [])]
        .flatMap((each) => graph.things.get(each)?.name ?? each)
        .toSorted(),
    };
  };

  test("is all that a way in leads to", () => {
    expect(litBy("internet")).toEqual({
      lines: 4,
      things: [
        "OpenSSH",
        "OpenSSH",
        "T3 Code",
        "Xvnc",
        "box-1",
        "cloud-2",
        "internet",
      ],
    });
    expect(litBy("tailscale")).toEqual({
      lines: 2,
      things: ["box-1", "cloud-2", "laptop", "tailscale"],
    });
  });

  test("is every machine for a device on Tailscale", () => {
    expect(litBy(idFor("machine", "laptop", "laptop"))).toEqual({
      lines: 2,
      things: ["box-1", "cloud-2", "laptop", "tailscale"],
    });
  });

  test("is nothing for what is not on the map", () => {
    expect(litOf(graph, links, idFor("project", "gone", "box-1"))).toBeNull();
  });
});

const kinds = ({ cards }: Drawing) => cards.map(({ kind }) => kind);

describe("many machines", () => {
  const fleet = {
    machines: Array.from({ length: FEW_MACHINES + 4 }, (_, at) =>
      server(`box-${at + 1}`, {
        ports: [socket("sshd", 22), socket("dnsmasq", 53, "127.0.0.1")],
        services: [SSH],
        used: at === 4 ? 96 : 40,
      })
    ),
    projects: [],
  } satisfies Fleet;

  const graph = graphOf(fleet);

  test("shrink to a row each, but for one with trouble, which stays whole", () => {
    const drawing = drawn(graph);
    const list = cardOf(drawing, "machines");

    expect(kinds(drawing)).toEqual([
      "internet",
      "tailscale",
      "machine",
      "machines",
    ]);
    expect(cardFor(drawing, "box-5").rows).toHaveLength(1);
    expect(list.rows).toHaveLength(FEW_MACHINES + 3);
    expect(list.rows.every(({ isUnder }) => !isUnder)).toBe(true);
  });

  test("have one line from Tailscale to all of them while each is on it", () => {
    expect(endsIn(drawn(graph), "known")).toBe(2);
  });

  test("draw the stretch that lines share once, however many they are", () => {
    const many = graphOf({
      machines: Array.from({ length: 40 }, (_, at) =>
        server(`box-${at}`, {
          ports: [socket("sshd", 22), socket("node", 3773)],
          services: [SSH, T3],
          used: 91,
        })
      ),
      projects: [],
    });

    const drawing = drawn(many);

    expect(endsIn(drawing, "may")).toBe(80);
    expect(dOf(drawing.wires, "may").split("V")).toHaveLength(3);
    expect(endsIn(drawing, "known")).toBe(40);
    expect(dOf(drawing.wires, "known").split("V")).toHaveLength(3);
  });

  test("open the row of one to what is on it, and to what a search found", () => {
    const line = idFor("machine", "box-2", "box-2");
    const found = idFor("service", "dnsmasq", "box-9");

    const { rows } = cardOf(
      drawn(graph, { line, out: new Set([found]) }),
      "machines"
    );

    expect(rows.filter(({ isUnder }) => isUnder).map(({ id }) => id)).toEqual([
      idFor("service", "ssh.service", "box-2"),
      found,
    ]);
  });
});

describe("the form of the map", () => {
  test("follows its width, and is wide before that is known", () => {
    expect([0, 366, 639, 640, 999, 1000].map(formOf)).toEqual([
      "wide",
      "phone",
      "phone",
      "narrow",
      "narrow",
      "wide",
    ]);
  });
});

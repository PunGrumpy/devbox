import { describe, expect, test } from "bun:test";

import { snapshotSchema } from "@/lib/machines";
import { listenersOn, REACHES, reachOf, unitsIn } from "@/lib/reach";
import { jsonSchema, keepSame } from "@/lib/same";
import { graphOf, idOf, walk } from "@/lib/topology";
import type { Fleet, Graph, Site, ThingKind } from "@/lib/topology";
import { flowOf } from "@/lib/topology-flow";
import type { Placed } from "@/lib/topology-flow";
import { hasTold, placesOf } from "@/lib/topology-order";
import type { Places } from "@/lib/topology-order";
import { doorsOf, stopText, unknownOn } from "@/lib/topology-words";

import { seeded } from "../../../packages/cli/test/search/search";
import { database, databaseMachine } from "./support/databases";
import { fleetIn, listeningIn, shuffled } from "./support/fleet";
import { machine } from "./support/live-page";
import { project } from "./support/projects";

const SEEDS = Array.from({ length: 150 }, (_, seed) => seed);
const WAYS = ["needs", "neededBy"] as const;

const everyFleet = (check: (fleet: Fleet, seed: number) => void) => {
  for (const seed of SEEDS) {
    check(fleetIn(seeded(seed)), seed);
  }
};

const v4 = (...parts: readonly number[]) => parts.join(".");

const idsOf = (things: readonly { id: string }[]) => things.map(({ id }) => id);

const twice = (names: readonly string[]) =>
  names.filter((name, at) => names.indexOf(name) !== at);

const saidOf = (graph: Graph) =>
  [...graph.things.values()].map((thing) => ({
    id: thing.id,
    said: stopText(graph, thing),
    walks: WAYS.map((way) => idsOf(walk(graph, thing.id, way))),
  }));

const thingIn = (
  graph: Graph,
  kind: ThingKind,
  name: string,
  on = "edge-7"
) => {
  const thing = graph.things.get(idOf({ kind, name, machine: on }));

  if (thing === undefined) {
    throw new Error(`no ${kind} ${name}`);
  }

  return thing;
};

const siteNamed = ({ sites }: Graph, name: string) => {
  const site = sites.find(({ machine: { name: each } }) => each === name);

  if (site === undefined) {
    throw new Error(`no machine ${name}`);
  }

  return site;
};

describe("the graph", () => {
  test("says the same whichever way the hub lists its machines, projects and databases", () => {
    everyFleet((fleet, seed) => {
      const random = seeded(seed + 1000);

      const other = {
        machines: shuffled(random, fleet.machines).map((each) =>
          each.host === undefined
            ? each
            : {
                ...each,
                host: {
                  ...each.host,
                  databases: shuffled(random, each.host.databases ?? []),
                  ports: shuffled(random, each.host.ports),
                },
              }
        ),
        projects: shuffled(random, fleet.projects),
        tunnels: shuffled(random, fleet.tunnels ?? []),
      };

      expect({ seed, said: saidOf(graphOf(other)) }).toEqual({
        seed,
        said: saidOf(graphOf(fleet)),
      });
    });
  });

  test("names nothing twice, and no walk comes back to where it began", () => {
    everyFleet((fleet, seed) => {
      const graph = graphOf(fleet);

      const all = graph.sites.flatMap(({ machine: self, things }) =>
        idsOf([self, ...things])
      );

      expect({ seed, twice: twice(all) }).toEqual({ seed, twice: [] });

      for (const { id, walks } of saidOf(graph)) {
        for (const ids of walks) {
          expect({ id, seed, twice: twice([id, ...ids]) }).toEqual({
            id,
            seed,
            twice: [],
          });
        }
      }
    });
  });

  test("agrees with itself: what a thing needs is needed by it", () => {
    everyFleet((fleet, seed) => {
      const graph = graphOf(fleet);

      for (const id of graph.things.keys()) {
        for (const need of walk(graph, id, "needs")) {
          const back = idsOf(walk(graph, need.id, "neededBy"));

          expect({ id, seed, isBack: back.includes(id), to: need.id }).toEqual({
            id,
            seed,
            isBack: true,
            to: need.id,
          });
        }
      }
    });
  });

  test("ends a walk that goes round", () => {
    const ring = graphOf({
      machines: [machine("a"), machine("b"), machine("c")],
      projects: [],
    });

    const [a = "", b = "", c = ""] = [...ring.things.keys()];

    const lines = [
      { from: a, holds: true, kind: "uses", to: b },
      { from: b, holds: true, kind: "uses", to: c },
      { from: c, holds: true, kind: "uses", to: a },
      { from: a, holds: true, kind: "uses", to: a },
    ] as const;

    expect(idsOf(walk({ ...ring, lines }, a, "needs"))).toEqual([b, c]);
  });

  test("keeps the sites of machines a poll said nothing new of", () => {
    const fleet = fleetIn(seeded(5));
    const before = graphOf(fleet);

    const after = graphOf({
      ...fleet,
      machines: fleet.machines.map((each, at) =>
        at === 0 ? { ...each } : each
      ),
    });

    expect(before.sites.length).toBeGreaterThan(1);
    expect(
      after.sites.filter((site, at) => site !== before.sites[at])
    ).toHaveLength(1);
  });

  test("keeps the things on a machine of which only the time of its report moved", () => {
    everyFleet((fleet, seed) => {
      const moved = {
        ...fleet,
        machines: fleet.machines.map((each) => ({
          ...each,
          host:
            each.host === undefined
              ? undefined
              : { ...each.host, receivedAt: "2026-12-02T10:00:15Z" },
          latencyMs: 41,
        })),
      };

      const before = graphOf(fleet).sites;

      const again = graphOf(moved).sites.filter(
        ({ machine: { of }, things }, index) =>
          of.host !== undefined && things !== before[index]?.things
      );

      expect({ again, seed }).toEqual({ again: [], seed });
    });
  });

  test("keeps them from one answer of the hub to the next", () => {
    const { machines } = fleetIn(seeded(5));

    const answerAt = (receivedAt: string, latencyMs: number) =>
      jsonSchema.parse(
        structuredClone({
          generatedAt: receivedAt,
          history: { sampleSeconds: 15, startedAt: receivedAt, states: {} },
          machines: machines.map((each) => ({
            ...each,
            host: each.host && { ...each.host, receivedAt },
            latencyMs,
          })),
          tailscale: true,
        })
      );

    const first = answerAt("2026-12-02T10:00:00Z", 9);
    const next = keepSame(first, answerAt("2026-12-02T10:00:15Z", 41));

    const [before, after] = [first, next].map((answer) =>
      graphOf({ machines: snapshotSchema.parse(answer).machines, projects: [] })
        .sites.filter(({ machine: { of } }) => of.host !== undefined)
        .map(({ things }) => things)
    );

    expect(before?.length).toBeGreaterThan(1);
    expect(after?.filter((things, at) => things !== before?.[at])).toEqual([]);
  });

  test("notices a project that a machine no longer has", () => {
    const edge = machine("edge-7");
    const shop = project("shop");
    const forum = project("forum");
    const both = graphOf({ machines: [edge], projects: [forum, shop] });
    const one = graphOf({ machines: [edge], projects: [forum] });

    expect(both.things.size).toBe(5);
    expect(one.things.size).toBe(3);
  });

  test("follows only a connection that is made", () => {
    const graph = graphOf({
      machines: [
        databaseMachine("edge-7", [
          database("shop-db", {
            projects: [
              { connected: false, project: "blog", env: "DATABASE_URL" },
              { connected: true, project: "shop", env: "DATABASE_URL" },
            ],
          }),
        ]),
      ],
      projects: [project("blog"), project("shop")],
    });

    const stops = walk(
      graph,
      idOf({ kind: "database", machine: "edge-7", name: "shop-db" }),
      "neededBy"
    );

    expect(stops.map(({ name }) => name)).toEqual(["shop.example.com", "shop"]);
  });
});

const overlaps = (
  placed: readonly Placed[],
  of: (place: Placed) => { column: string; y: number }
) =>
  Map.groupBy(placed.map(of), ({ column }) => column)
    .values()
    .toArray()
    .flatMap((column) =>
      column
        .toSorted((a, b) => a.y - b.y)
        .filter(({ y }, at, all) => y - (all[at - 1]?.y ?? -1) < 1)
    );

const everySite = (check: (site: Site, seed: number) => void) => {
  everyFleet((fleet, seed) => {
    for (const site of graphOf(fleet).sites) {
      check(site, seed);
    }
  });
};

describe("the places of things", () => {
  test("stand clear of each other, inside the room kept for them", () => {
    everySite((site, seed) => {
      const { placed, rows, rowsNarrow } = flowOf(site.things, site.lines);

      expect({
        seed,
        narrow: overlaps(placed, ({ thing, yNarrow }) => ({
          column: thing.kind === "database" ? "right" : "left",
          y: yNarrow,
        })),
        outside: placed.filter(
          ({ y, yNarrow }) =>
            y < 0 || y + 1 > rows || yNarrow < 0 || yNarrow + 1 > rowsNarrow
        ),
        wide: overlaps(placed, ({ thing, y }) => ({ column: thing.kind, y })),
      }).toEqual({ seed, narrow: [], outside: [], wide: [] });
    });
  });

  test("hold every project, domain of one and database once", () => {
    everySite((site, seed) => {
      const { apart, placed } = flowOf(site.things, site.lines);

      const shown = [...apart, ...placed.map(({ thing }) => thing)];

      const served = new Set(
        site.lines.flatMap(({ from, kind, to }) =>
          kind === "serves" && to !== site.machine.id ? [from] : []
        )
      );

      const all = site.things.filter(
        ({ id, kind }) =>
          kind === "project" || kind === "database" || served.has(id)
      );

      expect({ seed, ids: idsOf(shown).toSorted() }).toEqual({
        seed,
        ids: idsOf(all).toSorted(),
      });
    });
  });
});

const never = () => false;

const orderOf = (places: Places, sites: readonly Site[]) =>
  [true, false].flatMap((told) =>
    sites.flatMap(({ machine: { name } }) =>
      places.get(name) === told ? [name] : []
    )
  );

const socketAt = (process: string, port: number, address: string) => ({
  address,
  port,
  process,
  protocol: "tcp",
});

const quietIn = (sites: readonly Site[]) => (name: string) =>
  sites.some((site) => site.machine.name === name && !hasTold(site));

describe("the places of the machines", () => {
  test("are first for those that tell something, and hold whatever a poll says", () => {
    for (const seed of SEEDS) {
      const random = seeded(seed);
      const { sites } = graphOf(fleetIn(random));
      const places = placesOf(new Map(), sites, never);

      const order = orderOf(places, sites);

      expect({ seed, last: order.findIndex(quietIn(sites)) }).toEqual({
        seed,
        last: sites.some((site) => !hasTold(site))
          ? sites.filter(hasTold).length
          : -1,
      });

      const next = graphOf(fleetIn(random)).sites.filter(({ machine: each }) =>
        places.has(each.name)
      );

      const after = orderOf(placesOf(places, next, never), next);

      expect({ after, seed }).toEqual({
        after: order.filter((name) => after.includes(name)),
        seed,
      });
    }
  });

  test("change for one that has told since, once the person lets it", () => {
    const quiet = graphOf({ machines: [machine("a")], projects: [] }).sites;

    const told = graphOf({
      machines: [databaseMachine("a", [])],
      projects: [],
    }).sites;

    const places = placesOf(new Map(), quiet, never);

    expect(placesOf(places, told, never)).toBe(places);
    expect(placesOf(places, quiet, () => true)).toBe(places);
    expect(placesOf(places, told, () => true).get("a")).toBe(true);
  });
});

describe("reach", () => {
  test.each([
    ["*", "every"],
    [v4(0, 0, 0, 0), "every"],
    ["::", "every"],
    [`::ffff:${v4(0, 0, 0, 0)}`, "every"],
    [`${v4(127, 0, 0, 53)}%lo`, "machine"],
    [v4(127, 0, 0, 1), "machine"],
    ["::1", "machine"],
    [`::ffff:${v4(127, 0, 0, 1)}`, "machine"],
    [v4(172, 17, 0, 1), "machine"],
    [`${v4(172, 18, 0, 1)}%br-0123456789ab`, "machine"],
    [v4(100, 64, 0, 1), "tailnet"],
    [v4(100, 127, 255, 254), "tailnet"],
    [["fd7a", "115c", "a1e0", "", "1"].join(":"), "tailnet"],
    ["tailscale-ip-1", "tailnet"],
    [v4(100, 128, 0, 1), "some"],
    [v4(100, 63, 0, 1), "some"],
    [v4(192, 0, 2, 7), "some"],
    [`${["fe80", "", "1"].join(":")}%eth0`, "some"],
    ["*%tailscale0", "tailnet"],
    [`${v4(0, 0, 0, 0)}%tailscale0`, "tailnet"],
    [`${["", "", ""].join(":")}%tailscale0`, "tailnet"],
    [`${["fe80", "", "1"].join(":")}%tailscale0`, "tailnet"],
    [`${v4(0, 0, 0, 0)}%docker0`, "machine"],
    ["*%br-0123456789ab", "machine"],
    ["*%lo", "machine"],
    [`${v4(0, 0, 0, 0)}%eth0`, "some"],
    ["*%wg0", "some"],
    ["*%br-lan", "some"],
  ])("reads %s as %s", (address, reach) => {
    expect(reachOf({ address }, "tailscale-ip-1")).toBe(
      REACHES.find((each) => each === reach) ?? "every"
    );
  });

  test("gives each port to one listener, and none away", () => {
    for (const seed of SEEDS) {
      const host = listeningIn(seeded(seed));
      const listeners = listenersOn(host.ports, unitsIn(host.services), null);

      const given = listeners.flatMap(({ name, sockets, unit }) =>
        sockets.map(({ port, protocol }) => ({
          at: `${protocol}/${port}`,
          by: `${unit}${name}`,
        }))
      );

      const at = new Set(
        host.ports.map(({ port, protocol }) => `${protocol}/${port}`)
      );

      expect({ seed, at: new Set(given.map((each) => each.at)) }).toEqual({
        seed,
        at,
      });

      expect({
        seed,
        twice: twice(given.map((each) => `${each.at} ${each.by}`)),
      }).toEqual({ seed, twice: [] });
    }
  });

  test("names a service for a port only where no other claims it", () => {
    const socket = {
      address: "*",
      port: 443,
      process: "caddy",
      protocol: "tcp",
    };

    const service = {
      active: "active",
      description: "",
      ports: [{ port: 443, protocol: "tcp" }],
      restarts: 0,
      since: null,
      sub: "running",
      unit: "web.service",
    };

    const namesOf = (services: (typeof service)[]) =>
      listenersOn([socket], unitsIn(services), null).map(({ name }) => name);

    expect(namesOf([service])).toEqual(["web"]);
    expect(namesOf([service, { ...service, unit: "b.service" }])).toEqual([
      "caddy",
    ]);
  });
});

describe("the words", () => {
  const graph = graphOf({
    machines: [
      databaseMachine("edge-7", [
        database("shop-db", {
          projects: [
            { connected: true, project: "shop", env: "DATABASE_URL" },
            { connected: true, project: "wiki", env: "DATABASE_URL" },
          ],
        }),
        database("old-db", { running: false }),
      ]),
      machine("far-3", { state: "offline" }),
      machine("desk", { kind: "windows" }),
    ],
    projects: [
      project("shop"),
      project("wiki", { running: false }),
      project("forum", { machine: "far-3", online: false }),
    ],
  });

  test.each([
    [
      "machine",
      "edge-7",
      "edge-7",
      "If edge-7 stops, 1 domain, 1 project and 1 database stop with it. 1 domain, 1 project and 1 database are down already.",
    ],
    [
      "database",
      "shop-db",
      "edge-7",
      "If shop-db stops, 1 domain and 1 project may stop with it. 1 domain and 1 project are down already.",
    ],
    [
      "database",
      "old-db",
      "edge-7",
      "old-db does not run now, and nothing the hub knows of needs it.",
    ],
    ["project", "shop", "edge-7", "If shop stops, 1 domain stops with it."],
    ["project", "wiki", "edge-7", "wiki does not run now. 1 domain needs it."],
    [
      "domain",
      "shop.example.com",
      "edge-7",
      "shop.example.com stops when shop or edge-7 does.",
    ],
    [
      "machine",
      "far-3",
      "far-3",
      "far-3 is offline. 1 domain and 1 project need it.",
    ],
    [
      "project",
      "forum",
      "far-3",
      "far-3 is offline, so the hub does not know how forum stands. 1 domain needs it.",
    ],
    [
      "machine",
      "desk",
      "desk",
      "The hub does not know what would stop with desk.",
    ],
  ] as const)("say what stops with the %s %s on %s", (kind, name, on, said) => {
    expect(stopText(graph, thingIn(graph, kind, name, on))).toBe(said);
  });

  test("say why a machine shows nothing, and offer devboxd only where it runs", () => {
    expect(unknownOn(machine("lab-1", { kind: "mac", spoke: null }))).toEqual({
      brief: "No daemon reports.",
      canInstall: false,
      why: "No daemon on lab-1 reports to the hub, so it does not know what runs there.",
    });
    expect(unknownOn(machine("lab-1"))).toEqual({
      brief: "Its daemon is not root.",
      canInstall: true,
      why: "The daemon on lab-1 does not run as root, so it cannot tell the hub all that runs there.",
    });
    expect(unknownOn(databaseMachine("edge-7", []))).toBeNull();
  });

  test("name the interface that a socket is bound to, and not every address", () => {
    const { host } = databaseMachine("edge-7", []);

    const bound = graphOf({
      machines: [
        machine("edge-7", {
          host: host && {
            ...host,
            ports: [
              socketAt("dnsmasq", 53, "*%eth1"),
              socketAt("sshd", 22, `${v4(0, 0, 0, 0)}%tailscale0`),
            ],
          },
        }),
      ],
      projects: [],
    });

    const doors = (name: string) =>
      doorsOf(
        bound,
        siteNamed(bound, "edge-7"),
        thingIn(bound, "service", name)
      ).map(({ at, from, isOpen }) => ({ at, from, isOpen }));

    expect(doors("dnsmasq")).toEqual([
      { at: [":53 on eth1"], from: "Some addresses", isOpen: false },
    ]);
    expect(doors("sshd")).toEqual([
      { at: [":22 on tailscale0"], from: "Tailscale", isOpen: false },
    ]);
  });

  test("say how a project is reached, or that it is not", () => {
    const lone = graphOf({
      machines: [machine("edge-7")],
      projects: [project("shop"), project("worker", { domains: [] })],
    });

    const doors = (name: string) =>
      doorsOf(lone, siteNamed(lone, "edge-7"), thingIn(lone, "project", name));

    expect(doors("shop")).toEqual([
      {
        at: ["shop.example.com"],
        from: "The internet",
        isOpen: false,
        isTyped: true,
      },
    ]);
    expect(doors("worker")).toEqual([
      {
        at: ["No domain"],
        from: "This machine only",
        isOpen: false,
        isTyped: false,
      },
    ]);
  });
});

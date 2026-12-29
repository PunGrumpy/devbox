import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import { graphOf, idOf } from "@/lib/topology";
import type { Fleet, Graph, ThingKind } from "@/lib/topology";
import { linksOf, litOf, machineIdOf } from "@/lib/topology-links";
import { firstOf } from "@/lib/topology-parts";
import {
  FEW_WHOLE,
  heardIn,
  MOST_WHOLE,
  sceneOf,
  wholeOf,
  zoneIdOf,
} from "@/lib/topology-scene";
import type { Scene } from "@/lib/topology-scene";
import { keptWhole, troubledIn, wantedIn } from "@/lib/topology-wanted";
import { internetNotes, peersText } from "@/lib/topology-words";

import { seeded } from "../../../packages/cli/test/search/search";
import { database, databaseMachine } from "./support/databases";
import { machine } from "./support/machine";
import { project } from "./support/projects";
import { wideFleetIn } from "./support/wide-fleet";
import {
  LAPTOP_TO_SSH,
  onTailnet,
  server,
  service,
  socket,
  SSH,
  YOURS,
} from "./support/yours";

const SEEDS = Array.from({ length: 120 }, (_, seed) => seed);

const idFor = (kind: ThingKind, name: string, on: string) =>
  idOf({ kind, name, machine: on });

const sceneFor = (fleet: Fleet, talks: Parameters<typeof linksOf>[1] = []) => {
  const graph = graphOf(fleet);
  const links = linksOf(graph, talks);

  return {
    graph,
    links,
    scene: sceneOf(graph, links, wholeOf(graph, troubledIn(graph))),
  };
};

const zonesOn = ({ blocks }: Scene, name: string) =>
  Object.fromEntries(
    blocks
      .find(({ id }) => id === machineIdOf(name))
      ?.zones.map(({ parts, reach }) => [
        reach,
        parts.map((part) => part.name),
      ]) ?? []
  );

const wiresOf = ({ wires }: Scene) =>
  wires.map(({ from, look, to }) => [from, to, look]);

const namesIn = ({ things }: Graph, ids: Iterable<string>) =>
  [...ids].map((id) => things.get(id)?.name ?? id).toSorted();

const BOX_EVERY = zoneIdOf(machineIdOf("box-1"), "every");
const CLOUD_EVERY = zoneIdOf(machineIdOf("cloud-2"), "every");
const LAPTOP = machineIdOf("laptop");

describe("two servers and a laptop", () => {
  const { graph, links, scene } = sceneFor(YOURS);

  test("have what runs on them by who can reach it, what a person comes in by first", () => {
    expect(zonesOn(scene, "box-1")).toEqual({
      every: ["OpenSSH", "T3 Code", "Xvnc"],
      machine: ["containerd"],
    });
    expect(zonesOn(scene, "cloud-2")).toEqual({ every: ["OpenSSH"] });
  });

  test("have the laptop among the devices, and Tailscale around them all", () => {
    expect(scene.devices.map(({ name }) => name)).toEqual(["laptop"]);
    expect(scene.blocks.map(({ name }) => name)).toEqual(["box-1", "cloud-2"]);
    expect(scene.blocks.every(({ isOnTailnet }) => isOnTailnet)).toBe(true);
  });

  test("have one line that may be to all that listens on every address", () => {
    expect(wiresOf(scene)).toEqual([
      ["internet", BOX_EVERY, "may"],
      ["internet", CLOUD_EVERY, "may"],
    ]);
    expect(internetNotes(graph, links)).toEqual(["4 ports may be open"]);
    expect(scene.tops.map(({ name }) => name)).toEqual(["Internet"]);
  });

  test("have a line from the laptop to the service it is connected to", () => {
    const { scene: talked } = sceneFor(YOURS, [LAPTOP_TO_SSH]);

    expect(wiresOf(talked)).toEqual([
      ...wiresOf(scene),
      [LAPTOP, idFor("service", "ssh.service", "box-1"), "known"],
    ]);
    expect({ ...talked, wires: [] }).toEqual({ ...scene, wires: [] });
  });

  test("name the machines and devices that reach one over Tailscale", () => {
    const [box, ssh, containerd] = [
      machineIdOf("box-1"),
      idFor("service", "ssh.service", "box-1"),
      idFor("service", "containerd.service", "box-1"),
    ].map((id) => {
      const thing = graph.things.get(id);

      return thing === undefined ? "missing" : peersText(graph, thing);
    });

    expect(box).toBe("cloud-2 and laptop");
    expect(ssh).toBe("cloud-2 and laptop");
    expect(containerd).toBeNull();
  });

  test("give the first of what a search found from the top, whichever way it lists them", () => {
    const [ssh, box] = [
      idFor("service", "ssh.service", "cloud-2"),
      machineIdOf("box-1"),
    ];

    expect(firstOf(graph, scene, new Set([ssh, box]))).toBe(box);
    expect(firstOf(graph, scene, new Set([ssh]))).toBe(ssh);
    expect(firstOf(graph, scene, new Set([ssh, LAPTOP]))).toBe(LAPTOP);
    expect(firstOf(graph, scene, new Set(["gone"]))).toBeNull();
  });

  test("say that a full disk wants a look", () => {
    expect(troubledIn(graph)).toEqual([machineIdOf("cloud-2")]);
    expect(graph.things.get(machineIdOf("cloud-2"))).toMatchObject({
      text: "Disk 91% full",
      trouble: "look",
    });
  });
});

describe("what stays lit", () => {
  const { graph, links } = sceneFor(YOURS);

  const litBy = (id: string) =>
    namesIn(graph, litOf(graph, links, id)?.ids ?? []);

  test("is all that a way in leads to", () => {
    expect(litBy("internet")).toEqual([
      "OpenSSH",
      "OpenSSH",
      "T3 Code",
      "Xvnc",
      "box-1",
      "cloud-2",
      "internet",
    ]);

    expect(litBy("tailscale")).toEqual([
      "box-1",
      "cloud-2",
      "laptop",
      "tailscale",
    ]);
  });

  test("is every machine for a device on Tailscale", () => {
    expect(litBy(LAPTOP)).toEqual(["box-1", "cloud-2", "laptop", "tailscale"]);
  });

  test("is nothing for what is not on the map", () => {
    expect(litOf(graph, links, idFor("project", "gone", "box-1"))).toBeNull();
  });
});

const box = (isDown: boolean) =>
  sceneFor({
    machines: [
      server("box-1", {
        ports: [socket("sshd", 22), ...(isDown ? [] : [socket("node", 8080)])],
        services: [
          SSH,
          isDown
            ? service("web.service", [], "failed")
            : service("web.service", [8080]),
          service("cron.service", []),
        ],
      }),
    ],
    projects: [],
  });

describe("a service that failed", () => {
  test("has an icon though it listens on nothing, and one that runs has none", () => {
    expect(zonesOn(box(true).scene, "box-1")).toEqual({
      every: ["OpenSSH"],
      machine: ["web"],
    });
  });

  test("stands where it stood while it ran", () => {
    const [up, down] = [box(false), box(true)];
    const heard = heardIn(down.graph, heardIn(up.graph, new Map()));

    const { blocks } = sceneOf(
      down.graph,
      down.links,
      [machineIdOf("box-1")],
      heard
    );

    expect(blocks).toEqual(up.scene.blocks);
    expect(blocks).not.toEqual(down.scene.blocks);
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

const edge = (ports: readonly ReturnType<typeof socket>[] = []) =>
  ({
    machines: [
      server("edge-7", {
        ports,
        databases: [
          database("shop-db", {
            projects: [
              { connected: true, env: "DATABASE_URL", project: "shop" },
              { connected: true, env: "DATABASE_URL", project: "api" },
            ],
          }),
          database("alone"),
        ],
      }),
    ],
    projects: [
      project("api", { running: false }),
      project("blog"),
      project("shop"),
    ],
  }) satisfies Fleet;

describe("projects", () => {
  const on = (name: string) => idFor("project", name, "edge-7");
  const shopDb = idFor("database", "shop-db", "edge-7");

  test("stand where the internet reaches them, and their databases where only the machine does", () => {
    const { scene } = sceneFor(edge());

    expect(zonesOn(scene, "edge-7")).toEqual({
      every: ["api", "blog", "shop"],
      machine: ["alone", "shop-db"],
    });
    expect(
      scene.blocks[0]?.zones[0]?.parts.map(({ caps }) => caps[0]?.text)
    ).toEqual(["api.example.com", "blog.example.com", "shop.example.com"]);
  });

  test("have a broken line only where it leads to or from what does not answer", () => {
    const { scene } = sceneFor(
      edge([socket("caddy", 80), socket("caddy", 443)])
    );

    const caddy = idFor("service", "caddy", "edge-7");

    expect(wiresOf(scene)).toEqual([
      ["internet", caddy, "known"],
      [caddy, on("api"), "broken"],
      [caddy, on("blog"), "known"],
      [caddy, on("shop"), "known"],
      [on("shop"), shopDb, "known"],
      [on("api"), shopDb, "broken"],
      ["github", machineIdOf("edge-7"), "known"],
    ]);
  });

  test("come by the proxy where Docker holds the ports of the web, which stands apart from the rest of Docker", () => {
    const { scene } = sceneFor(
      edge([
        socket("docker-proxy", 80),
        socket("docker-proxy", 443),
        socket("docker-proxy", 5000),
      ])
    );

    const parts = scene.blocks[0]?.zones[0]?.parts ?? [];

    expect(
      parts
        .filter(({ kind }) => kind !== "project")
        .map(({ caps, kind, name }) => [kind, name, caps[0]?.text])
    ).toEqual([
      ["front", "Proxy", ":80 :443"],
      ["service", "docker-proxy", ":5000"],
    ]);
  });

  test("are led to as far as the box they stand in where nothing is known to take their visitors", () => {
    expect(wiresOf(sceneFor(edge()).scene)[0]).toEqual([
      "internet",
      zoneIdOf(machineIdOf("edge-7"), "every"),
      "known",
    ]);
  });

  test("stay lit with all they need, and leave the others out", () => {
    const { graph, links } = sceneFor(edge());

    expect(namesIn(graph, litOf(graph, links, on("shop"))?.ids ?? [])).toEqual([
      "edge-7",
      "internet",
      "shop",
      "shop-db",
      "shop.example.com",
      "tailscale",
    ]);
  });
});

describe("what the hub does not know", () => {
  const OLD = machine("old-1", { spoke: "trusted" });
  const { host } = server("quiet-1");

  test("is said on the machine, and draws nothing", () => {
    const { scene } = sceneFor({
      machines: [
        OLD,
        machine("new-1", { spoke: null, t3: null }),
        machine("away-1", { state: "offline" }),
        server("quiet-1"),
      ],
      projects: [],
    });

    expect(scene.blocks.map(({ name, note }) => [name, note])).toEqual([
      ["away-1", "What runs here is not known"],
      ["new-1", "What runs here is not known"],
      ["old-1", "What runs here is not known"],
      ["quiet-1", "Nothing listens here"],
    ]);
    expect(scene.wires).toEqual([]);
  });

  test("is said beside the projects on a machine that lists no sockets", () => {
    const { scene } = sceneFor({
      machines: [
        machine("quiet-1", {
          host: host === undefined ? undefined : { ...host, unread: ["ports"] },
        }),
      ],
      projects: [project("shop", { machine: "quiet-1" })],
    });

    expect(scene.blocks[0]?.note).toBe("Its ports are not known");
  });

  test("is where a Cloudflare Tunnel ends on a machine", () => {
    const { scene } = sceneFor({
      ...YOURS,
      tunnels: [{ name: "cloud-2", url: "https://demo.example.net" }],
    });

    const tunnel = idFor("domain", "demo.example.net", "cloud-2");

    expect(
      scene.wires.filter(({ from, to }) => from === tunnel || to === tunnel)
    ).toMatchObject([{ from: "internet", look: "known", to: tunnel }]);
  });

  test("never becomes a line: each has a thing the hub was told of at both ends", () => {
    for (const seed of SEEDS) {
      const { fleet, talks } = wideFleetIn(seeded(seed));
      const { graph, scene } = sceneFor(fleet, talks);

      const connected = new Set(
        fleet.machines.flatMap(
          (each) =>
            each.host?.databases?.flatMap(({ name, projects = [] }) =>
              projects
                .filter((user) => user.connected)
                .map(
                  (user) =>
                    `${idFor("project", user.project, each.name)}>${idFor("database", name, each.name)}`
                )
            ) ?? []
        )
      );

      const bases = scene.wires.filter(
        ({ to }) => graph.things.get(to)?.kind === "database"
      );

      const invented = bases.filter(
        ({ from, id, to }) =>
          !connected.has(id) &&
          graph.things.get(from)?.machine === graph.things.get(to)?.machine
      );

      expect({ invented, seed }).toEqual({ invented: [], seed });
    }
  });
});

const place = (name: string, at: string | null, last?: "failed" | "ok") =>
  ({
    ...server(name),
    backup:
      last === undefined
        ? null
        : { last, at: "2026-12-02T03:40:00Z", workedAt: null },
    backupSetup: {
      off: false,
      place: at,
      running: false,
      snapshots: [],
      takes: [],
      timer: "on",
      why: null,
    },
  }) satisfies Machine;

const topsFor = (url: string) =>
  sceneFor({
    ...edge(),
    projects: [
      project("shop", { source: { url, branch: "main", kind: "repo" } }),
    ],
  }).scene.tops.map(({ id }) => id);

describe("what is outside", () => {
  test("is there only while something of the fleet is known to lead there", () => {
    const { scene } = sceneFor({
      machines: [
        place("box-1", "r2", "ok"),
        place("box-2", "r2", "failed"),
        place("box-3", null),
      ],
      projects: [],
    });

    expect(scene.tops.map(({ name }) => name)).toEqual([
      "Internet",
      "Cloudflare R2",
    ]);
    expect(wiresOf(scene)).toEqual([
      [machineIdOf("box-1"), "r2", "known"],
      [machineIdOf("box-2"), "r2", "broken"],
    ]);
  });

  test("has GitHub for a project from there, and not for one from elsewhere", () => {
    expect(topsFor("https://github.com/example/shop")).toContain("github");
    expect(topsFor("https://git.example.com/example/shop")).not.toContain(
      "github"
    );
  });
});

const fleet = (used: number) =>
  ({
    machines: Array.from({ length: FEW_WHOLE + 5 }, (_, at) =>
      server(`box-${at + 1}`, {
        ports: [socket("sshd", 22), socket("dnsmasq", 53, "127.0.0.1")],
        services: [SSH],
        used: at === 4 ? used : 40,
      })
    ),
    projects: [],
  }) satisfies Fleet;

describe("many machines", () => {
  test("shrink to an icon each, but for one with trouble, which stays whole", () => {
    const { scene } = sceneFor(fleet(96));

    expect(scene.blocks.map(({ name }) => name)).toEqual(["box-5"]);
    expect(scene.yards).toMatchObject([
      { isOnTailnet: true, name: `${FEW_WHOLE + 4} more machines` },
    ]);
    expect(scene.yards[0]?.pieces).toHaveLength(FEW_WHOLE + 4);
  });

  test("have one line from the internet to all of them", () => {
    const { scene } = sceneFor(fleet(40));

    expect(wiresOf(scene)).toEqual([
      ["internet", scene.yards[0]?.id ?? "", "may"],
    ]);
  });

  test("keep one whole whose trouble ended, until another needs the room", () => {
    const names = Array.from({ length: MOST_WHOLE + 1 }, (_, at) => `m${at}`);
    const [first = "", ...rest] = names;

    expect(keptWhole([first], [])).toEqual([first]);
    expect(keptWhole([first], rest)).toEqual(rest);
    expect(keptWhole(["b", "a"], ["a", "b"])).toEqual(["b", "a"]);
  });
});

const away = (isUp: boolean) =>
  sceneFor({
    ...YOURS,
    machines: YOURS.machines.map((each) =>
      each.name === "box-1" && !isUp
        ? {
            ...each,
            state: "offline" as const,
            tailscale: { ...onTailnet("box-1"), online: false },
          }
        : each
    ),
  }).scene;

test("a machine that is offline is reached by nothing, and its lines wait for it", () => {
  expect(away(false).wires.map(({ id }) => id)).toEqual(
    away(true).wires.map(({ id }) => id)
  );
  expect(wiresOf(away(false))[0]).toEqual(["internet", BOX_EVERY, null]);
});

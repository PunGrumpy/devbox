import { describe, expect, test } from "bun:test";

import type { Machine } from "@/lib/machines";
import type { Talk } from "@/lib/talks";
import { graphOf, idOf } from "@/lib/topology";
import type { Fleet, ThingKind } from "@/lib/topology";
import { linksOf, machineIdOf } from "@/lib/topology-links";
import { sceneOf, wholeOf, zoneIdOf } from "@/lib/topology-scene";
import { wayTo } from "@/lib/topology-way";

import { seeded } from "../../../packages/cli/test/search/search";
import { database } from "./support/databases";
import { project } from "./support/projects";
import { wideFleetIn } from "./support/wide-fleet";
import {
  LAPTOP_TO_SSH,
  server,
  service,
  socket,
  SSH,
  YOURS,
} from "./support/yours";

const SEEDS = Array.from({ length: 120 }, (_, seed) => seed);

const idFor = (kind: ThingKind, name: string, on = "edge-7") =>
  idOf({ kind, name, machine: on });

const wayIn = (fleet: Fleet, id: string, talks: readonly Talk[] = []) => {
  const graph = graphOf(fleet);
  const links = linksOf(graph, talks);
  const { wires } = sceneOf(graph, links, wholeOf(graph, []));

  return wayTo(graph, links, { drawn: wires, id });
};

const said = ({ steps }: ReturnType<typeof wayIn>) =>
  steps.map(({ number, text }) => `${number} ${text}`);

const wired = ({ wires }: ReturnType<typeof wayIn>) =>
  wires.map(({ from, look, to }) => [from, to, look]);

const edge = (over: Parameters<typeof server>[1] = {}) =>
  ({
    machines: [
      server("edge-7", {
        databases: [
          database("shop-db", {
            projects: [
              { connected: true, env: "DATABASE_URL", project: "shop" },
              { connected: true, env: "DATABASE_URL", project: "worker" },
            ],
          }),
        ],
        ports: [socket("caddy", 443), socket("sshd", 22)],
        services: [SSH],
        ...over,
      }),
    ],
    projects: [
      project("shop"),
      project("api", { running: false }),
      project("worker", { domains: [] }),
    ],
  }) satisfies Fleet;

describe("the way to a thing", () => {
  test("leads a visitor from the internet through what takes them, to the database behind", () => {
    const way = wayIn(edge(), idFor("project", "shop"));
    const caddy = idFor("service", "caddy");

    expect(said(way)).toEqual([
      "1 Someone on the internet opens shop.example.com",
      "2 Caddy on edge-7 takes it, on :443",
      "3 shop answers",
      "4 shop uses shop-db on edge-7",
    ]);
    expect(wired(way)).toEqual([
      ["internet", caddy, "known"],
      [caddy, idFor("project", "shop"), "known"],
      [idFor("project", "shop"), idFor("database", "shop-db"), "known"],
    ]);
  });

  test("says where it breaks", () => {
    const way = wayIn(edge(), idFor("project", "api"));

    expect(said(way).at(-1)).toBe(
      "3 api does not run, so visitors get an error"
    );
    expect(way.steps.at(-1)?.trouble).toBe("failed");
    expect(wired(way).at(-1)?.at(-1)).toBe("broken");
  });

  test("begins at the project itself where no domain leads to it", () => {
    expect(said(wayIn(edge(), idFor("project", "worker")))).toEqual([
      "1 worker runs on edge-7",
      "2 worker uses shop-db on edge-7",
    ]);
  });

  test("goes through every project that a database keeps the data of", () => {
    expect(said(wayIn(edge(), idFor("database", "shop-db")))).toEqual([
      "1 Someone on the internet opens shop.example.com",
      "2 Caddy on edge-7 takes it, on :443",
      "3 shop answers",
      "3 worker runs on edge-7",
      "4 shop-db keeps the data of shop and worker",
    ]);
  });

  test("tells who may come to a service, and who is connected to it now", () => {
    const ssh = idFor("service", "ssh.service", "box-1");

    expect(said(wayIn(YOURS, ssh))).toEqual([
      "1 laptop, over Tailscale",
      "1 Anyone on the internet, if no firewall stops it",
      "2 OpenSSH on box-1 listens on :22",
    ]);

    const talked = wayIn(YOURS, ssh, [LAPTOP_TO_SSH]);

    expect(said(talked)).toEqual([
      "1 laptop talks with it",
      "1 Anyone on the internet, if no firewall stops it",
      "2 OpenSSH on box-1 listens on :22",
    ]);
    expect(wired(talked)).toEqual([
      [machineIdOf("laptop"), ssh, "known"],
      ["internet", ssh, "may"],
    ]);
  });

  test("is not there for what only the machine itself reaches", () => {
    const way = wayIn(YOURS, idFor("service", "containerd.service", "box-1"));

    expect(way.steps).toEqual([]);
    expect(way.wires).toEqual([]);
  });

  test("ends at Cloudflare's tunnel, as the hub does not know where the tunnel ends", () => {
    const fleet = {
      ...YOURS,
      tunnels: [{ name: "cloud-2", url: "https://demo.example.net" }],
    };

    const way = wayIn(fleet, idFor("domain", "demo.example.net", "cloud-2"));

    expect(said(way)).toEqual([
      "1 Someone on the internet opens demo.example.net",
      "2 Cloudflare takes it to cloud-2 by a tunnel. The hub does not know where on cloud-2 it ends",
    ]);
    expect(way.wires).toHaveLength(1);
  });

  test("is empty for what is offline", () => {
    const fleet = edge();

    const away = {
      ...fleet,
      machines: fleet.machines.map(
        (each) => ({ ...each, state: "offline" }) satisfies Machine
      ),
    };

    expect(wayIn(away, idFor("project", "shop")).steps).toEqual([]);
  });
});

const sending = (name: string, last: "failed" | "ok") =>
  ({
    ...server(name),
    backup: {
      last,
      at: "2026-12-02T03:40:00Z",
      workedAt: null,
    },
    backupSetup: {
      off: false,
      place: "r2",
      running: false,
      snapshots: [],
      takes: [],
      timer: "on",
      why: null,
    },
  }) satisfies Machine;

describe("what is outside", () => {
  test("tells which machine takes what from GitHub", () => {
    const way = wayIn(edge(), "github");

    expect(said(way)).toEqual([
      "1 GitHub holds the code",
      "2 edge-7 takes it to deploy api, shop and worker",
    ]);
    expect(wired(way)).toEqual([["github", machineIdOf("edge-7"), "known"]]);
  });

  test("tells which machines send the memory of their agents, and which could not", () => {
    const way = wayIn(
      {
        machines: [sending("box-1", "ok"), sending("box-2", "failed")],
        projects: [],
      },
      "r2"
    );

    expect(said(way)).toEqual([
      "1 box-1 sends the memory of its agents",
      "1 The last backup of the agents’ memory on box-2 failed",
      "2 Cloudflare R2 keeps the copies",
    ]);
    expect(wired(way).map((each) => each.at(-1))).toEqual(["known", "broken"]);
  });

  test("lights every line that leaves the internet", () => {
    const way = wayIn(YOURS, "internet");

    expect(way.steps).toEqual([]);
    expect(wired(way)).toEqual(
      ["box-1", "cloud-2"].map((name) => [
        "internet",
        zoneIdOf(machineIdOf(name), "every"),
        "may",
      ])
    );
  });
});

test("every step stands on something of the map, and the numbers have no gap", () => {
  for (const seed of SEEDS) {
    const { fleet, talks } = wideFleetIn(seeded(seed));
    const graph = graphOf(fleet);
    const links = linksOf(graph, talks);
    const { wires } = sceneOf(graph, links, wholeOf(graph, []));

    const there = new Set([
      ...graph.things.keys(),
      "internet",
      "github",
      "r2",
      "s3",
      "repository",
    ]);

    const wrong = [...there].filter((id) => {
      const { steps } = wayTo(graph, links, { drawn: wires, id });
      const numbers = [...new Set(steps.map(({ number }) => number))];

      return (
        steps.some(({ on }) => !there.has(on)) ||
        numbers.some((number, at) => number !== at + 1)
      );
    });

    expect({ seed, wrong }).toEqual({ seed, wrong: [] });
  }
});

test("a service that failed says so at its own step", () => {
  const failed = idFor("service", "web.service", "box-1");

  const way = wayIn(
    {
      machines: [
        server("box-1", { services: [service("web.service", [], "failed")] }),
      ],
      projects: [],
    },
    failed
  );

  expect(way.steps).toEqual([]);
  expect(way.ids.has(failed)).toBe(true);
});

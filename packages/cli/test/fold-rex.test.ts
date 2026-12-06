import { describe, expect, test } from "bun:test";

import { fleetSnapshot, Report } from "@devbox/machine/fleet.ts";
import { DateTime, Schema } from "effect";

const NOW = DateTime.makeUnsafe("2026-11-30T12:00:00.000Z");

const self = (host: string, ip: string) => ({
  ip,
  dns: `${host}.tail1234.ts.net`,
  os: "linux",
  online: true,
  lastSeen: null,
});

const peer = (host: string, ip: string) => ({ name: host, ...self(host, ip) });

const rexAt = (dnsName: string) => ({
  dnsName,
  version: "0.1.0-preview.25",
  startedAt: "2026-11-30T08:00:00.000Z",
  sessions: [],
  address: `https://${dnsName}`,
});

interface Spoke {
  readonly name: string;
  readonly host: string;
  readonly ip: string;
  readonly rex?: ReturnType<typeof rexAt>;
  readonly peers?: readonly ReturnType<typeof peer>[];
}

const reportOf = (spoke: Spoke) =>
  Schema.decodeUnknownSync(Report)(
    JSON.stringify({
      name: spoke.name,
      kind: "vm",
      vitals: {
        load: 0.1,
        memory: { used: 1, total: 2 },
        disk: { used: 1, total: 2 },
      },
      trusts: [],
      t3: null,
      platform: "linux",
      links: [],
      rex: spoke.rex ?? null,
      tailnet: { self: self(spoke.host, spoke.ip), peers: spoke.peers ?? [] },
    })
  );

const machinesOf = (...spokes: Spoke[]) =>
  fleetSnapshot(
    spokes.map((spoke) => ({ report: reportOf(spoke), receivedAt: NOW })),
    NOW
  ).machines;

const namesOf = (machines: readonly { readonly name: string }[]) =>
  machines.map((m) => m.name).toSorted();

describe("a machine's Rex device", () => {
  test("folds into the machine at the DNS name its Rex reports, though the machine enrolled under another name", () => {
    const machines = machinesOf(
      {
        name: "edge7",
        host: "edge-7",
        ip: "100.64.0.21",
        rex: rexAt("edge-7-rex.tail1234.ts.net"),
      },
      {
        name: "edge-8",
        host: "edge-8",
        ip: "100.64.0.22",
        peers: [
          peer("edge-7", "100.64.0.21"),
          peer("edge-7-rex", "100.64.0.31"),
        ],
      }
    );

    expect(namesOf(machines)).toEqual(["edge-8", "edge7"]);
    expect(machines.find((m) => m.name === "edge7")?.rex?.dnsName).toBe(
      "edge-7-rex.tail1234.ts.net"
    );
  });

  test("a machine named like a Rex device that runs a spoke is never folded", () => {
    const machines = machinesOf(
      { name: "build", host: "build", ip: "100.64.0.41" },
      { name: "build-rex", host: "build-rex", ip: "100.64.0.42" }
    );

    expect(namesOf(machines)).toEqual(["build", "build-rex"]);
  });

  test("with Rex stopped it still folds by name, from the machine's name or its DNS name", () => {
    const stopped = machinesOf({
      name: "edge-7",
      host: "edge-7",
      ip: "100.64.0.21",
      peers: [peer("edge-7-rex", "100.64.0.31")],
    });

    const enrolledApart = machinesOf({
      name: "edge7",
      host: "edge-7",
      ip: "100.64.0.21",
      peers: [peer("edge-7-rex", "100.64.0.31")],
    });

    expect(namesOf(stopped)).toEqual(["edge-7"]);
    expect(namesOf(enrolledApart)).toEqual(["edge7"]);
  });

  test("a Rex device whose name matches no machine stays listed", () => {
    const machines = machinesOf({
      name: "edge-7",
      host: "edge-7",
      ip: "100.64.0.21",
      rex: rexAt("edge-7-rex.tail1234.ts.net"),
      peers: [peer("edge-9-rex", "100.64.0.39")],
    });

    expect(namesOf(machines)).toEqual(["edge-7", "edge-9-rex"]);
  });
});

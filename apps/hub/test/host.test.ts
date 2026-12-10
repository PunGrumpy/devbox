import { describe, expect, test } from "bun:test";

import { snapshotSchema } from "@/lib/machines";
import type { Host } from "@/lib/machines";

const HOST: Host = {
  disks: [
    {
      device: "/dev/vda1",
      fs: "ext4",
      mount: "/",
      total: 100_000_000_000,
      used: 61_000_000_000,
    },
  ],
  ports: [{ address: "*", port: 22, process: "sshd", protocol: "tcp" }],
  processes: [
    { cpu: 12.5, memory: 400_000_000, name: "node", pid: 4242, user: "edge" },
  ],
  receivedAt: "2026-12-09T10:00:00.000Z",
  root: true,
  services: [
    {
      active: "active",
      description: "OpenBSD Secure Shell server",
      restarts: 0,
      since: "2026-11-18T09:00:00.000Z",
      sub: "running",
      unit: "ssh.service",
    },
  ],
  swap: null,
  updates: {
    checkedAt: "2026-12-09T09:00:00.000Z",
    pending: 12,
    rebootRequired: false,
    security: 3,
  },
};

const machineNamed = (name: string) => ({
  name,
  here: false,
  state: "online",
  t3: null,
  tailscale: null,
});

const hostsOf = (machines: readonly object[]) =>
  snapshotSchema
    .parse({
      machines,
      generatedAt: "2026-12-09T10:00:30.000Z",
      history: {
        sampleSeconds: 60,
        startedAt: "2026-12-08T10:00:30.000Z",
        states: {},
      },
      tailscale: false,
    })
    .machines.map(({ host, name }) => [name, host]);

describe("a machine's inventory, as a snapshot holds it", () => {
  test("is read as the hub sends it", () => {
    expect(hostsOf([{ ...machineNamed("edge-7"), host: HOST }])).toEqual([
      ["edge-7", HOST],
    ]);
  });

  test("is absent from a machine whose agent sent none", () => {
    expect(hostsOf([machineNamed("edge-7")])).toEqual([["edge-7", undefined]]);
  });

  test("is absent when its shape is one this page does not know, and the machine is still read", () => {
    expect(
      hostsOf([
        { ...machineNamed("edge-7"), host: { ...HOST, disks: "many" } },
        { ...machineNamed("edge-8"), host: "everything" },
        { ...machineNamed("edge-9"), host: HOST },
      ])
    ).toEqual([
      ["edge-7", undefined],
      ["edge-8", undefined],
      ["edge-9", HOST],
    ]);
  });

  test("keeps the ops its devboxd allows, and reads a list it cannot as none, keeping the rest", () => {
    const ops = ["restart-unit", "journal"];

    expect(
      hostsOf([
        { ...machineNamed("edge-7"), host: { ...HOST, ops } },
        { ...machineNamed("edge-8"), host: { ...HOST, ops: "all" } },
      ])
    ).toEqual([
      ["edge-7", { ...HOST, ops }],
      ["edge-8", HOST],
    ]);
  });
});

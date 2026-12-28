import type { Machine } from "@/lib/machines";

/** A machine online with nothing to say of it, changed by `over`. */
export const machine = (name: string, over: Partial<Machine> = {}) =>
  ({
    apps: [],
    chosen: null,
    devbox: null,
    here: false,
    installed: null,
    kind: "vm",
    rex: null,
    runs: null,
    spoke: "trusted",
    state: "online",
    t3: null,
    tailscale: null,
    tunnel: null,
    units: null,
    vitals: null,
    name,
    ...over,
  }) satisfies Machine;

/** A machine whose root allows the hub `ops`. */
export const allowing = (name: string, ...ops: readonly string[]) =>
  machine(name, {
    host: {
      disks: [],
      ops: [...ops],
      ports: [],
      processes: [],
      receivedAt: "2026-12-02T12:00:00Z",
      root: true,
      services: [],
      swap: null,
      updates: null,
    },
  });

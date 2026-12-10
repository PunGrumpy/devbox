import { Host } from "@devbox/machine/host.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { Effect } from "effect";

import { disksHere } from "./disks.ts";
import { portsHere } from "./ports.ts";
import { processesReader } from "./processes.ts";
import { servicesReader } from "./services.ts";
import { swapHere } from "./swap.ts";
import { updatesReader } from "./updates.ts";

/**
 * A reader of everything this machine holds beyond its report, which keeps what it needs between
 * rounds: the ticks of each process, the CPU each service used, and the last answer of the package
 * manager. Each part it cannot read is empty or null, and the others are read all the same.
 */
export const inventoryReader = () => {
  const processes = processesReader();
  const services = servicesReader();
  const updates = updatesReader();

  return Effect.gen(function* () {
    const host = yield* Host;

    const [disks, swap, running, units, ports, pending] = yield* Effect.all(
      [disksHere, swapHere, processes, services, portsHere, updates],
      { concurrency: 6 }
    );

    return {
      disks,
      swap,
      ports,
      services: units,
      root: host.uid === 0,
      processes: running,
      updates: pending,
    } satisfies Inventory;
  });
};

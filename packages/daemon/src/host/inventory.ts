import { Host } from "@devbox/machine/host.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { Effect } from "effect";
import type { Types } from "effect";

import { disksHere } from "./disks.ts";
import { listeningHere, portsOf, servicePortsOf } from "./ports.ts";
import { processesReader } from "./processes.ts";
import { servicesReader } from "./services.ts";
import { swapHere } from "./swap.ts";
import { hardwareHere, osHere } from "./system.ts";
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

    const [disks, swap, running, units, listening, pending, os, hardware] =
      yield* Effect.all(
        [
          disksHere,
          swapHere,
          processes,
          services,
          listeningHere,
          updates,
          osHere,
          hardwareHere,
        ],
        { concurrency: 8 }
      );

    const owned = yield* servicePortsOf(listening);

    const inventory: Types.Mutable<Inventory> = {
      disks,
      swap,
      ports: portsOf(listening),
      services: units.map((service) => ({
        ...service,
        ports: owned.get(service.unit) ?? [],
      })),
      root: host.uid === 0,
      processes: running,
      updates: pending,
    };

    if (os !== null) {
      inventory.os = os;
    }

    if (hardware !== null) {
      inventory.hardware = hardware;
    }

    return inventory;
  });
};

import { Host } from "@devbox/machine/host.ts";
import type { Inventory } from "@devbox/machine/inventory.ts";
import { hardwareHere, osHere } from "@devbox/machine/system.ts";
import { Effect } from "effect";
import type { Types } from "effect";

import { disksHere } from "./disks.ts";
import { listeningHere, portsOf, servicePortsOf } from "./ports.ts";
import { processesReader } from "./processes.ts";
import { servicesReader } from "./services.ts";
import { swapHere } from "./swap.ts";
import { updatesReader } from "./updates.ts";

const socketsHere = Effect.gen(function* () {
  const listening = yield* listeningHere;

  return listening === null
    ? null
    : { listening, owned: yield* servicePortsOf(listening) };
});

/**
 * A reader of everything this machine holds beyond its report, which keeps what it needs between
 * rounds: the ticks of each process, the CPU each service used, and the last answer of the package
 * manager. Each part it cannot read is empty or null, with its name in `unread`, and the others are
 * read all the same. It reads which service holds each socket straight after it lists them, so a
 * process has little time to end in between, and a service has no `ports` at all where `ss` does
 * not answer.
 */
export const inventoryReader = () => {
  const processes = processesReader();
  const services = servicesReader();
  const updates = updatesReader();

  return Effect.gen(function* () {
    const host = yield* Host;

    const [disks, swap, running, units, sockets, pending, os, hardware] =
      yield* Effect.all(
        [
          disksHere,
          swapHere,
          processes,
          services,
          socketsHere,
          updates,
          osHere,
          hardwareHere,
        ],
        { concurrency: 8 }
      );

    const unread = [
      ...(disks === null ? ["disks"] : []),
      ...(running === null ? ["processes"] : []),
      ...(units === null ? ["services"] : []),
      ...(sockets === null ? ["ports"] : []),
      ...(pending?.rebootRequired === null ? ["reboot"] : []),
    ];

    const inventory: Types.Mutable<Inventory> = {
      swap,
      disks: disks ?? [],
      ports: sockets === null ? [] : portsOf(sockets.listening),
      services:
        sockets === null
          ? (units ?? [])
          : (units ?? []).map((service) => ({
              ...service,
              ports: sockets.owned.get(service.unit) ?? [],
            })),
      root: host.uid === 0,
      processes: running ?? [],
      updates:
        pending === null
          ? null
          : { ...pending, rebootRequired: pending.rebootRequired === true },
    };

    if (unread.length > 0) {
      inventory.unread = unread;
    }

    if (os !== null) {
      inventory.os = os;
    }

    if (hardware !== null) {
      inventory.hardware = hardware;
    }

    return inventory;
  });
};

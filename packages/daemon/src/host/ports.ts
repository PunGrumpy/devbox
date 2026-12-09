import { Host } from "@devbox/machine/host.ts";
import type { Port } from "@devbox/machine/inventory.ts";
import { Effect } from "effect";

const SS = ["ss", "-H", "-ltnup"];

/** The most listening sockets devboxd sends, so a machine with thousands still fits in a frame. */
export const MOST_PORTS = 300;

const SS_MS = 5000;

const LOCAL = 4;

const PROCESS = /users:\(\("(?<name>[^"]*)"/u;

const ordinal = (a: string, b: string) => Number(a > b) - Number(a < b);

const byPort = (a: Port, b: Port) =>
  a.port - b.port ||
  ordinal(a.protocol, b.protocol) ||
  ordinal(a.address, b.address);

/**
 * The sockets `ss -H -ltnup` lists as listening, lowest port first, and the lowest `MOST_PORTS` of
 * them alone. Its process is null where `ss` does not show it, as for one another user holds when
 * `ss` does not run as root.
 */
export const portsOf = (listed: string) =>
  listed
    .split("\n")
    .flatMap((line) => {
      const fields = line.trim().split(/\s+/u);
      const [protocol] = fields;
      const local = fields[LOCAL];
      const at = local?.lastIndexOf(":") ?? -1;

      if (protocol === undefined || local === undefined || at === -1) {
        return [];
      }

      const port = Number(local.slice(at + 1));

      return Number.isInteger(port)
        ? [
            {
              protocol,
              port,
              address: local.slice(0, at).replace(/^\[(?<ip>.*)\]$/u, "$<ip>"),
              process:
                PROCESS.exec(fields.slice(LOCAL + 2).join(" "))?.groups?.name ??
                null,
            } satisfies Port,
          ]
        : [];
    })
    .toSorted(byPort)
    .slice(0, MOST_PORTS);

/** The sockets that listen here, or none where `ss` does not answer. */
export const portsHere = Effect.gen(function* () {
  const host = yield* Host;
  const ran = yield* host.run(SS, { timeoutMs: SS_MS });

  return ran.code === 0 ? portsOf(ran.stdout) : [];
});

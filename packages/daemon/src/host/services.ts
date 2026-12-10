import { Host } from "@devbox/machine/host.ts";
import type { Service } from "@devbox/machine/inventory.ts";
import { Effect } from "effect";

/** The most services a round sends. */
export const MOST_SERVICES = 200;

const SHOW = [
  "systemctl",
  "show",
  "--all",
  "--property=Id,Description,LoadState,ActiveState,SubState,ActiveEnterTimestamp,NRestarts",
  "*.service",
];

const SHOW_MS = 10_000;

const STAMP = /^\w+ (?<day>\d{4}-\d{2}-\d{2}) (?<time>\d{2}:\d{2}:\d{2}) UTC$/u;

const RESTARTS = /^\d+$/u;

/** One unit's block of `systemctl show`, by property name, whatever order its lines come in. */
export const propertiesOf = (block: string) =>
  new Map(
    block.split("\n").flatMap((line) => {
      const at = line.indexOf("=");

      return at === -1 ? [] : [[line.slice(0, at), line.slice(at + 1)]];
    })
  );

/** A time as systemd prints it in UTC, such as `Wed 2026-12-09 14:04:32 UTC`, as an ISO time. */
export const sinceOf = (stamp: string) => {
  const found = STAMP.exec(stamp)?.groups;

  return found === undefined ? null : `${found.day}T${found.time}.000Z`;
};

/**
 * The services `systemctl show` lists, the failed first and then in its order, `MOST_SERVICES` at
 * most. A unit systemd could not load is left out.
 */
export const servicesOf = (shown: string) => {
  const services = shown.split(/\n\s*\n/u).flatMap((block) => {
    const p = propertiesOf(block);
    const restarts = p.get("NRestarts") ?? "0";

    return p.get("LoadState") === "loaded"
      ? [
          {
            unit: p.get("Id") ?? "",
            description: p.get("Description") ?? "",
            active: p.get("ActiveState") ?? "",
            sub: p.get("SubState") ?? "",
            since: sinceOf(p.get("ActiveEnterTimestamp") ?? ""),
            restarts: RESTARTS.test(restarts) ? Number(restarts) : 0,
          } satisfies Service,
        ]
      : [];
  });

  return [
    ...services.filter(({ active }) => active === "failed"),
    ...services.filter(({ active }) => active !== "failed"),
  ].slice(0, MOST_SERVICES);
};

/**
 * This machine's own services, as `servicesOf` lists them. A machine without systemd, or one where
 * `systemctl` does not answer, has none.
 */
export const servicesHere = Effect.gen(function* () {
  const host = yield* Host;

  if (!host.systemd) {
    return [];
  }

  const ran = yield* host.run(SHOW, {
    env: { TZ: "UTC" },
    timeoutMs: SHOW_MS,
  });

  return ran.code === 0 ? servicesOf(ran.stdout) : [];
});

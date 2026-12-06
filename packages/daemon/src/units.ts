import { BOARD_UNIT } from "@devbox/machine/board.ts";
import { CAPY_UNIT } from "@devbox/machine/capy.ts";
import { Host } from "@devbox/machine/host.ts";
import { ORCA_UNIT } from "@devbox/machine/orca.ts";
import { REX_SERVICE } from "@devbox/machine/rex.ts";
import { runSystemctl } from "@devbox/machine/systemd.ts";
import { TUNNEL_UNIT } from "@devbox/machine/tunnel.ts";
import {
  HUB_UNIT,
  SPOKE_UNIT,
  T3_UNIT,
  UNIT,
} from "@devbox/machine/unit-names.ts";
import type { UnitStatus } from "@devbox/machine/vitals.ts";
import { Effect } from "effect";

import { PROBE_MS } from "./apps.ts";

const DEVBOX_SERVICES = [UNIT, HUB_UNIT, SPOKE_UNIT, TUNNEL_UNIT, BOARD_UNIT];

const USER_SERVICES = [T3_UNIT, ORCA_UNIT, REX_SERVICE, CAPY_UNIT];

const SHOW = ["show", "--property=Id,LoadState,ActiveState,NRestarts"];

const RESTARTS = /^\d+$/u;

const propertiesOf = (block: string) =>
  new Map(
    block.split("\n").flatMap((line) => {
      const at = line.indexOf("=");

      return at === -1 ? [] : [[line.slice(0, at), line.slice(at + 1)]];
    })
  );

const loadedIn = (shown: string) =>
  shown.split(/\n\s*\n/u).flatMap((block) => {
    const properties = propertiesOf(block);
    const unit = properties.get("Id") ?? "";
    const active = properties.get("ActiveState") ?? "";
    const restarts = properties.get("NRestarts") ?? "";
    const loaded = properties.get("LoadState") === "loaded";

    return loaded && RESTARTS.test(restarts)
      ? [{ unit, active, restarts: Number(restarts) } satisfies UnitStatus]
      : [];
  });

/**
 * The units devbox keeps running here, in either scope, with how often systemd has restarted each:
 * its own services, and T3 Code's, Orca's, Rex's and Capy Dock's, which it starts and leaves to
 * their programs. Its backup is left out, since it runs once each time its timer fires. Only units
 * systemd has loaded are listed. A scope whose manager does not answer gives none, and so does a
 * machine without systemd.
 */
export const unitsHere = Effect.gen(function* () {
  const host = yield* Host;

  if (!host.systemd) {
    return [];
  }

  const shown = yield* Effect.all(
    [
      host.run(["systemctl", ...SHOW, ...DEVBOX_SERVICES], {
        timeoutMs: PROBE_MS,
      }),
      runSystemctl("user", [...SHOW, ...DEVBOX_SERVICES, ...USER_SERVICES], {
        timeoutMs: PROBE_MS,
      }),
    ],
    { concurrency: 2 }
  );

  return shown.flatMap((ran) => (ran.code === 0 ? loadedIn(ran.stdout) : []));
});

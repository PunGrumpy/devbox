import path from "node:path";

import { Effect, FileSystem, Option, Schema } from "effect";

import { BOARD_UNIT } from "./board.ts";
import { Host } from "./host.ts";
import { systemctl } from "./settings.ts";
import { RuntimeFile } from "./t3-process.ts";
import { TUNNEL_UNIT } from "./tunnel.ts";
import {
  BACKUP_SERVICE,
  BACKUP_TIMER,
  HUB_UNIT,
  SPOKE_UNIT,
  T3_UNIT,
  UNIT,
  WORKSPACE_UNIT,
} from "./unit-names.ts";

/** Where systemd runs a unit: under the system manager, or under this user's own. */
export type Scope = "system" | "user";

/** Every unit devbox writes in the systemd scope that runs T3 Code. A run that picks the other scope finds them there. */
export const DEVBOX_UNITS = [
  UNIT,
  BACKUP_SERVICE,
  BACKUP_TIMER,
  HUB_UNIT,
  SPOKE_UNIT,
  TUNNEL_UNIT,
  BOARD_UNIT,
  WORKSPACE_UNIT,
] as const;

/**
 * A unit whose file is in place, and whether systemd runs it now and starts it at boot. A unit
 * counts as active unless systemd says it is stopped: one that is starting again, or whose
 * manager gives no answer, may still hold the T3 Code that serves.
 */
export interface UnitState {
  readonly unit: string;
  readonly active: boolean;
  readonly enabled: boolean;
}

/** What a machine already runs T3 Code and devbox's units under, read before `devbox up` changes anything. */
export interface Installed {
  /** The units of `DEVBOX_UNITS` whose file is in each scope, and T3's own `t3code.service` among the user ones. */
  readonly units: { readonly [scope in Scope]: readonly UnitState[] };
  /** The scope of the unit that runs the T3 Code server owning the base dir, where that can be told. */
  readonly serving: Option.Option<Scope>;
}

export const SCOPES = ["system", "user"] as const;

const unitIn = (installed: Installed, scope: Scope, unit: string) =>
  installed.units[scope].find((state) => state.unit === unit);

const running = (installed: Installed) => {
  if (unitIn(installed, "user", T3_UNIT)?.active === true) {
    return Option.some<Scope>("user");
  }

  const serve = SCOPES.filter(
    (scope) => unitIn(installed, scope, UNIT)?.active === true
  );

  if (serve.length === 1) {
    return Option.fromUndefinedOr(serve[0]);
  }

  return unitIn(installed, "user", T3_UNIT) === undefined
    ? Option.none<Scope>()
    : Option.some<Scope>("user");
};

/**
 * The scope a machine already keeps T3 Code in, which `--supervisor auto` keeps and the workspace
 * agent's unit follows, or none on a machine with no unit in either. With units in both, it is the
 * scope whose T3 Code serves, so the live one survives. When that cannot be told, it is the scope
 * of the T3 Code systemd runs: an active `t3code.service`, else the one scope with an active
 * `devbox.service`, else the user scope that holds `t3code.service`.
 */
export const scopeInUse = (installed: Installed) => {
  const system = installed.units.system.length > 0;
  const user = installed.units.user.length > 0;

  if (system && user) {
    return Option.orElse(installed.serving, () => running(installed));
  }

  if (system) {
    return Option.some<Scope>("system");
  }

  return user ? Option.some<Scope>("user") : Option.none<Scope>();
};

/** What `systemctl is-active` prints for a unit that is stopped. */
export const STOPPED: ReadonlySet<string> = new Set(["inactive", "failed"]);

const readSystemctl = (scope: Scope, args: readonly string[]) =>
  scope === "system" ? ["systemctl", ...args] : systemctl(scope, args);

const stateOf = (scope: Scope, unit: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const [active, enabled] = yield* Effect.all([
      host.run(readSystemctl(scope, ["is-active", unit])),
      host.run(readSystemctl(scope, ["is-enabled", unit])),
    ]);

    return {
      unit,
      active: !STOPPED.has(active.stdout.trim()),
      enabled: enabled.stdout.trim() === "enabled",
    } satisfies UnitState;
  });

const scopeOfProcess = (ps: string) => {
  const [unit, userUnit] = ps.trim().split(/\s+/u);

  if (unit === UNIT) {
    return Option.some<Scope>("system");
  }

  return userUnit === UNIT || userUnit === T3_UNIT
    ? Option.some<Scope>("user")
    : Option.none<Scope>();
};

const servingScope = (baseDir: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;

    const pid = Option.flatMap(
      yield* fs
        .readFileString(path.join(baseDir, "userdata", "server-runtime.json"))
        .pipe(Effect.option),
      (text) =>
        Option.flatMap(Schema.decodeUnknownOption(RuntimeFile)(text), (r) =>
          Option.fromUndefinedOr(r.pid)
        )
    );

    if (Option.isNone(pid)) {
      return Option.none<Scope>();
    }

    const ps = yield* host.run([
      "ps",
      "-o",
      "unit=,uunit=",
      "-p",
      String(pid.value),
    ]);

    return ps.code === 0 ? scopeOfProcess(ps.stdout) : Option.none<Scope>();
  });

/** Where `unit`'s file is, as a system unit under `etc` or a user unit under `home`. */
export const unitFilePath = (
  scope: Scope,
  unit: string,
  where: { readonly etc: string; readonly home: string }
) =>
  scope === "system"
    ? path.join(where.etc, "systemd", "system", unit)
    : path.join(where.home, ".config", "systemd", "user", unit);

/**
 * Reads what `scopeInUse` decides by: the state of each of devbox's units whose file can be read in
 * each scope, `t3code.service` among the user ones, and, when both scopes hold units, which one's
 * T3 Code owns `baseDir`.
 */
export const installedHere = (
  where: { readonly etc: string; readonly home: string },
  baseDir: string
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const unitsIn = (scope: Scope, names: readonly string[]) =>
      Effect.flatMap(
        Effect.filter(names, (unit) =>
          fs.readFileString(unitFilePath(scope, unit, where)).pipe(
            Effect.as(true),
            Effect.orElseSucceed(() => false)
          )
        ),
        (found) => Effect.forEach(found, (unit) => stateOf(scope, unit))
      );

    const units = {
      system: yield* unitsIn("system", DEVBOX_UNITS),
      user: yield* unitsIn("user", [...DEVBOX_UNITS, T3_UNIT]),
    };

    return {
      units,
      serving:
        units.system.length > 0 && units.user.length > 0
          ? yield* servingScope(baseDir)
          : Option.none<Scope>(),
    } satisfies Installed;
  });

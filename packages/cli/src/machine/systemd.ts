import { Data, Effect, Option } from "effect";

import { Host } from "./host.ts";
import type { RunOptions } from "./host.ts";
import { systemctl } from "./settings.ts";

/**
 * What a process needs in its environment to reach the user's systemd manager: XDG_RUNTIME_DIR, as
 * the Host finds it, or nothing when there is none to find. Give it to `systemctl --user`, and to
 * any installer that runs it, such as `rex server install`.
 */
export const userManagerEnv = Effect.gen(function* () {
  const host = yield* Host;
  const dir = yield* host.runtimeDir;

  return Option.match(dir, {
    onNone: () => ({}),
    onSome: (found) => ({ XDG_RUNTIME_DIR: found }),
  }) satisfies Readonly<Record<string, string>>;
});

/** `systemctl` in `scope`. A user unit is reached with `userManagerEnv`. */
export const runSystemctl = (
  scope: "system" | "user",
  args: readonly string[],
  options: RunOptions = {}
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const env = scope === "user" ? yield* userManagerEnv : {};

    return yield* host.run(systemctl(scope, args), {
      ...options,
      env: { ...env, ...options.env },
    });
  });

const SETTLE_EVERY = "500 millis";

/** How a unit systemd just started went, as `watchStarted` saw it. */
export type Started = Data.TaggedEnum<{
  /** `ready` held while the unit was active. */
  Ready: {};
  /** Active at every look, and `ready` never held. */
  Stayed: {};
  /** Not active at one look, in `state`, such as failed or activating. */
  Down: { readonly state: string };
}>;

export const Started = Data.taggedEnum<Started>();

/**
 * Looks at `unit` right after systemd started it, up to `rounds` times half a second apart. A unit
 * whose program exits as it starts is active for a moment, then not, so a start that succeeded is
 * not yet a unit that runs. It stops at the first look the unit is not active, and at the first one
 * `ready` holds.
 */
export const watchStarted = (
  scope: "system" | "user",
  unit: string,
  rounds: number,
  ready: Effect.Effect<boolean, never, Host>
) =>
  Effect.gen(function* () {
    for (let round = 0; round < rounds; round += 1) {
      if (round > 0) {
        yield* Effect.sleep(SETTLE_EVERY);
      }

      const ran = yield* runSystemctl(scope, ["is-active", unit]);
      const state = ran.stdout.trim();

      if (state !== "active") {
        return Started.Down({ state: state || "stopped" });
      }

      if (yield* ready) {
        return Started.Ready();
      }
    }

    return Started.Stayed();
  });

/** Whether the user's systemd manager answers this process. */
export const userManagerAnswers = (options: RunOptions = {}) =>
  Effect.map(
    runSystemctl("user", ["show-environment"], options),
    (ran) => ran.code === 0
  );

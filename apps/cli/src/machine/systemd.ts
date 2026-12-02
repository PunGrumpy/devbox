import { Effect, Option } from "effect";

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

/** Whether the user's systemd manager answers this process. */
export const userManagerAnswers = (options: RunOptions = {}) =>
  Effect.map(
    runSystemctl("user", ["show-environment"], options),
    (ran) => ran.code === 0
  );

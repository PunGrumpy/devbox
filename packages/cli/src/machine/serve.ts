import {
  pathsOf,
  probeHost,
  serveConfig,
  serveFlags,
} from "@devbox/machine/config.ts";
import type { ServeConfig } from "@devbox/machine/config.ts";
import { Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { Output } from "@devbox/machine/output.ts";
import { exists } from "@devbox/machine/paths.ts";
import { claimSetup, releaseSetup } from "@devbox/machine/setting-up.ts";
import { processEnv } from "@devbox/machine/settings.ts";
import { Effect, Option, Schedule, Schema } from "effect";
import { Command } from "effect/cli";
import { ChildProcess, ChildProcessSpawner } from "effect/process";

import { settleDotfiles } from "./dotfiles-settle.ts";
import { browserSandboxEnv } from "./plan.ts";
import { freePort, proxy } from "./proxy.ts";
import { postStart } from "./setup.ts";
import { settleAside } from "./take-aside.ts";

export class T3Missing extends Schema.TaggedError<T3Missing>()("T3Missing", {
  path: Schema.String,
}) {
  override get message() {
    return `T3 Code is not installed at ${this.path}`;
  }
  get hint() {
    return "run `devbox up` with the same --data, which installs it";
  }
}

export const t3Bind = (config: ServeConfig) =>
  Option.isSome(config.publicUrl) ? "127.0.0.1" : config.host;

export const answering = (bind: string, port: number, attempts: number) =>
  Effect.gen(function* () {
    const host = yield* Host;

    return yield* host.answers(port, probeHost(bind)).pipe(
      Effect.flatMap((ok) => (ok ? Effect.succeed(true) : Effect.fail(false))),
      Effect.retry({ schedule: Schedule.spaced("1 second"), times: attempts }),
      Effect.orElseSucceed(() => false)
    );
  });

/**
 * T3 Code runs with SHELL=/bin/bash, since agents run their commands in $SHELL and keep bash when
 * the login shell is zsh. On hosts that block user namespaces, browserSandboxEnv makes T3 Code and
 * agent-browser run Chrome with --no-sandbox.
 */
export const serve = Command.make("serve", serveFlags, (flags) =>
  Effect.gen(function* () {
    const { home } = yield* Locations;
    const config = yield* serveConfig(flags, home);
    const host = yield* Host;
    const out = yield* Output;
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const { t3 } = pathsOf(config.data);

    if (!(yield* exists(t3))) {
      return yield* new T3Missing({ path: t3 });
    }

    yield* settleDotfiles(home, config.data);
    yield* settleAside(home, config.data, true);

    const sandbox = (yield* host.run(["unshare", "-Ur", "true"])).code === 0;

    const env = {
      ...processEnv(config.data),
      T3CODE_HOME: config.baseDir,
      SHELL: "/bin/bash",
      ...browserSandboxEnv(sandbox),
    };

    const bind = t3Bind(config);

    const t3Port = Option.isSome(config.publicUrl)
      ? yield* freePort
      : config.port;

    if (Option.isSome(config.publicUrl)) {
      yield* proxy({
        host: config.host,
        port: config.port,
        upstream: t3Port,
        publicUrl: config.publicUrl.value,
      });
      yield* out.log(
        `proxy: :${config.port} -> T3 on 127.0.0.1:${t3Port} as ${config.publicUrl.value}`
      );
    }

    yield* out.log(`t3: browser sandbox ${sandbox ? "on" : "off"}`);

    if (config.setup) {
      yield* claimSetup(config.data);
      yield* answering(bind, t3Port, 600).pipe(
        Effect.flatMap((up) =>
          up
            ? postStart(config, home)
            : out.warn("setup: T3 never answered, skipped")
        ),
        Effect.ensuring(releaseSetup(config.data)),
        Effect.forkScoped
      );
    }

    const t3Serve = ChildProcess.make(
      t3,
      [
        "serve",
        "--host",
        bind,
        "--port",
        String(t3Port),
        "--base-dir",
        config.baseDir,
        config.workspace,
      ],
      {
        env,
        extendEnv: true,
        stdin: "ignore",
        stdout: "inherit",
        stderr: "inherit",
        forceKillAfter: "10 seconds",
      }
    );

    return yield* spawner.exitCode(t3Serve).pipe(
      Effect.flatMap((code) =>
        out.warn(`t3 exited with ${code}, starting it again in 5s`)
      ),
      Effect.catch((error) => out.warn(`t3 did not start: ${error.message}`)),
      Effect.andThen(Effect.sleep("5 seconds")),
      Effect.forever
    );
  }).pipe(Effect.scoped)
).pipe(
  Command.withDescription(
    "Run T3 Code in the foreground, behind a Host-rewriting proxy when --public-url is set. `devbox up` keeps this running."
  )
);

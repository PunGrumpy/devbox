import { Host } from "@devbox/machine/host.ts";
import type { RunOptions } from "@devbox/machine/host.ts";
import { Config, Effect, Option } from "effect";

const PASSED = [
  "XDG_CACHE_HOME",
  "XDG_CONFIG_HOME",
  "XDG_DATA_HOME",
  "SSH_AUTH_SOCK",
  "SSL_CERT_DIR",
  "SSL_CERT_FILE",
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "NO_PROXY",
  "ALL_PROXY",
  "http_proxy",
  "https_proxy",
  "no_proxy",
  "all_proxy",
  "GH_CONFIG_DIR",
  "GH_HOST",
  "GH_TOKEN",
  "GITHUB_TOKEN",
  "MISE_CONFIG_DIR",
  "MISE_DATA_DIR",
];

/** The variables of `names` that are set here, and not to nothing. */
export const variablesOf = (names: readonly string[]) =>
  Effect.map(
    Effect.forEach(names, (name) =>
      Effect.map(
        Effect.orDie(Config.option(Config.String(name))),
        (value) => [name, Option.getOrElse(value, () => "")] as const
      )
    ),
    (found) => Object.fromEntries(found.filter(([, value]) => value !== ""))
  );

/**
 * Runs a program with `env` and with nothing of this process's own environment but what finds the
 * program, its settings and the network. It takes the other names away on the command line and passes
 * no value there, since one can be a secret.
 */
export const runQuietly = (
  argv: readonly string[],
  {
    env,
    ...options
  }: RunOptions & { readonly env: Readonly<Record<string, string>> }
) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const set = {
      LC_ALL: "C",
      PATH: host.path,
      ...(yield* variablesOf(PASSED)),
      ...env,
    };

    const taken = Object.keys(process.env).filter((name) => !(name in set));

    return yield* host.run(
      ["env", ...taken.flatMap((name) => ["-u", name]), ...argv],
      { ...options, env: set }
    );
  });

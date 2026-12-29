import path from "node:path";

import { Effect, Option, Schema } from "effect";

import { checkoutOf, Host, unitCommand } from "./host.ts";
import { processEnv, SYSTEM_PATH, systemdQuote } from "./settings.ts";

/** What the workspace agent's unit runs with. */
export interface WorkspaceUnit {
  /** The user it runs as, which a system unit names with `User=`. */
  readonly user: string;
  /** How devbox is started, as `Host.self` gives it. */
  readonly self: readonly string[];
  /** Where `devbox up` keeps this machine's data, which sets the unit's PATH. */
  readonly data: string;
  /** The `t3` that lists this machine's links. */
  readonly t3: string;
  /** Where T3 Code answers. */
  readonly t3Host: string;
  readonly t3Port: number;
  /** The git tree of the code the agent runs, so new code changes the unit, or none. */
  readonly revision: Option.Option<string>;
}

/**
 * The line a unit of devbox's own names the code it runs with. New code changes the line, and so
 * the unit, which is what restarts it.
 */
export const REVISION_LINE = "Environment=DEVBOX_REVISION=";

/** A unit of devbox's own that Effect stops on SIGTERM exits 130, which is a clean stop. */
export const CLEAN_STOP = "SuccessExitStatus=130";

/**
 * Where the agent's unit file is kept as it was when the agent last started from it. `devbox
 * workspace adopt` and `devbox up` write it once the agent runs that file, so the next of them
 * restarts the agent only when the file changed, or a run before it did not see it start.
 */
export const workspaceStartedFile = (home: string) =>
  path.join(home, ".config", "devbox", "workspace-started");

/**
 * Where the agent keeps the key of the hub that asks it for something, since it learns that key from
 * a request alone. `devbox workspace adopt` writes it too, where it is told of one key.
 */
export const workspaceHubFile = (home: string) =>
  path.join(home, ".config", "devbox", "workspace-hub");

/**
 * The agent's unit file, as `devbox workspace adopt` and `devbox up` write it. KillMode=process,
 * because the `devbox up` the agent starts must outlive a restart of the agent, as the spoke's does.
 */
export const workspaceUnitFile = (
  scope: "system" | "user",
  unit: WorkspaceUnit
) => {
  const searchPath = `PATH=${processEnv(unit.data, SYSTEM_PATH).PATH}`;

  return [
    "[Unit]",
    "Description=devbox workspace agent, which answers devboxd for this user, kept running by devbox",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    ...(scope === "system" ? [`User=${unit.user}`] : []),
    `Environment=${systemdQuote(searchPath)}`,
    ...Option.match(unit.revision, {
      onNone: () => [],
      onSome: (tree) => [`${REVISION_LINE}${tree}`],
    }),
    `ExecStart=${[
      ...unitCommand(unit.self),
      "workspace",
      "--t3",
      unit.t3,
      "--t3-port",
      String(unit.t3Port),
      "--t3-host",
      unit.t3Host,
    ]
      .map(systemdQuote)
      .join(" ")}`,
    "KillMode=process",
    CLEAN_STOP,
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    `WantedBy=${scope === "system" ? "multi-user.target" : "default.target"}`,
    "",
  ].join("\n");
};

const GitTree = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[0-9a-f]{40,64}$/u))
);

/** The git tree of `packages` in the checkout this devbox runs from, or none where git cannot say. */
export const codeRevision = Effect.gen(function* () {
  const host = yield* Host;
  const checkout = checkoutOf(host.self);

  if (Option.isNone(checkout)) {
    return Option.none<string>();
  }

  const tree = yield* host.run([
    "git",
    "-C",
    checkout.value,
    "rev-parse",
    "HEAD:packages",
  ]);

  return tree.code === 0
    ? Schema.decodeUnknownOption(GitTree)(tree.stdout.trim())
    : Option.none<string>();
});

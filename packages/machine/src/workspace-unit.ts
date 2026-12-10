import path from "node:path";

import { Effect, Option, Schema } from "effect";

import { checkoutOf, Host } from "./host.ts";
import {
  processEnv,
  settingsFor,
  SYSTEM_PATH,
  systemdQuote,
} from "./settings.ts";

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

/** Where `unit`'s file is, as a system unit under `etc` or a user unit under `home`. */
export const unitFilePath = (
  scope: "system" | "user",
  unit: string,
  where: { readonly etc: string; readonly home: string }
) =>
  scope === "system"
    ? path.join(where.etc, "systemd", "system", unit)
    : path.join(where.home, ".config", "systemd", "user", unit);

const EFFECT_INTERRUPT_EXIT = 130;

/**
 * The agent's unit file, as `devbox workspace adopt` writes it and `devbox up` will. KillMode=process,
 * because the `devbox up` the agent starts must outlive a restart of the agent, as the spoke's does.
 */
export const workspaceUnitFile = (
  scope: "system" | "user",
  unit: WorkspaceUnit
) => {
  const searchPath = `PATH=${processEnv(settingsFor(unit.data), SYSTEM_PATH).PATH}`;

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
      onSome: (tree) => [`Environment=DEVBOX_REVISION=${tree}`],
    }),
    `ExecStart=${[
      ...unit.self,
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
    `SuccessExitStatus=${EFFECT_INTERRUPT_EXIT}`,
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

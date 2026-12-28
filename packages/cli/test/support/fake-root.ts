import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import type { Ran } from "@devbox/machine/host.ts";
import { publicKeyOf } from "@devbox/machine/signed.ts";
import { Effect, Schema } from "effect";

import { makeMachine } from "./host.ts";
import type { FakeMachine } from "./host.ts";
import { HUB, hubOnCloudflare } from "./hub-on-cloudflare.ts";
import { readJson } from "./json.ts";
import { dashedHubKey } from "./keys.ts";
import { writeRoot } from "./proc.ts";
import { devbox, devboxd, devboxdKilledAt, devboxOnTestClock } from "./run.ts";

const KEY = publicKeyOf(dashedHubKey());

const DAEMON = "system:devboxd.service";
const SPOKE = "devbox-spoke.service";
const AGENT = "devbox-workspace.service";

/** What the hub's page writes for a machine, without the join code. */
export const PASTED = [
  "up",
  "--name",
  "edge-7",
  "--spoke",
  `--trust=${KEY}`,
  "--hub-url",
  HUB,
  "--agents",
  "none",
  "--tools",
  "none",
  "--apps",
  "t3",
  "--no-setup",
] as const;

/** How the sudo and the `daemon.sh` that `machineWithRoot` plays behave, and what they were given. */
export interface PlayedRoot {
  /** What the person types when sudo asks. */
  password: "right" | "wrong";
  /** The step of `devboxd enroll` it is killed before, or null. */
  killAt: number | null;
  /** What `daemon.sh` was run with, and the code it was given. */
  readonly runs: {
    readonly argv: readonly string[];
    readonly code: string | undefined;
  }[];
}

/** What a run on `machineWithRoot` is given. `answers` is a terminal, and what is typed on it. */
export interface Typed {
  readonly code?: string;
  readonly answers?: readonly string[];
  /** The variable `install.sh` sets on a machine that is not set up. */
  readonly ask?: "root";
}

const Settings = Schema.Struct({
  ops: Schema.optional(Schema.Array(Schema.String)),
});

const readOr = (file: string) =>
  existsSync(file) ? readFileSync(file, "utf-8") : null;

/**
 * A machine with devbox in `~/.devbox`, a hub on Cloudflare that answers it, and a sudo that runs
 * the checkout's `daemon.sh` as root. That one is played: it puts a made-up devboxd in place, and
 * runs the real `devboxd enroll` with its settings under the fake machine's own `/`. Every other
 * `sudo` is the fake machine's. `sudo: false` is a user whom sudo asks for a password. `heardFrom`
 * says which of the spoke and devboxd run with a join token for a name, and `ops` what the hub may
 * ask devboxd for.
 */
export const machineWithRoot = (overrides: Partial<FakeMachine> = {}) => {
  const hub = hubOnCloudflare();

  const m = makeMachine({
    systemd: true,
    userBus: true,
    binaries: new Set(["npm", "sudo"]),
    ...overrides,
  });

  const checkout = path.join(m.home, ".devbox");
  const script = path.join(checkout, "daemon.sh");
  const env = { HOME: m.home, PATH: "/usr/bin:/bin" };
  const etc = path.join(m.etc, "devbox");
  const state = path.join(m.base, "var/lib/devbox");

  const root: PlayedRoot = { password: "right", killAt: null, runs: [] };

  m.answer = hub.answer;
  m.self = ["/opt/bun", path.join(checkout, "packages/cli/src/cli.ts")];
  writeRoot(m, "home/.devbox/daemon.sh", "# played by fake-root.ts\n");
  writeRoot(m, "etc/passwd", `agent:x:1000:1000::${m.home}:/bin/bash\n`);

  const { host } = m;
  const asUser: FakeMachine = { ...m, host: { ...host } };

  const isActive = (unit: string) =>
    ["user", "system"].some(
      (scope) => m.units.get(`${scope}:${unit}`)?.active === true
    );

  const devboxdStarted = () => {
    const token = readOr(path.join(state, "hub-join"));

    if (token !== null && hub.nameOf(token) !== null) {
      writeRoot(m, "run/devboxd/hub-connected", "");
    }
  };

  const adopt = (argv: readonly string[]) =>
    Effect.promise(async () => {
      const ran = await devboxOnTestClock(
        env,
        ["workspace", "adopt", ...argv.slice(argv.indexOf("devbox") + 1)],
        asUser
      );

      if (isActive(AGENT)) {
        writeRoot(
          m,
          "run/devboxd/workspace.state",
          JSON.stringify({ user: "agent", heardAt: null, missing: null })
        );
      }

      return { code: ran.code, stdout: ran.out, stderr: ran.err };
    });

  const asRoot: FakeMachine = {
    ...m,
    host: {
      ...host,
      uid: 0,
      self: [path.join(m.base, "usr/local/bin/devboxd")],
      run: (argv, options) =>
        argv[0] === "systemd-run"
          ? adopt(argv)
          : host.run(argv, options).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  if (
                    ["start", "restart"].includes(argv[1] ?? "") &&
                    argv[2] === "devboxd.service"
                  ) {
                    devboxdStarted();
                  }
                })
              )
            ),
    },
  };

  const daemonSh = (argv: readonly string[], code: string | undefined) =>
    Effect.promise(async () => {
      root.runs.push({ argv, code });

      if (!m.sudo && (argv[1] === "-n" || root.password === "wrong")) {
        return {
          code: 1,
          stdout: "",
          stderr: "sudo: 3 incorrect password attempts\n",
        } satisfies Ran;
      }

      writeRoot(m, "usr/local/bin/devboxd", "a made-up compiled devboxd\n");

      const args = [
        "enroll",
        ...argv.slice(argv.indexOf(script) + 1),
        "--etc",
        etc,
        "--state",
        state,
      ];

      const given: Record<string, string> =
        code === undefined ? {} : { DEVBOX_JOIN: code };

      const ran =
        root.killAt === null
          ? await devboxd(asRoot, args, given)
          : await devboxdKilledAt(asRoot, args, given, root.killAt);

      if (ran.code === null) {
        throw new Error("the machine lost its power");
      }

      return { code: ran.code, stdout: "", stderr: ran.err } satisfies Ran;
    });

  m.host = {
    ...host,
    run: (argv, options) =>
      argv[0] === "sudo" && argv.includes(script)
        ? daemonSh(argv, options?.env?.DEVBOX_JOIN)
        : host.run(argv, options),
  };

  const tokenOf = (file: string) => {
    const token = readOr(file);

    return token === null ? null : hub.nameOf(token.trim());
  };

  const heardFrom = (name: string) => {
    const devboxdIs =
      m.units.get(DAEMON)?.active === true &&
      tokenOf(path.join(state, "hub-join")) === name;

    const spokeIs =
      isActive(SPOKE) &&
      tokenOf(path.join(m.home, ".config/devbox/hub-join")) === name;

    return [devboxdIs && "devboxd", spokeIs && "spoke"].filter(
      (one) => one !== false
    );
  };

  const run = async (
    args: readonly string[],
    { code, answers, ask }: Typed = {}
  ) => {
    const given = new Map(Object.entries(env));

    if (code !== undefined) {
      given.set("DEVBOX_JOIN", code);
    }

    if (ask !== undefined) {
      given.set("DEVBOX_ASK", ask);
    }

    return await devbox(
      Object.fromEntries(given),
      args,
      answers === undefined ? { machine: m } : { answers, machine: m }
    );
  };

  return {
    m,
    hub,
    env,
    root,
    run,
    heardFrom,
    agentRuns: () => isActive(AGENT),
    ops: () =>
      readJson(Settings, readOr(path.join(etc, "daemon.json")) ?? "{}").ops,
  };
};

export type RootMachine = ReturnType<typeof machineWithRoot>;

import path from "node:path";

import {
  hubJoinFile,
  joinHub,
  readToken,
  tokenFor,
} from "@devbox/daemon/dial.ts";
import { flagValue, sameOrigin } from "@devbox/daemon/leave.ts";
import { anotherRunning, runsDir } from "@devbox/daemon/runs.ts";
import type { AgentId } from "@devbox/machine/agent-list.ts";
import {
  AGENT_REGISTRY,
  AgentInstallFailed,
  agentBin,
  agentName,
  agentsIn,
  installAgent,
  isAgentId,
  loginHint,
  presentAgents,
  recordChosenAgents,
  removeDroppedAgents,
  skillsAgentsOf,
} from "@devbox/machine/agents.ts";
import { appName, NEED_AN_AGENT } from "@devbox/machine/app-list.ts";
import type { AppId } from "@devbox/machine/app-list.ts";
import { AppFailed, appsBefore } from "@devbox/machine/apps.ts";
import type { KeptT3 } from "@devbox/machine/apps.ts";
import { backupPaths, isTurnedOff } from "@devbox/machine/backup.ts";
import { planBoard } from "@devbox/machine/board.ts";
import { bringInstalled, recordChosen } from "@devbox/machine/choice.ts";
import {
  machineConfig,
  machineFile,
  pathsOf,
  probeHost,
  serveArgs,
  serveConfig,
  upFlags,
  lastSetUp,
  withoutSpoke,
} from "@devbox/machine/config.ts";
import type { MachineConfig } from "@devbox/machine/config.ts";
import { NotATerminal } from "@devbox/machine/errors.ts";
import { checkoutOf, Host } from "@devbox/machine/host.ts";
import { Locations } from "@devbox/machine/locations.ts";
import { inWords, Output } from "@devbox/machine/output.ts";
import {
  OWED_DEPENDENCIES,
  OWED_SETUP,
  OWED_T3,
  readOwed,
  settle,
  writeOwed,
} from "@devbox/machine/owed.ts";
import { AbsolutePath, exists, isUnderRoot } from "@devbox/machine/paths.ts";
import { whileSettingUp } from "@devbox/machine/setting-up.ts";
import {
  gitEntries,
  miseDataDir,
  processEnv,
  settingsFor,
  shellQuote,
  systemctl,
} from "@devbox/machine/settings.ts";
import { refText } from "@devbox/machine/skill-refs.ts";
import type { SkillRefs } from "@devbox/machine/skill-refs.ts";
import { recordChosenSkills, skillsAddedFile } from "@devbox/machine/skills.ts";
import type { SkillChoice } from "@devbox/machine/skills.ts";
import { toolName } from "@devbox/machine/tool-read.ts";
import type { ToolId } from "@devbox/machine/tool-read.ts";
import {
  miseGlobalConfig,
  TOOL_REGISTRY,
  toolsOnDisk,
} from "@devbox/machine/tools.ts";
import type { ToolIds } from "@devbox/machine/tools.ts";
import {
  cloudflaredPath,
  TUNNEL_UNIT,
  tunnelTokenFile,
} from "@devbox/machine/tunnel.ts";
import {
  BACKUP_TIMER,
  HUB_UNIT,
  SPOKE_UNIT,
  T3_UNIT,
  UNIT,
  WORKSPACE_UNIT,
} from "@devbox/machine/unit-names.ts";
import {
  DEVBOX_UNITS,
  installedHere,
  scopeInUse,
  SCOPES,
  STOPPED,
} from "@devbox/machine/unit-scope.ts";
import type { Installed, Scope } from "@devbox/machine/unit-scope.ts";
import { SPOKE_PORT } from "@devbox/machine/vitals.ts";
import {
  codeRevision,
  workspaceStartedFile,
} from "@devbox/machine/workspace-unit.ts";
import { carriesThisUser } from "@devbox/machine/workspace.ts";
import { writeWhole } from "@devbox/machine/write-whole.ts";
import type { Duration } from "effect";
import { Config, Effect, FileSystem, Option, Schema } from "effect";
import { Command } from "effect/cli";

import packageJson from "../../package.json" with { type: "json" };
import { resticRepositoryOf } from "../backup/config.ts";
import { mayTakeOff, sparingSessions } from "./agree.ts";
import { aptInstall } from "./apt.ts";
import { chooseLists } from "./choose.ts";
import {
  ensureApps,
  leaveApps,
  OWED_APPS,
  recordChosenApps,
} from "./ensure-apps.ts";
import { linksToPlace, placeLink } from "./home-links.ts";
import type { HomeLink } from "./home-links.ts";
import { installAddedSkills, withoutTaken } from "./install-skills.ts";
import { isHubsRun, namedAsBefore, sinceLastRun } from "./last-flags.ts";
import type { AskedFlags } from "./last-flags.ts";
import { checkNewTools } from "./new-tools.ts";
import {
  BackupFact,
  Change,
  dropInPath,
  machineInfoPath,
  profilePath,
  ServeState,
  Supervisor,
  T3Runner,
  t3SettingsPath,
  unitPath,
} from "./plan.ts";
import type { Context, Facts } from "./plan.ts";
import {
  askedOfRoot,
  forTheSameHub,
  howToReport,
  installDevboxd,
  noteWithoutRoot,
} from "./reporting.ts";
import { answering } from "./serve.ts";
import {
  ensureMise,
  installAddedTools,
  linkAddedSkills,
  postStart,
  removeDroppedSkills,
  removeDroppedTools,
} from "./setup.ts";
import { settleAside } from "./take-aside.ts";

export class UpFailed extends Schema.TaggedError<UpFailed>()("UpFailed", {
  message: Schema.String,
  hint: Schema.optional(Schema.String),
}) {}

const T3Package = Schema.fromJsonString(
  Schema.Struct({ version: Schema.String })
);

const CANNOT: Record<Scope, string> = {
  system: "a system unit needs systemd and passwordless sudo",
  user: "systemctl --user does not answer here",
};

const pickScope = (
  config: MachineConfig,
  sudo: boolean,
  installed: Installed
) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const runs = (scope: Scope) =>
      scope === "system"
        ? Effect.succeed(host.systemd && sudo)
        : Effect.map(
            host.run(["systemctl", "--user", "show-environment"]),
            (r) => r.code === 0
          );

    if (config.supervisor === "system" || config.supervisor === "user") {
      return (yield* runs(config.supervisor))
        ? Option.some(config.supervisor)
        : yield* new UpFailed({ message: CANNOT[config.supervisor] });
    }

    if (config.supervisor === "detached") {
      return Option.none<Scope>();
    }

    const inUse = scopeInUse(installed);

    if (Option.isSome(inUse)) {
      const scope = inUse.value;

      return (yield* runs(scope))
        ? inUse
        : yield* new UpFailed({
            message: `T3 Code runs here under ${scope} units, and ${CANNOT[scope]}`,
            hint:
              scope === "system"
                ? "give this user passwordless sudo again, then run devbox up again"
                : `run devbox up where systemctl --user answers, as in a login session, or pass --supervisor system to move T3 Code to system units, which ends every agent session once`,
          });
    }

    if (yield* runs("system")) {
      return Option.some<Scope>("system");
    }

    return (yield* runs("user"))
      ? Option.some<Scope>("user")
      : Option.none<Scope>();
  });

const resolveSupervisor = (
  config: MachineConfig,
  ctx: Context,
  sudo: boolean,
  installed: Installed
) =>
  Effect.gen(function* () {
    const scope = yield* pickScope(config, sudo, installed);

    const stranded = installed.units.system.map(({ unit }) => unit);

    const leavesSystem = Option.match(scope, {
      onNone: () => config.supervisor === "detached",
      onSome: (to) => to === "user",
    });

    const live = installed.units.system.filter(
      ({ active, enabled }) => active || enabled
    );

    if (!sudo && live.length > 0 && leavesSystem) {
      return yield* new UpFailed({
        message: `devbox's system units ${live.map(({ unit }) => unit).join(", ")} must go before it runs ${Option.isNone(scope) ? "T3 Code detached" : "user units"}, and that needs passwordless sudo`,
        hint: `run \`sudo systemctl disable --now ${stranded.join(" ")} && sudo rm ${stranded.map((unit) => shellQuote(unitPath("system", ctx, unit))).join(" ")}\`, then devbox up again`,
      });
    }

    return Option.match(scope, {
      onNone: () => Supervisor.Detached(),
      onSome: (to) => Supervisor.Systemd({ scope: to }),
    });
  });

const scopeOf = (supervisor: Supervisor) =>
  Supervisor.$match(supervisor, {
    Systemd: ({ scope }) => Option.some(scope),
    Detached: () => Option.none<"system" | "user">(),
  });

const servedBy = (on: boolean) =>
  on ? ServeState.Running({ pids: [] }) : ServeState.Stopped();

const resolveRunner = (supervisor: Supervisor, config: MachineConfig) =>
  Effect.gen(function* () {
    const host = yield* Host;

    if (!config.apps.ids.includes("t3")) {
      return T3Runner.Off();
    }

    if (
      Supervisor.$is("Systemd")(supervisor) &&
      supervisor.scope === "user" &&
      Option.isNone(config.publicUrl)
    ) {
      const unshare = yield* host.run(["unshare", "-Ur", "true"]);

      return T3Runner.T3Service({ sandbox: unshare.code === 0 });
    }

    return T3Runner.Devbox();
  });

const resolveNpm = (config: MachineConfig, home: string) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const out = yield* Output;
    const { mise, npmShim } = pathsOf(config.data);

    const shimReady = exists(npmShim);

    if (yield* host.which("npm")) {
      return "npm";
    }

    if (yield* shimReady) {
      return npmShim;
    }

    const env = processEnv(config.data);
    yield* out.log("node: npm is missing, installing Node LTS with mise");

    if ((yield* host.run(["dpkg", "-s", "libatomic1"])).code === 1) {
      yield* host.run(
        ["sudo", "-n", "apt-get", "install", "-y", "-qq", "libatomic1"],
        {
          env: { ...env, DEBIAN_FRONTEND: "noninteractive" },
          inherit: true,
        }
      );
    }

    if (yield* ensureMise(config.data, env)) {
      const { file } = yield* miseGlobalConfig(home);
      yield* host.run([mise, "use", "--path", file, "--yes", "node@lts"], {
        env,
        inherit: true,
      });
    }

    return (yield* shimReady) ? npmShim : "npm";
  });

const backupOff = (envPath: string) =>
  BackupFact.Off({
    why: `off. Run \`devbox backup sources\` to create ${envPath}, set RESTIC_REPOSITORY in it, then run \`devbox up\` again`,
  });

const backupTurnedOff = (turnedOff: string) =>
  BackupFact.Off({
    why: `turned off on the hub. Set them up again there, or delete ${turnedOff} and run \`devbox up\` again`,
  });

const textIn = (files: Facts["files"], file: string) =>
  Option.flatten(Option.fromUndefinedOr(files.get(file)));

const agentRunning = (
  supervisor: Supervisor,
  ctx: Context,
  files: Facts["files"]
) =>
  Supervisor.$match(supervisor, {
    Detached: () => Effect.succeed(false),
    Systemd: ({ scope }) =>
      Effect.gen(function* () {
        const host = yield* Host;
        const unit = textIn(files, unitPath(scope, ctx, WORKSPACE_UNIT));
        const started = textIn(files, workspaceStartedFile(ctx.home));

        const [active, enabled] = yield* Effect.all([
          host.run(systemctl(scope, ["is-active", WORKSPACE_UNIT])),
          host.run(systemctl(scope, ["is-enabled", WORKSPACE_UNIT])),
        ]);

        return (
          active.stdout.trim() === "active" &&
          enabled.stdout.trim() === "enabled" &&
          Option.isSome(unit) &&
          Option.contains(started, unit.value)
        );
      }),
  });

const gather = (
  config: MachineConfig,
  ctx: Context,
  npm: string,
  carried: boolean,
  was: {
    readonly baseDir: string;
    readonly listsMoved: boolean;
    readonly links: readonly HomeLink[];
  }
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const read = (file: string) => fs.readFileString(file).pipe(Effect.option);
    const sudo = (yield* host.run(["sudo", "-n", "true"])).code === 0;

    const filePaths = [
      machineInfoPath(ctx.etc),
      profilePath(ctx.etc),
      machineFile(ctx.home),
      pathsOf(config.data).agents,
      pathsOf(config.data).apps,
      pathsOf(config.data).tools,
      pathsOf(config.data).skills,
      t3SettingsPath(config.baseDir),
      backupPaths(ctx.home).env,
      ...SCOPES.flatMap((scope) =>
        DEVBOX_UNITS.map((unit) => unitPath(scope, ctx, unit))
      ),
      unitPath("user", ctx, T3_UNIT),
      dropInPath(ctx),
      ...(carried ? [workspaceStartedFile(ctx.home)] : []),
    ];

    const files = new Map(
      yield* Effect.forEach(filePaths, (file) =>
        Effect.map(read(file), (c) => [file, c] as const)
      )
    );

    const owed = yield* readOwed(ctx.home);
    const already = yield* installedHere(ctx, config.baseDir);

    const supervisor = yield* resolveSupervisor(config, ctx, sudo, already);
    const runner = yield* resolveRunner(supervisor, config);

    const git = new Map(
      yield* Effect.forEach(gitEntries(ctx.settings), ({ key }) =>
        Effect.map(
          host.run(["git", "config", "--global", "--get-all", key]),
          (r) => {
            const lines = r.code === 0 ? r.stdout.split("\n") : [];

            return [
              key,
              lines.slice(0, Math.max(0, lines.length - 1)),
            ] as const;
          }
        )
      )
    );

    const installed = yield* read(pathsOf(config.data).t3Package).pipe(
      Effect.map(
        Option.flatMap((text) => Schema.decodeUnknownOption(T3Package)(text))
      ),
      Effect.map(Option.map((pkg) => pkg.version))
    );

    const latest = T3Runner.$is("Off")(runner)
      ? Option.none<string>()
      : yield* Effect.map(
          host.run([npm, "view", `t3@${config.channel}`, "version"], {
            env: processEnv(config.data),
          }),
          (view) =>
            Option.filter(
              Option.some(view.stdout.trim()),
              (v) => view.code === 0 && v !== ""
            )
        );

    const unitRunning = (scope: "system" | "user", unit: string) =>
      Effect.map(
        Effect.all([
          host.run(systemctl(scope, ["is-active", unit])),
          host.run(systemctl(scope, ["is-enabled", unit])),
        ]),
        ([active, enabled]) =>
          active.stdout.trim() === "active" &&
          enabled.stdout.trim() === "enabled"
      );

    const baseDirs = new Set([config.baseDir, was.baseDir]);

    const detachedServes = Effect.map(host.processes, (processes) =>
      processes.filter(
        (p) =>
          ctx.self.every((part, i) => p.argv[i] === part) &&
          p.argv[ctx.self.length] === "serve" &&
          p.argv.some(
            (arg, i) =>
              (p.argv[i - 1] === "--base-dir" && baseDirs.has(arg)) ||
              (p.argv[i - 1] === "--port" && arg === String(config.port))
          )
      )
    );

    const units = [...already.units.system, ...already.units.user];

    const unitServes = units.some(
      ({ unit, active }) => unit === UNIT && active
    );

    const detached = (yield* detachedServes).map((p) => p.pid);

    const live =
      detached.length > 0 ||
      unitServes ||
      units.some(({ unit, active }) => unit === T3_UNIT && active);

    const strays =
      Supervisor.$is("Detached")(supervisor) || unitServes ? [] : detached;

    const detachedServe = Effect.map(detachedServes, (ours) => {
      const want = [...ctx.self, ...serveArgs(config)];
      const pids = ours.map((p) => p.pid);

      if (ours.length === 0) {
        return ServeState.Stopped();
      }

      return ours.length === 1 && ours[0]?.argv.join("\0") === want.join("\0")
        ? ServeState.Running({ pids })
        : ServeState.Stale({ pids });
    });

    const serve = yield* T3Runner.$match(runner, {
      Devbox: () =>
        Supervisor.$match(supervisor, {
          Systemd: ({ scope }) =>
            Effect.map(unitRunning(scope, UNIT), servedBy),
          Detached: () => detachedServe,
        }),
      T3Service: () => Effect.map(unitRunning("user", T3_UNIT), servedBy),
      Off: () =>
        Supervisor.$match(supervisor, {
          Systemd: () => Effect.succeed(ServeState.Stopped()),
          Detached: () => detachedServe,
        }),
    });

    const linger = Supervisor.$match(supervisor, {
      Systemd: ({ scope }) =>
        scope === "user"
          ? Effect.map(
              host.run([
                "loginctl",
                "show-user",
                ctx.user,
                "--property=Linger",
              ]),
              (r) =>
                r.code === 0
                  ? Option.some(r.stdout.trim() === "Linger=yes")
                  : Option.none()
            )
          : Effect.succeed(Option.none<boolean>()),
      Detached: () => Effect.succeed(Option.none<boolean>()),
    });

    const { env: envPath, turnedOff } = backupPaths(ctx.home);
    const isOff = yield* isTurnedOff(ctx.home);

    const backup = yield* Option.match(
      Option.flatten(Option.fromUndefinedOr(files.get(envPath))),
      {
        onNone: () => Effect.succeed(backupOff(envPath)),
        onSome: (text) =>
          resticRepositoryOf(text) === undefined || isOff
            ? Effect.succeed(
                isOff ? backupTurnedOff(turnedOff) : backupOff(envPath)
              )
            : Effect.gen(function* () {
                const missing = yield* Effect.filter(
                  ["restic", "sqlite3"],
                  (name) => Effect.map(host.which(name), (found) => !found)
                );

                const timer = yield* Supervisor.$match(supervisor, {
                  Systemd: ({ scope }) =>
                    Effect.map(
                      Effect.all([
                        host.run(systemctl(scope, ["is-active", BACKUP_TIMER])),
                        host.run(
                          systemctl(scope, ["is-enabled", BACKUP_TIMER])
                        ),
                      ]),
                      ([active, enabled]) => ({
                        active:
                          !STOPPED.has(active.stdout.trim()) &&
                          !owed.has(BACKUP_TIMER),
                        enabled: enabled.stdout.trim() === "enabled",
                      })
                    ),
                  Detached: () =>
                    Effect.succeed({ active: false, enabled: false }),
                });

                return BackupFact.On({
                  missing,
                  timer,
                  apt: yield* host.which("apt-get"),
                });
              }),
      }
    );

    const checkout = checkoutOf(ctx.self);
    const revision = yield* codeRevision;

    const running = (unit: string) =>
      Supervisor.$match(supervisor, {
        Systemd: ({ scope }) =>
          Effect.map(unitRunning(scope, unit), (on) => on && !owed.has(unit)),
        Detached: () => Effect.succeed(false),
      });

    const checkHubRunning = running(HUB_UNIT);

    const checkHubBuilt = Option.match(checkout, {
      onNone: () => Effect.succeed(false),
      onSome: (dir) =>
        Effect.map(
          Effect.all([read(hubStamp(dir)), sourceTree(dir, HUB_DIR)]),
          ([stamp, tree]) =>
            Option.isSome(stamp) &&
            (Option.isNone(tree) || stamp.value.trim() === tree.value)
        ),
    });

    const hub = config.hub
      ? {
          running: yield* checkHubRunning,
          built: yield* checkHubBuilt,
          checkout,
        }
      : { running: false, built: false, checkout };

    const lingering = yield* linger;

    const spoke = {
      running: config.spoke ? yield* running(SPOKE_UNIT) : false,
    };

    const workspace = carried
      ? Option.some({ running: yield* agentRunning(supervisor, ctx, files) })
      : Option.none<{ running: boolean }>();

    const tunnel = config.tunnel
      ? {
          running: yield* running(TUNNEL_UNIT),
          cloudflared: yield* exists(cloudflaredPath(ctx.home)),
        }
      : { running: false, cloudflared: false };

    const agents = { present: yield* presentAgents(config.data) };

    const board = yield* planBoard(
      config.apps.ids,
      scopeOf(supervisor),
      config.data
    );

    return {
      revision,
      board,
      live,
      sudo,
      files,
      git,
      supervisor,
      runner,
      serve,
      strays,
      backup,
      hub,
      spoke,
      workspace,
      tunnel,
      agents,
      restartOwed: owed.has(OWED_T3),
      baseDirMoved: was.baseDir !== config.baseDir,
      listsMoved: was.listsMoved,
      links: was.links,
      t3: { installed, latest, waits: false },
      linger: lingering,
    } satisfies Facts;
  });

const HUB_DIR = "apps/hub";

const hubStamp = (checkout: string) =>
  path.join(checkout, HUB_DIR, "out", ".built");

const sourceTree = (checkout: string, dir: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    const tree = yield* host.run([
      "git",
      "-C",
      checkout,
      "rev-parse",
      `HEAD:${dir}`,
    ]);

    return tree.code === 0
      ? Option.some(tree.stdout.trim())
      : Option.none<string>();
  });

const describe = (change: Change) =>
  Change.$match(change, {
    Write: ({ path: file }) => `wrote ${file}`,
    Git: ({ key, values }) =>
      `git config --global ${key} = ${values.map((v) => JSON.stringify(v)).join(", ")}`,
    Link: ({ path: file, target }) =>
      file === target
        ? `made ${file} a folder again`
        : `linked ${file} -> ${target}`,
    InstallT3: ({ from, to }) =>
      `t3 ${Option.getOrElse(from, () => "none")} -> ${to}`,
    InstallAgent: ({ id }) =>
      `installed ${agentName(id)}. Log in once: ${loginHint(id)}`,
    Linger: () => "enabled lingering, so the user unit starts at boot",
    InstallTools: ({ packages }) =>
      `installed ${packages.join(" and ")} with apt`,
    EnableTimer: () => `enabled ${BACKUP_TIMER}, daily at 03:30 Asia/Bangkok`,
    Start: ({ why }) => `started T3 Code, because ${why}`,
    Reload: ({ unit }) =>
      `reloaded ${unit}. T3 Code goes on running, and starts from the new unit next time`,
    RemoveServe: () => `removed ${UNIT}, because T3 Code runs as ${T3_UNIT}`,
    BuildHub: () => "built the hub page",
    EnableHub: ({ address }) => `enabled ${HUB_UNIT} on ${address}`,
    RemoveHub: () => `removed ${HUB_UNIT}, because --hub is off`,
    EnableSpoke: ({ address }) => `enabled ${SPOKE_UNIT} on ${address}`,
    EnableWorkspace: () =>
      `enabled ${WORKSPACE_UNIT}, the workspace agent devboxd relays to`,
    RemoveSpoke: () => `removed ${SPOKE_UNIT}, because --spoke is off`,
    Restart: ({ unit, why }) => `restarted ${unit}, because ${why}`,
    InstallCloudflared: ({ path: file }) =>
      `installed cloudflared at ${file} with mise`,
    EnableTunnel: () => `enabled ${TUNNEL_UNIT}`,
    RemoveTunnel: ({ why }) => `removed ${TUNNEL_UNIT}, because ${why}`,
    LeaveScope: ({ unit, scope, now }) =>
      `removed the ${scope} unit ${unit}, because ${now} now`,
    UninstallT3Service: ({ dropIn }) =>
      `removed ${T3_UNIT} with \`t3 service uninstall\`, and its drop-in ${dropIn}, because devbox runs T3 Code now`,
    RemoveDropIn: ({ path: file }) =>
      `removed ${file}, because ${T3_UNIT} is not here`,
    RemoveT3: ({ stop, serve, t3Service, version }) =>
      `removed T3 Code, because t3 is not one of --apps here. That ended every agent session on this machine: ${[
        ...(stop.length > 0 ? ["stopped `devbox serve`"] : []),
        ...Option.match(serve, {
          onNone: () => [],
          onSome: () => [`removed ${UNIT}`],
        }),
        ...Option.match(t3Service, {
          onNone: () => [],
          onSome: () => [`removed ${T3_UNIT} with \`t3 service uninstall\``],
        }),
        ...Option.match(version, {
          onNone: () => [],
          onSome: (v) => [`uninstalled t3 ${v}`],
        }),
      ].join(", ")}`,
  });

const fsFailed = (error: { readonly message: string }) =>
  new UpFailed({ message: error.message });

const STARTS: Partial<Record<Change["_tag"], string>> = {
  Start: OWED_T3,
  RemoveT3: OWED_T3,
  EnableHub: HUB_UNIT,
  EnableSpoke: SPOKE_UNIT,
  EnableTunnel: TUNNEL_UNIT,
  EnableTimer: BACKUP_TIMER,
};

const startedBy = (change: Change) =>
  Option.fromUndefinedOr(
    Change.$is("Restart")(change) ? change.unit : STARTS[change._tag]
  );

const RUNS = new Set(["active", "activating", "deactivating", "reloading"]);

const apply = (
  change: Change,
  config: MachineConfig,
  ctx: Context,
  supervisor: Supervisor,
  runner: T3Runner,
  npm: string,
  ranFrom: { readonly data: string; readonly baseDir: string }
) =>
  Effect.gen(function* () {
    const host = yield* Host;
    const fs = yield* FileSystem.FileSystem;
    const out = yield* Output;

    const must = (
      argv: readonly string[],
      options?: { stdin?: string; env?: Record<string, string> }
    ) =>
      Effect.flatMap(host.run(argv, options), (r) =>
        r.code === 0
          ? Effect.succeed(r)
          : Effect.fail(
              new UpFailed({
                message: `${argv.join(" ")} exited with ${r.code}`,
                hint: r.stderr.trim() || undefined,
              })
            )
      );

    const enable = (unit: string) =>
      Supervisor.$match(supervisor, {
        Systemd: ({ scope }) =>
          Effect.all(
            [
              must(systemctl(scope, ["daemon-reload"])),
              must(systemctl(scope, ["enable", unit])),
              must(systemctl(scope, ["restart", unit])),
            ],
            { discard: true }
          ),
        Detached: () => Effect.void,
      });

    const removeIn = (
      scope: "system" | "user",
      unit: string,
      file: string,
      privileged: boolean
    ) =>
      Effect.gen(function* () {
        const argv = systemctl(scope, ["disable", "--now", unit]);
        const ran = yield* host.run(argv);

        if (ran.code !== 0) {
          const now = yield* host.run(systemctl(scope, ["is-active", unit]));
          const boot = yield* host.run(systemctl(scope, ["is-enabled", unit]));
          const runs = RUNS.has(now.stdout.trim());

          if (runs || boot.stdout.trim() === "enabled") {
            return yield* new UpFailed({
              message: `${argv.join(" ")} exited with ${ran.code}, and ${unit} still ${runs ? "runs" : "starts at boot"}`,
              hint: ran.stderr.trim() || undefined,
            });
          }
        }

        yield* privileged
          ? must(["sudo", "-n", "rm", "-f", file])
          : fs.remove(file).pipe(Effect.ignore);
        yield* Supervisor.$is("Detached")(supervisor)
          ? host.run(systemctl(scope, ["daemon-reload"]))
          : must(systemctl(scope, ["daemon-reload"]));
      });

    const remove = (unit: string, file: string, privileged: boolean) =>
      Supervisor.$match(supervisor, {
        Systemd: ({ scope }) => removeIn(scope, unit, file, privileged),
        Detached: () => Effect.void,
      });

    const env = processEnv(config.data);
    const t3Env = { ...env, T3CODE_HOME: config.baseDir };

    const uninstallT3Service = (dropIn: string, refused: string) =>
      Effect.gen(function* () {
        const { t3 } = pathsOf(ranFrom.data);

        const isThere = yield* exists(t3);

        const uninstalled = yield* must(
          [
            isThere ? t3 : pathsOf(config.data).t3,
            "service",
            "uninstall",
            "--base-dir",
            ranFrom.baseDir,
          ],
          { env: { ...t3Env, T3CODE_HOME: ranFrom.baseDir } }
        );

        const stays = yield* fs
          .exists(unitPath("user", ctx, T3_UNIT))
          .pipe(Effect.orElseSucceed(() => true));

        if (stays) {
          const said = [uninstalled.stdout, uninstalled.stderr].flatMap(
            (text) => (text.trim() === "" ? [] : [`t3 said: ${text.trim()}`])
          );

          return yield* new UpFailed({
            message: `T3 Code's own service ${T3_UNIT} is still installed after \`t3 service uninstall\`${refused}`,
            hint: [
              ...said,
              "Run `t3 service uninstall --base-dir` with the base dir that service serves, then devbox up again",
            ].join(" "),
          });
        }

        yield* fs.remove(dropIn).pipe(Effect.ignore);
        yield* must(systemctl("user", ["daemon-reload"]));
      });

    yield* Change.$match(change, {
      Write: ({ path: file, content, privileged, mode }) =>
        privileged
          ? must(["sudo", "-n", "tee", file], { stdin: content })
          : writeWhole(file, content, mode).pipe(Effect.mapError(fsFailed)),
      Git: ({ key, values }) =>
        Effect.andThen(
          host.run(["git", "config", "--global", "--unset-all", key]),
          Effect.forEach(
            values,
            (value) => must(["git", "config", "--global", "--add", key, value]),
            {
              discard: true,
            }
          )
        ),
      Link: (link) =>
        placeLink(link).pipe(
          Effect.catchTag("PlatformError", (error) =>
            Effect.fail(fsFailed(error))
          )
        ),
      InstallT3: ({ to }) =>
        must(
          [
            npm,
            "install",
            "-g",
            "--prefix",
            pathsOf(config.data).prefix,
            `t3@${to}`,
          ],
          { env }
        ),
      InstallAgent: ({ id }) =>
        installAgent(id, config.data, npm).pipe(
          Effect.flatMap((ran) =>
            Effect.flatMap(exists(agentBin(config.data, id)), (installed) =>
              installed
                ? Effect.void
                : Effect.fail(
                    new AgentInstallFailed({
                      id,
                      code: ran.code,
                      detail: ran.stderr.trim().split("\n").at(-1) ?? "",
                    })
                  )
            )
          )
        ),
      Linger: () =>
        host
          .run(["loginctl", "enable-linger", ctx.user])
          .pipe(
            Effect.flatMap((r) =>
              r.code === 0
                ? Effect.void
                : out.warn(
                    "loginctl enable-linger failed; T3 starts when you log in"
                  )
            )
          ),
      InstallTools: ({ packages }) =>
        Effect.forEach(aptInstall(packages), (argv) => must(argv), {
          discard: true,
        }),
      EnableTimer: () => enable(BACKUP_TIMER),
      Start: ({ stop }) =>
        Effect.andThen(
          Effect.forEach(stop, host.stop, { discard: true }),
          T3Runner.$match(runner, {
            Devbox: () =>
              Supervisor.$match(supervisor, {
                Systemd: () => enable(UNIT),
                Detached: () =>
                  host.spawnDetached([...ctx.self, ...serveArgs(config)], {
                    env: {},
                    log: `${pathsOf(config.data).logs}/serve.log`,
                  }),
              }),
            T3Service: () =>
              Effect.all(
                [
                  must(
                    [
                      pathsOf(config.data).t3,
                      "service",
                      "install",
                      "--base-dir",
                      config.baseDir,
                    ],
                    { env: t3Env }
                  ),
                  must(systemctl("user", ["daemon-reload"])),
                  must(systemctl("user", ["restart", T3_UNIT])),
                ],
                { discard: true }
              ),
            Off: () => Effect.void,
          })
        ),
      Reload: () =>
        Option.match(scopeOf(supervisor), {
          onNone: () => Effect.void,
          onSome: (scope) => must(systemctl(scope, ["daemon-reload"])),
        }),
      RemoveServe: ({ path: file }) => remove(UNIT, file, false),
      EnableHub: () => enable(HUB_UNIT),
      RemoveHub: ({ path: file, privileged }) =>
        remove(HUB_UNIT, file, privileged),
      EnableSpoke: () => enable(SPOKE_UNIT),
      EnableWorkspace: () => enable(WORKSPACE_UNIT),
      RemoveSpoke: ({ path: file, privileged }) =>
        remove(SPOKE_UNIT, file, privileged),
      Restart: ({ unit }) => enable(unit),
      InstallCloudflared: ({ path: file }) =>
        Effect.gen(function* () {
          if (!(yield* ensureMise(config.data, env))) {
            return yield* new UpFailed({
              message: "cannot download mise to install cloudflared",
            });
          }

          const { mise } = pathsOf(config.data);
          const { file: miseFile } = yield* miseGlobalConfig(ctx.home);
          yield* must(
            [mise, "use", "--path", miseFile, "--yes", "cloudflared"],
            { env }
          );
          const which = yield* must([mise, "which", "cloudflared"], { env });
          yield* fs.makeDirectory(path.dirname(file), { recursive: true });
          yield* fs.remove(file, { force: true });
          yield* fs.symlink(which.stdout.trim(), file);
        }).pipe(
          Effect.catchTag("PlatformError", (error) =>
            Effect.fail(fsFailed(error))
          )
        ),
      EnableTunnel: () => enable(TUNNEL_UNIT),
      RemoveTunnel: ({ path: file, privileged }) =>
        remove(TUNNEL_UNIT, file, privileged),
      LeaveScope: ({ unit, scope, path: file }) =>
        removeIn(scope, unit, file, scope === "system"),
      UninstallT3Service: ({ dropIn }) =>
        uninstallT3Service(
          dropIn,
          `, and devbox will not start ${UNIT} beside it, because that would run a second T3 Code`
        ),
      RemoveDropIn: ({ path: file }) =>
        Effect.andThen(
          fs.remove(file).pipe(Effect.mapError(fsFailed)),
          host.run(systemctl("user", ["daemon-reload"]))
        ),
      RemoveT3: ({ stop, serve, t3Service, version }) =>
        Effect.gen(function* () {
          yield* Effect.forEach(stop, host.stop, { discard: true });

          if (Option.isSome(serve)) {
            yield* remove(UNIT, serve.value.path, serve.value.privileged);
          }

          if (Option.isSome(t3Service)) {
            yield* uninstallT3Service(t3Service.value, "");
          }

          if (Option.isSome(version)) {
            yield* must(
              [npm, "rm", "-g", "--prefix", pathsOf(config.data).prefix, "t3"],
              { env }
            );
          }
        }),
      BuildHub: ({ checkout }) =>
        Effect.gen(function* () {
          const cwd = path.join(checkout, HUB_DIR);
          const bun = ctx.self[0] ?? "bun";

          for (const { argv, at } of [
            {
              argv: [bun, "install", "--frozen-lockfile", "--filter", "hub"],
              at: checkout,
            },
            { argv: [bun, "run", "build"], at: cwd },
          ]) {
            const ran = yield* host.run(argv, { cwd: at, inherit: true });

            if (ran.code !== 0) {
              return yield* new UpFailed({
                message: `the hub page did not build: ${argv.slice(1).join(" ")} exited with ${ran.code}`,
                hint: `the hub still serves /api/machines. Run \`bun run build\` in ${cwd} to see why`,
              });
            }
          }

          const tree = yield* sourceTree(checkout, HUB_DIR);
          yield* fs
            .writeFileString(
              hubStamp(checkout),
              `${Option.getOrElse(tree, () => "unknown")}\n`
            )
            .pipe(Effect.ignore);
        }),
    });
    yield* Effect.forEach(
      Option.toArray(startedBy(change)),
      (name) => settle(ctx.home, name),
      { discard: true }
    );
    yield* out.check(true, describe(change));
  });

const oweChanges = (
  home: string,
  config: MachineConfig,
  changes: readonly Change[],
  facts: Facts
) =>
  Effect.gen(function* () {
    const before = yield* readOwed(home);
    const others = new Set([...Object.values(OWED_APPS), OWED_DEPENDENCIES]);

    const starts = changes.flatMap((change) =>
      Option.toArray(startedBy(change))
    );

    const setup =
      config.setup &&
      T3Runner.$is("T3Service")(facts.runner) &&
      (starts.includes(OWED_T3) || before.has(OWED_SETUP));

    const kept = [...before].filter((name) => others.has(name));

    yield* writeOwed(
      home,
      new Set([...kept, ...starts, ...(setup ? [OWED_SETUP] : [])])
    );

    return {
      setup,
      changes: setup && !starts.includes(OWED_T3) ? 1 : 0,
    };
  }).pipe(Effect.mapError(fsFailed));

const setUp = (config: MachineConfig, home: string) =>
  Effect.gen(function* () {
    const placed = yield* whileSettingUp(config.data, postStart(config, home));

    if (placed) {
      yield* settle(home, OWED_SETUP);
    }
  });

const keptBaseDir = (baseDir: string) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (yield* exists(baseDir)) {
      yield* out.note(
        `kept T3 Code's threads and settings in ${baseDir}. \`rm -rf ${shellQuote(baseDir)}\` deletes them`
      );
    }
  });

const npmIsMise = (data: string) =>
  Effect.gen(function* () {
    const host = yield* Host;

    return !(yield* host.which("npm", { outside: miseDataDir(data) }));
  });

const nodeNeeds = (miseNpm: boolean, apps: readonly AppId[]) => {
  const why = [
    ...(miseNpm ? ["devbox installs T3 Code and the agents with its npm"] : []),
    ...(apps.includes("board") ? ["Board runs on it"] : []),
    ...(apps.includes("agent-browser")
      ? ["agent-browser came from its npm"]
      : []),
  ];

  return new Map<ToolId, string>(
    why.length === 0 ? [] : [["node", why.join(", and ")]]
  );
};

const chosen = (choice: { ids: readonly string[]; from: string }) =>
  `${choice.ids.join(", ") || "none"} (${choice.from})`;

const KEPT_T3: Record<KeptT3, string> = {
  "before-apps":
    "T3 Code is one of --apps now. It was here before it was a choice",
  default:
    "devbox sets up no app unless --apps names it now. This machine got T3 Code when it was the default",
};

const noteKeptSkills = (skills: SkillChoice) =>
  Effect.flatMap(Output, (out) =>
    skills.from === "kept"
      ? out.note(
          "Agent skills are a choice now, --skills. devbox put every one on this machine before that, so this run kept them and saved them in the skills. A later devbox up whose --skills leaves one out removes it"
        )
      : Effect.void
  );

type Picked = Effect.Success<ReturnType<typeof chooseLists>>;

type Lists = Omit<Picked, "skills"> & { readonly skills: SkillChoice };

const installs = (changes: readonly Change[], id: AgentId) =>
  changes.some(
    (change) => Change.$is("InstallAgent")(change) && change.id === id
  );

const noteKeptLists = (
  { agents, agentsThere, tools }: Lists,
  changes: readonly Change[]
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const kept = [
      ...(agents.from === "kept" ? agents.ids : []).map((id) => ({
        id,
        list: "agents",
        name: agentName(id),
        gone: !agentsThere.includes(id) && installs(changes, id),
      })),
      ...(tools.from === "kept" ? tools.ids : []).map((id) => ({
        id,
        list: "tools",
        name: toolName(id),
        gone: false,
      })),
    ];

    const lists = [...new Set(kept.map(({ list }) => list))].join(" or ");
    const gone = kept.flatMap((one) => (one.gone ? [one.name] : []));
    const example = kept.find((one) => one.gone) ?? kept[0];

    const again =
      gone.length === 0
        ? ""
        : ` ${inWords(gone)} ${gone.length === 1 ? "was not there, and this run installs it" : "were not there, and this run installs them"} again.`;

    if (example !== undefined) {
      yield* out.note(
        `devbox installs only the agents and tools you name now. This machine had no saved list of ${lists} to go by, so this run kept ${inWords(kept.map(({ name }) => name))} and saved that.${again} \`devbox up --remove ${example.id}\` takes ${example.name} off`
      );
    }
  });

const lastListSaved = (data: string, changes: readonly Change[]) => {
  const { agents, tools } = pathsOf(data);

  return changes.findLast(
    (change) =>
      Change.$is("Write")(change) && [agents, tools].includes(change.path)
  );
};

const noteNoneNamed = ({ agents, tools }: Lists, dataFlag: string) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const none = [
      { ...AGENT_REGISTRY, ...agents },
      { ...TOOL_REGISTRY, ...tools },
    ].filter(
      ({ from, ids }) =>
        ids.length === 0 && (from === "default" || from === "kept")
    );

    const up = (value: (one: (typeof none)[number]) => string) => {
      const flags = none.map((one) => `--${one.noun}s ${value(one)}`);

      return `\`devbox up${dataFlag} ${flags.join(" ")}\``;
    };

    if (none.length > 0) {
      yield* out.note(
        `installs no ${none.map(({ noun }) => noun).join(" and no ")}, since nobody named one. Add some with ${up(({ example }) => example)}, or pick them on a terminal with ${up(() => "pick")}`
      );
    }
  });

const warnWithoutAgents = ({ agents, apps }: Lists, data: string) =>
  Effect.gen(function* () {
    const waiting = apps.ids.filter((id) => NEED_AN_AGENT.includes(id));

    if (agents.ids.length > 0 || waiting.length === 0) {
      return;
    }

    const present = yield* presentAgents(data);

    if (![...present.values()].includes(true)) {
      const out = yield* Output;

      yield* out.warn(
        `${inWords(waiting.map(appName))} ${waiting.length === 1 ? "needs" : "need"} a coding agent, and this machine has none. \`devbox up --agents ${AGENT_REGISTRY.example}\` installs some, and so does the hub's page`
      );
    }
  });

const ASKS_OF_ROOT_ALONE = "root";

const pickingOnlyWhenTyped = <A, E, R>(
  lists: Effect.Effect<A, E, R | Output>,
  setUpBefore: boolean
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    const asks = yield* Config.option(Config.String("DEVBOX_ASK")).pipe(
      Effect.orElseSucceed(() => Option.none<string>())
    );

    return yield* !setUpBefore && Option.contains(asks, ASKS_OF_ROOT_ALONE)
      ? Effect.provideService(lists, Output, {
          ...out,
          pick: () => Effect.fail(new NotATerminal()),
        })
      : lists;
  });

const keepTheAgent = (
  carried: boolean,
  asked: MachineConfig,
  join: Option.Option<string>
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (!carried) {
      return;
    }

    const { home } = yield* Locations;

    const dataDirs = new Set([
      asked.data,
      ...Option.toArray(yield* lastSetUp(home)).map(({ data }) => data),
    ]);

    const going = yield* Effect.forEach([...dataDirs], (data) =>
      anotherRunning(runsDir(data))
    );

    if (going.includes(true)) {
      return yield* new UpFailed({
        message:
          "devboxd carries this machine, and a run the spoke or the workspace agent started is still going",
        hint: "run devbox up again when the run ends",
      });
    }

    if (asked.spoke && Option.isNone(join)) {
      yield* out.note(
        "devboxd carries this machine, so devbox up leaves out --spoke, --trust and --hub-url, and records its flags without them"
      );
    }
  });

const recordBeforeInstalling = (
  config: MachineConfig,
  from: string,
  before: {
    readonly agents: readonly AgentId[];
    readonly tools: ToolIds;
    readonly skills: SkillRefs;
  }
) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const moves = from !== config.data;

    yield* recordChosenAgents(config.data, {
      chosen: config.agents.ids,
      before: moves ? [] : before.agents,
    });

    if (moves) {
      yield* fs.remove(skillsAddedFile(config.data), { force: true });
    }

    if (!config.setup) {
      return;
    }

    if (moves) {
      yield* bringInstalled(TOOL_REGISTRY, from, config.data);
      yield* recordChosenSkills(from, {
        chosen: config.skills.refs,
        before: before.skills,
      });
    }

    yield* recordChosen(TOOL_REGISTRY, config.data, {
      chosen: config.tools.ids,
      before: before.tools,
    });

    yield* recordChosenSkills(
      config.data,
      { chosen: config.skills.refs, before: before.skills },
      from
    );
  });

const mustHoldTokenOf = (hub: string, home: string) =>
  Effect.gen(function* () {
    const file = hubJoinFile(home);

    const reportedThere = Option.match(yield* lastSetUp(home), {
      onNone: () => true,
      onSome: ({ up: flags }) =>
        flags.some((_, i) => {
          const reported = flagValue(flags, "--hub-url", i);

          return reported !== undefined && sameOrigin(reported.value, hub);
        }),
    });

    if (Option.isNone(yield* tokenFor(hub, file, reportedThere))) {
      return yield* new UpFailed({
        message: Option.isNone(yield* readToken(file))
          ? `--hub-url needs this machine's join token in ${file}, and there is none`
          : `--hub-url needs a join token from the hub at ${hub}, and nothing says the one in ${file} is`,
        hint: "make a code on the hub's page and give it in DEVBOX_JOIN",
      });
    }
  });

const joinOrBeJoined = (
  hub: string,
  code: Option.Option<string>,
  home: string
) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (Option.isNone(code)) {
      return yield* mustHoldTokenOf(hub, home);
    }

    const joined = yield* joinHub(hub, code.value, hubJoinFile(home));

    yield* Option.match(joined, {
      onNone: () => out.log(`this code already joined the hub at ${hub}`),
      onSome: (name) => out.check(true, `joined the hub at ${hub} as ${name}`),
    });
  });

const noteChoices = (lists: Lists, kept: readonly string[], dataFlag: string) =>
  Effect.gen(function* () {
    const { apps, skills } = lists;
    const out = yield* Output;

    if (kept.length > 0) {
      yield* out.note(
        `kept from the last devbox up: ${kept.join(" ")}. Name a flag to change it`
      );
    }

    yield* noteNoneNamed(lists, dataFlag);

    if (apps.keptT3 !== null) {
      yield* out.note(
        `${KEPT_T3[apps.keptT3]}, so this run kept it and saved it in the apps. \`devbox up --remove t3\` takes it off`
      );
    }

    yield* noteKeptSkills(skills);
  });

const listsDir = (
  was: Option.Option<{ readonly data: string }>,
  data: string
) =>
  Effect.gen(function* () {
    if (Option.isNone(was)) {
      return data;
    }

    const isThere = yield* exists(was.value.data);

    return isThere ? was.value.data : data;
  });

const noteLeft = (
  left: string,
  config: MachineConfig,
  home: string,
  self: readonly string[]
) =>
  Effect.gen(function* () {
    if (left === config.data) {
      return;
    }

    const out = yield* Output;
    const root = AbsolutePath.make(left);

    const behind = yield* Effect.filter(
      [".t3", ".claude"].map((name) => path.join(left, name)),
      (dir) => (dir === config.baseDir ? Effect.succeed(false) : exists(dir))
    );

    const used =
      left === home
        ? []
        : [config.baseDir, config.workspace, ...self].filter((file) =>
            isUnderRoot(file, root)
          );

    yield* out.note(
      [
        `${left} stays as it is`,
        ...(behind.length > 0
          ? [`did not come along: ${behind.join(", ")}`]
          : []),
        ...(used.length > 0 ? [`still in use: ${used.join(", ")}`] : []),
      ].join(". ")
    );
  });

const noteStopYourself = (supervisor: Supervisor, ended: readonly string[]) =>
  Effect.gen(function* () {
    const out = yield* Output;

    if (Supervisor.$is("Detached")(supervisor) && ended.length > 0) {
      yield* out.note(
        `no systemd here, so stop the ${ended.join(" and the ")} you started yourself`
      );
    }
  });

const noteStillAnswering = (
  given: AskedFlags,
  config: MachineConfig,
  carried: boolean
) =>
  Effect.gen(function* () {
    const out = yield* Output;
    const leaves = Option.exists(given.hubUrl, Option.isNone);

    const goes = [given.spoke, given.root].some(Option.contains(false));

    if (carried && (leaves || goes)) {
      yield* out.note(
        "devboxd carries this machine and goes on answering its hub. `sudo devboxd uninstall` takes it off"
      );
    } else if (leaves && config.spoke) {
      yield* out.note(
        `devbox spoke still answers on port ${SPOKE_PORT}${config.trust.length > 0 ? ", and the hubs whose keys it trusts can still change this machine" : ""}. \`--no-spoke\` removes it`
      );
    }
  });

const thisRun = (given: AskedFlags, home: string) =>
  Effect.gen(function* () {
    const { hostname } = yield* Host;
    const carried = yield* carriesThisUser;
    const byHub = yield* isHubsRun(home);
    const recorded = yield* lastSetUp(home);
    const last = byHub ? Option.none() : recorded;
    const usual = { home, hostname };
    const since = sinceLastRun(yield* namedAsBefore(given, last), last, usual);

    const before = carried
      ? yield* askedOfRoot(home, given.join)
      : Option.none();

    return {
      ...since,
      before,
      byHub,
      carried,
      flags: forTheSameHub(since.flags, before),
      up: Option.match(recorded, {
        onNone: () => [],
        onSome: ({ up: flags }) => flags,
      }),
    };
  });

const reportToHub = (
  run: Effect.Success<ReturnType<typeof thisRun>>,
  given: AskedFlags,
  asked: MachineConfig,
  home: string
) =>
  Effect.gen(function* () {
    const reporting = yield* howToReport({ ...run, asked, given, home });

    if (reporting.kind === "root") {
      yield* installDevboxd(reporting, home);
    } else if (reporting.kind === "user" && Option.isSome(asked.hubUrl)) {
      yield* joinOrBeJoined(asked.hubUrl.value, given.join, home);
    }

    return reporting;
  });

export const up = Command.make("up", upFlags, (given) =>
  Effect.gen(function* () {
    const { home } = yield* Locations;
    const host = yield* Host;
    const out = yield* Output;
    const run = yield* thisRun(given, home);
    const { byHub, carried, ended, flags, kept, was } = run;
    const served = yield* serveConfig(flags, home);

    const setUpBefore = yield* exists(machineFile(home));

    const listsIn = yield* listsDir(was, served.data);
    const agentsSeen = yield* agentsIn(served.data);

    yield* settleAside(home, listsIn, true);

    const picked = yield* pickingOnlyWhenTyped(
      chooseLists(flags, given.remove, { home, data: listsIn }),
      setUpBefore
    );

    const { agents, agentsDropped, apps, had, savedApps, tools } = picked;

    const skills = yield* withoutTaken(
      served,
      home,
      skillsAgentsOf(agents.ids),
      picked.skills,
      had.skills
    );

    const lists = { ...picked, skills };

    const asked = yield* machineConfig(
      flags,
      home,
      host.hostname,
      agents,
      apps,
      tools,
      skills
    );

    const toolsReady = yield* toolsOnDisk(served.data, home);

    const ctx: Context = {
      home,
      etc: host.etc,
      user: host.user,
      self: host.self,
      settings: settingsFor(asked.data),
    };

    yield* out.line(
      `${out.paint("bold", "devbox")} ${out.paint("dim", packageJson.version)}`
    );
    yield* out.pairs([
      ["name", asked.name],
      ["data", asked.data],
      ["port", String(asked.port)],
      ["host", asked.host],
      ["public url", Option.getOrElse(asked.publicUrl, () => "none")],
      ["base dir", asked.baseDir],
      ["workspace", asked.workspace],
      ["channel", asked.channel],
      ["agents", chosen(agents)],
      ["apps", chosen(apps)],
      ["tools", chosen(tools)],
      ["skills", chosen({ ...skills, ids: skills.refs.map(refText) })],
    ]);

    yield* noteChoices(
      lists,
      kept,
      asked.data === home ? "" : ` --data ${asked.data}`
    );

    yield* keepTheAgent(carried, asked, given.join);
    yield* noteStillAnswering(given, asked, carried);

    const ranFrom = Option.getOrElse(was, () => asked);

    const links = yield* linksToPlace(home, asked.data, ranFrom.data).pipe(
      Effect.catchTag("PlatformError", (error) => Effect.fail(fsFailed(error)))
    );

    if (!byHub) {
      yield* mayTakeOff(lists.losses);
    }

    const token = tunnelTokenFile(home);

    if (asked.tunnel && apps.ids.includes("t3") && !(yield* exists(token))) {
      return yield* new UpFailed({
        message: `--tunnel needs the tunnel's token in ${token}, and there is none`,
        hint: "the hub saves it when it publishes this machine. Without a hub, see Reach T3 without Tailscale in docs/remote-access.md",
      });
    }

    yield* checkNewTools(asked, tools.ids, had.tools);

    const reporting = yield* reportToHub(run, given, asked, home);
    const byDevboxd = reporting.kind !== "user";
    const config = byDevboxd ? withoutSpoke(asked) : asked;

    const appsHad = yield* recordChosenApps(
      { home, data: config.data },
      listsIn,
      { chosen: apps.ids, before: appsBefore(savedApps, flags.rex) }
    );

    yield* recordBeforeInstalling(config, listsIn, had);

    const npm = yield* resolveNpm(config, home);

    const facts = yield* gather(config, ctx, npm, byDevboxd, {
      links,
      baseDir: ranFrom.baseDir,
      listsMoved: listsIn !== config.data,
    });

    if (
      !T3Runner.$is("Off")(facts.runner) &&
      Option.isNone(facts.t3.installed) &&
      Option.isNone(facts.t3.latest)
    ) {
      return yield* new UpFailed({
        message: `cannot read t3@${config.channel} from npm, and T3 Code is not installed`,
        hint: "check that npm is on PATH and the registry answers",
      });
    }

    yield* out.log(
      `supervisor: ${T3Runner.$match(facts.runner, {
        Devbox: () =>
          Supervisor.$match(facts.supervisor, {
            Systemd: ({ scope }) => `systemd ${scope} unit ${UNIT}`,
            Detached: () => "detached process",
          }),
        T3Service: () =>
          `systemd user unit ${T3_UNIT}, T3's own, with ${dropInPath(ctx)}`,
        Off: () => "none, T3 Code is not one of --apps here",
      })}`
    );

    const { changes, skips } = yield* sparingSessions(
      config,
      ctx,
      facts,
      ranFrom.baseDir,
      {
        restart: Option.getOrElse(given.restart, () => byHub),
        remove: byHub || lists.t3Goes,
      }
    );

    yield* noteStopYourself(facts.supervisor, ended);

    for (const skip of skips) {
      yield* out.note(`skipped ${skip.what}: ${skip.why}`);
    }

    const appsLeft = yield* leaveApps(
      apps.ids,
      appsHad,
      { home, npm, data: listsIn },
      config.data
    );

    const owed = yield* oweChanges(home, config, changes, facts);
    const lastSaved = lastListSaved(config.data, changes);
    let t3Stuck = Option.none<AppFailed>();

    for (const change of changes) {
      const applied = apply(
        change,
        config,
        ctx,
        facts.supervisor,
        facts.runner,
        npm,
        ranFrom
      ).pipe(
        Effect.catchTag("AgentInstallFailed", (error) =>
          out.check(
            false,
            `${isAgentId(error.id) ? agentName(error.id) : error.id} did not install. The next devbox up tries again`,
            error.detail
          )
        )
      );

      if (Change.$is("RemoveT3")(change)) {
        t3Stuck = yield* applied.pipe(
          Effect.andThen(keptBaseDir(ranFrom.baseDir)),
          Effect.as(Option.none<AppFailed>()),
          Effect.catch((error) =>
            Effect.succeed(
              Option.some(
                new AppFailed({
                  id: "t3",
                  message: error.message,
                  hint: "hint" in error ? error.hint : undefined,
                })
              )
            )
          )
        );
      } else {
        yield* applied;
      }

      if (change === lastSaved) {
        yield* noteKeptLists(lists, changes);
      }
    }

    const t3Answers = (knock: string, hint: string) =>
      Effect.gen(function* () {
        const [elapsed, answers] = yield* Effect.timed(
          answering(knock, config.port, 600)
        );

        if (!answers) {
          return yield* new UpFailed({
            message: `T3 Code does not answer on port ${config.port}`,
            hint,
          });
        }

        const where = Option.getOrElse(
          config.publicUrl,
          () => `http://${probeHost(knock)}:${config.port}`
        );

        return Option.some({ elapsed, where });
      });

    const answered = yield* T3Runner.$match(facts.runner, {
      Devbox: () =>
        t3Answers(
          config.host,
          Supervisor.$match(facts.supervisor, {
            Systemd: ({ scope }) =>
              `see journalctl ${scope === "user" ? "--user " : ""}-u ${UNIT}`,
            Detached: () => `see ${pathsOf(config.data).logs}/serve.log`,
          })
        ),
      T3Service: () =>
        t3Answers(
          "127.0.0.1",
          `see ${path.join(config.baseDir, "userdata", "logs", "boot-service.log")} and \`systemctl --user status ${T3_UNIT}\``
        ),
      Off: () =>
        Effect.succeed(
          Option.none<{ elapsed: Duration.Duration; where: string }>()
        ),
    });

    const started = changes.some(Change.$is("Start"));

    const setUpNow = T3Runner.$match(facts.runner, {
      Devbox: () => false,
      T3Service: () => owed.setup,
      Off: () => true,
    });

    if (setUpNow && config.setup) {
      yield* setUp(config, home);
    }

    const setUpThisRun = started || setUpNow;

    const toolChanges = yield* installAddedTools(
      config,
      home,
      tools.ids,
      toolsReady,
      setUpThisRun
    );

    const toolRemovals = yield* removeDroppedTools(
      config,
      home,
      { chosen: tools.ids, before: had.tools },
      nodeNeeds(yield* npmIsMise(config.data), apps.ids),
      started
    );

    const skillRemovals = yield* removeDroppedSkills(
      config,
      home,
      skillsAgentsOf(agents.ids),
      {
        chosen: skills.refs,
        before: had.skills,
      },
      started
    );

    const skillChanges = yield* installAddedSkills(
      config,
      home,
      skillsAgentsOf(agents.ids),
      skills.refs,
      setUpThisRun
    );

    const skillLinks = yield* linkAddedSkills(
      config,
      home,
      agents.ids.includes("claude"),
      setUpThisRun
    );

    const agentRemovals = yield* removeDroppedAgents(config.data, npm, {
      chosen: agents.ids,
      dropped: agentsDropped,
      seen: agentsSeen,
    });

    const appChanges = yield* ensureApps(apps.ids, appsHad, {
      home,
      npm,
      t3Stuck,
      name: config.name,
      data: config.data,
      skillAgents: skillsAgentsOf(agents.ids),
      tools: tools.ids,
      setup: config.setup,
      board: facts.board,
    });

    const nothing =
      (reporting.kind === "root" ? 1 : 0) +
        changes.length +
        owed.changes +
        appsLeft +
        appChanges +
        toolChanges +
        toolRemovals +
        skillChanges +
        skillRemovals +
        skillLinks +
        agentRemovals ===
      0
        ? "No changes. "
        : "";

    yield* noteLeft(listsIn, config, home, host.self);

    yield* Option.match(answered, {
      onSome: ({ elapsed, where }) =>
        out.success(`${nothing}T3 Code answers on ${where}`, elapsed),
      onNone: () =>
        out.success(`${nothing}${config.name} is set up without T3 Code`),
    });

    yield* warnWithoutAgents(lists, config.data);
    yield* noteWithoutRoot(reporting, config.name);
  })
).pipe(
  Command.withDescription(
    "Set up this machine for T3 Code and keep it running. Safe to run again: it changes only what differs."
  )
);

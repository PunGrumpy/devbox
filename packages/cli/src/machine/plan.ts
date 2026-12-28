import path from "node:path";

import type { AgentId } from "@devbox/machine/agent-list.ts";
import { agentsJson, remembered } from "@devbox/machine/agents.ts";
import type { AgentIds } from "@devbox/machine/agents.ts";
import { appsJson, rememberedApps } from "@devbox/machine/apps.ts";
import { boardEnv } from "@devbox/machine/board.ts";
import type { BoardPlan } from "@devbox/machine/board.ts";
import {
  ALL_INTERFACES,
  machineFile,
  pathsOf,
  probeHost,
  serveArgs,
  upArgs,
} from "@devbox/machine/config.ts";
import type { MachineConfig } from "@devbox/machine/config.ts";
import { unitCommand } from "@devbox/machine/host.ts";
import {
  gitEntries,
  processEnv,
  profileScript,
  settingsFor,
  shellQuote,
  SYSTEM_PATH,
  systemdQuote,
  unitEnvironment,
  Setting,
} from "@devbox/machine/settings.ts";
import { rememberedSkills, skillsJson } from "@devbox/machine/skills.ts";
import { rememberedTools, toolsJson } from "@devbox/machine/tools.ts";
import { cloudflaredPath, TUNNEL_UNIT } from "@devbox/machine/tunnel.ts";
import {
  BACKUP_SERVICE,
  BACKUP_TIMER,
  HUB_UNIT,
  SPOKE_UNIT,
  T3_UNIT,
  UNIT,
  WORKSPACE_UNIT,
} from "@devbox/machine/unit-names.ts";
import { DEVBOX_UNITS, unitFilePath } from "@devbox/machine/unit-scope.ts";
import type { Scope } from "@devbox/machine/unit-scope.ts";
import { SPOKE_PORT } from "@devbox/machine/vitals.ts";
import {
  CLEAN_STOP,
  REVISION_LINE,
  workspaceStartedFile,
  workspaceUnitFile,
} from "@devbox/machine/workspace-unit.ts";
import { Data, Option, Schema } from "effect";

import { KEPT_IN_DATA } from "./home-links.ts";
import type { HomeLink } from "./home-links.ts";

export const HUB_PORT = 3780;

export { scopeInUse } from "@devbox/machine/unit-scope.ts";

export type { Installed } from "@devbox/machine/unit-scope.ts";

export const otherScope = (scope: Scope) =>
  scope === "system" ? "user" : "system";

export type Supervisor = Data.TaggedEnum<{
  Systemd: { readonly scope: Scope };
  Detached: {};
}>;

export const Supervisor = Data.taggedEnum<Supervisor>();

export const SCOPES = ["system", "user"] as const;

/**
 * What keeps T3 Code running. T3 Connect opens only under T3's own service launcher, so a systemd
 * user box without --public-url runs T3 as t3code.service. Everything else runs `devbox serve`,
 * which starts the proxy that --public-url needs. A machine whose apps leave out T3 Code runs none.
 */
export type T3Runner = Data.TaggedEnum<{
  Devbox: { readonly supervisor: Supervisor };
  /** `sandbox` is whether user namespaces work here, which Chrome's sandbox needs. */
  T3Service: { readonly sandbox: boolean };
  Off: {};
}>;

export const T3Runner = Data.taggedEnum<T3Runner>();

export type ServeState = Data.TaggedEnum<{
  Running: { readonly pids: readonly number[] };
  Stale: { readonly pids: readonly number[] };
  Stopped: {};
}>;

export const ServeState = Data.taggedEnum<ServeState>();

export interface Context {
  readonly home: string;
  readonly etc: string;
  readonly user: string;
  readonly self: readonly string[];
  readonly settings: readonly Setting[];
}

export type BackupFact = Data.TaggedEnum<{
  Off: { readonly why: string };
  On: {
    readonly missing: readonly string[];
    readonly apt: boolean;
    readonly timer: { readonly enabled: boolean; readonly active: boolean };
  };
}>;

export const BackupFact = Data.taggedEnum<BackupFact>();

export interface Facts {
  /**
   * The git tree of `packages` in the checkout this devbox runs from, or none where git cannot say.
   * The hub's unit and the spoke's carry it, so new code changes the unit and the unit restarts.
   * `devbox serve`'s unit carries none, because restarting it ends T3 Code and every agent session in it.
   */
  readonly revision: Option.Option<string>;
  readonly board: BoardPlan;
  readonly sudo: boolean;
  readonly files: ReadonlyMap<string, Option.Option<string>>;
  readonly git: ReadonlyMap<string, readonly string[]>;
  readonly links: ReadonlyMap<string, Option.Option<string>>;
  readonly dataIsHome: boolean;
  readonly ghLoginSaved: boolean;
  readonly gitConfigSaved: boolean;
  readonly t3: {
    readonly installed: Option.Option<string>;
    readonly latest: Option.Option<string>;
    /** Agent sessions are open, so a newer T3 Code waits rather than end them. */
    readonly waits: boolean;
  };
  /** Whether a T3 Code devbox can restart or take off runs now, whatever runs it. */
  readonly live: boolean;
  readonly supervisor: Supervisor;
  readonly runner: T3Runner;
  readonly serve: ServeState;
  /** A run before this one changed what T3 Code runs from and stopped before it restarted it. */
  readonly restartOwed: boolean;
  /** Detached `devbox serve` processes on a machine whose T3 Code a unit runs now, which would run beside it. */
  readonly strays: readonly number[];
  readonly linger: Option.Option<boolean>;
  readonly backup: BackupFact;
  readonly hub: {
    /** The unit is enabled and active. */
    readonly running: boolean;
    /** The page in this checkout was built from the `apps/hub` it holds now. */
    readonly built: boolean;
    /** The checkout that holds `apps/hub`. A compiled devbox has none. */
    readonly checkout: Option.Option<string>;
  };
  /** The spoke's unit is enabled and active. */
  readonly spoke: { readonly running: boolean };
  /**
   * On a machine devboxd carries for this user, the workspace agent's unit: whether it is enabled
   * and active, and runs the unit file on disk, as `workspace-started` records it. None on every
   * other machine.
   */
  readonly workspace: Option.Option<{ readonly running: boolean }>;
  readonly tunnel: {
    /** Its unit is enabled and active. */
    readonly running: boolean;
    /** `~/.local/bin/cloudflared` is there, and a link to it leads somewhere. */
    readonly cloudflared: boolean;
  };
  /**
   * T3 Code ran on another base dir until now, which T3's own unit names and devbox's part does not.
   * The machine's record names the old one until T3 Code has left it, so a run that stops halfway
   * leaves the next one what it needs to stop T3 Code there.
   */
  readonly baseDirMoved: boolean;
  /** The saved lists came from the `--data` this run leaves, so the new one gets them too. */
  readonly listsMoved: boolean;
  /** The `--data` of the last run, which is this one's unless the machine moves. */
  readonly dataWas: string;
  readonly agents: {
    readonly saved: Option.Option<AgentIds>;
    readonly present: ReadonlyMap<AgentId, boolean>;
  };
}

export type Change = Data.TaggedEnum<{
  Write: {
    readonly path: string;
    readonly content: string;
    readonly privileged: boolean;
    /** Applies only when the file is created. */
    readonly mode: Option.Option<number>;
  };
  Git: { readonly key: string; readonly values: readonly string[] };
  Link: HomeLink;
  InstallT3: { readonly from: Option.Option<string>; readonly to: string };
  InstallAgent: { readonly id: AgentId };
  Linger: {};
  InstallTools: { readonly packages: readonly string[] };
  EnableTimer: {};
  Start: { readonly why: string; readonly stop: readonly number[] };
  /** devbox.service changed only in how Bun starts, which is no reason to end the sessions in it. */
  Reload: { readonly unit: string };
  /** devbox.service from before T3 ran as t3code.service. It would hold T3's lock. */
  RemoveServe: { readonly path: string };
  BuildHub: { readonly checkout: string };
  EnableHub: { readonly address: string };
  RemoveHub: { readonly path: string; readonly privileged: boolean };
  EnableSpoke: { readonly address: string };
  /** A running unit of devbox's own whose file changed only in the code it runs. */
  Restart: { readonly unit: string; readonly why: string };
  RemoveSpoke: { readonly path: string; readonly privileged: boolean };
  /** The workspace agent's unit, on a machine devboxd carries for this user. */
  EnableWorkspace: {};
  InstallCloudflared: { readonly path: string };
  EnableTunnel: {};
  RemoveTunnel: {
    readonly path: string;
    readonly privileged: boolean;
    readonly why: string;
  };
  /**
   * A unit of devbox's own in the scope devbox no longer runs its units in, which would run beside
   * its namesake. It goes before T3 Code starts, because it holds the ports and the base dir.
   */
  LeaveScope: {
    readonly unit: string;
    readonly scope: Scope;
    readonly path: string;
    /** What runs instead, such as "devbox runs its units as user units". */
    readonly now: string;
  };
  /**
   * T3's own service, when devbox runs T3 Code as devbox.service. `t3 service uninstall` stops it
   * and removes the unit it wrote, and devbox removes only its drop-in.
   */
  UninstallT3Service: { readonly dropIn: string };
  /** devbox's drop-in for T3's own service, left by a run that stopped halfway, with no service there. */
  RemoveDropIn: { readonly path: string };
  /**
   * T3 Code, which the apps here no longer name: what keeps it running, then its package. Its base
   * dir, which holds the threads, stays.
   */
  RemoveT3: {
    /** `devbox serve` processes that run detached. */
    readonly stop: readonly number[];
    readonly serve: Option.Option<{
      readonly path: string;
      readonly privileged: boolean;
    }>;
    /** devbox's drop-in, when T3's own t3code.service is there to uninstall. */
    readonly t3Service: Option.Option<string>;
    readonly version: Option.Option<string>;
  };
}>;

export const Change = Data.taggedEnum<Change>();

export interface Skip {
  readonly what: string;
  readonly why: string;
}

export interface Plan {
  readonly changes: readonly Change[];
  readonly skips: readonly Skip[];
}

export const t3SettingsPath = (baseDir: string) =>
  path.join(baseDir, "userdata", "settings.json");

type LinkedEnvironments = Data.TaggedEnum<{
  On: {};
  Enable: { readonly content: string };
  NotAnObject: {};
}>;

const LinkedEnvironments = Data.taggedEnum<LinkedEnvironments>();

const SettingsObject = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

/**
 * T3 refuses `t3 environment link` unless this is true, and its settings.json has no other switch
 * for it than a Settings screen a headless box never opens.
 */
export const enableLinkedEnvironments = (current: Option.Option<string>) => {
  const settings = Schema.decodeUnknownOption(SettingsObject)(
    Option.getOrElse(current, () => "{}")
  );

  if (Option.isNone(settings)) {
    return LinkedEnvironments.NotAnObject();
  }

  if (settings.value.linkedEnvironmentsEnabled === true) {
    return LinkedEnvironments.On();
  }

  return LinkedEnvironments.Enable({
    content: `${JSON.stringify({ ...settings.value, linkedEnvironmentsEnabled: true }, null, 2)}\n`,
  });
};

export const machineInfoPath = (etc: string) => path.join(etc, "machine-info");

export const profilePath = (etc: string) =>
  path.join(etc, "profile.d", "devbox.sh");

export const unitPath = (scope: Scope, ctx: Context, unit = UNIT) =>
  unitFilePath(scope, unit, ctx);

/** devbox's part of t3code.service. T3 rewrites the unit on update and leaves this file alone. */
export const dropInPath = (ctx: Context) =>
  path.join(`${unitPath("user", ctx, T3_UNIT)}.d`, "devbox.conf");

/** T3 Code names the environment after PRETTY_HOSTNAME in /etc/machine-info before the hostname. */
export const withPrettyHostname = (current: string, name: string) =>
  [
    `PRETTY_HOSTNAME=${name}`,
    ...current
      .split("\n")
      .filter((line) => line !== "" && !line.startsWith("PRETTY_HOSTNAME=")),
  ]
    .map((line) => `${line}\n`)
    .join("");

const pathLine = (config: MachineConfig) => {
  const assignment = `PATH=${processEnv(settingsFor(config.data), SYSTEM_PATH).PATH}`;

  return `Environment=${systemdQuote(assignment)}`;
};

const revisionLines = (revision: Option.Option<string>) =>
  Option.match(revision, {
    onNone: () => [],
    onSome: (tree) => [`${REVISION_LINE}${tree}`],
  });

const revisionIn = (unit: string) =>
  Option.fromUndefinedOr(
    unit
      .split("\n")
      .find((line) => line.startsWith(REVISION_LINE))
      ?.slice(REVISION_LINE.length)
  );

export const unitFile = (
  scope: "system" | "user",
  config: MachineConfig,
  ctx: Context,
  appEnv: Readonly<Record<string, string>>,
  command = unitCommand(ctx.self)
) =>
  [
    "[Unit]",
    "Description=T3 Code, kept running by devbox",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    ...(scope === "system" ? [`User=${ctx.user}`] : []),
    pathLine(config),
    ...unitEnvironment(appEnv),
    `ExecStart=${[...command, ...serveArgs(config)].map(systemdQuote).join(" ")}`,
    CLEAN_STOP,
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    `WantedBy=${scope === "system" ? "multi-user.target" : "default.target"}`,
    "",
  ].join("\n");

/**
 * How T3's browser, and agent-browser in the agents T3 starts, run Chrome. Chrome's sandbox needs
 * unprivileged user namespaces, so where `unshare -Ur true` fails both run it with --no-sandbox.
 */
export const browserSandboxEnv = (sandbox: boolean) =>
  sandbox
    ? { T3CODE_SERVER_BROWSER_SANDBOX: "1" }
    : {
        T3CODE_SERVER_BROWSER_SANDBOX: "0",
        AGENT_BROWSER_ARGS: "--no-sandbox",
      };

/**
 * What `devbox serve` gives `t3 serve`, for T3's own unit. There is no T3CODE_HOST: T3 Connect
 * refuses a link whose origin is a named address (CloudLinkOriginInvalidError), so where T3
 * listens stays the choice `t3 up` keeps in service.env.
 */
export const dropInFile = (
  config: MachineConfig,
  sandbox: boolean,
  appEnv: Readonly<Record<string, string>>
) =>
  [
    "[Service]",
    pathLine(config),
    "Environment=SHELL=/bin/bash",
    ...Object.entries(browserSandboxEnv(sandbox)).map(
      ([key, value]) => `Environment=${key}=${value}`
    ),
    ...unitEnvironment(appEnv),
    `Environment=T3CODE_PORT=${config.port}`,
    `WorkingDirectory=${config.workspace.replaceAll("%", "%%")}`,
    "",
  ].join("\n");

export const backupServiceFile = (
  scope: "system" | "user",
  config: MachineConfig,
  ctx: Context
) =>
  [
    "[Unit]",
    "Description=Back up agent memory and threads with restic, run by devbox",
    "Wants=network-online.target",
    "After=network-online.target",
    "",
    "[Service]",
    "Type=oneshot",
    ...(scope === "system" ? [`User=${ctx.user}`] : []),
    pathLine(config),
    `ExecStart=${[...unitCommand(ctx.self), "backup", "run"].map(systemdQuote).join(" ")}`,
    "Nice=10",
    "IOSchedulingClass=idle",
    "",
  ].join("\n");

export const hubEnvPath = (home: string) =>
  path.join(home, ".config", "devbox", "hub", "env");

const neverAllInterfaces = (bind: string) =>
  bind === ALL_INTERFACES || bind === "::" ? "127.0.0.1" : bind;

export const hubHost = (config: MachineConfig) =>
  neverAllInterfaces(config.host);

export const hubArgs = (config: MachineConfig) => [
  "hub",
  "--host",
  hubHost(config),
  "--port",
  String(HUB_PORT),
  "--t3-port",
  String(config.port),
];

export const hubUnitFile = (
  scope: "system" | "user",
  config: MachineConfig,
  ctx: Context,
  revision: Option.Option<string>
) =>
  [
    "[Unit]",
    "Description=devbox hub, the page of every machine, kept running by devbox",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    ...(scope === "system" ? [`User=${ctx.user}`] : []),
    pathLine(config),
    `EnvironmentFile=-${hubEnvPath(ctx.home)}`,
    ...revisionLines(revision),
    `ExecStart=${[...unitCommand(ctx.self), ...hubArgs(config)].map(systemdQuote).join(" ")}`,
    CLEAN_STOP,
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    `WantedBy=${scope === "system" ? "multi-user.target" : "default.target"}`,
    "",
  ].join("\n");

export const spokeArgs = (config: MachineConfig) => [
  "spoke",
  "--host",
  neverAllInterfaces(config.host),
  "--port",
  String(SPOKE_PORT),
  ...config.trust.map((key) => `--trust=${key}`),
  ...Option.match(config.hubUrl, {
    onNone: () => [],
    onSome: (url) => [
      "--hub-url",
      url,
      "--t3",
      pathsOf(config.data).t3,
      "--t3-port",
      String(config.port),
    ],
  }),
];

/** KillMode=process, because the `devbox up` the spoke starts for an update must outlive a restart of the spoke itself. */
export const spokeUnitFile = (
  scope: "system" | "user",
  config: MachineConfig,
  ctx: Context,
  revision: Option.Option<string>
) =>
  [
    "[Unit]",
    "Description=devbox spoke, which answers the hub, kept running by devbox",
    "After=network-online.target",
    "Wants=network-online.target",
    "",
    "[Service]",
    ...(scope === "system" ? [`User=${ctx.user}`] : []),
    pathLine(config),
    ...revisionLines(revision),
    `ExecStart=${[...unitCommand(ctx.self), ...spokeArgs(config)].map(systemdQuote).join(" ")}`,
    "KillMode=process",
    CLEAN_STOP,
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    `WantedBy=${scope === "system" ? "multi-user.target" : "default.target"}`,
    "",
  ].join("\n");

/**
 * The unit docs/remote-access.md gives. cloudflared reads the token from its file, so the token is never on a
 * command line. A system unit runs as the user, and `%h` there would be root's home.
 */
export const tunnelUnitFile = (scope: "system" | "user", ctx: Context) => {
  const at = (relative: string) =>
    scope === "user"
      ? `%h/${relative}`
      : systemdQuote(path.join(ctx.home, relative));

  return [
    "[Unit]",
    "Description=Cloudflare Tunnel for T3 Code",
    "",
    "[Service]",
    ...(scope === "system" ? [`User=${ctx.user}`] : []),
    `ExecStart=${at(".local/bin/cloudflared")} tunnel --no-autoupdate run --token-file ${at(".config/cloudflared/token")}`,
    "Restart=always",
    "RestartSec=5",
    "",
    "[Install]",
    `WantedBy=${scope === "system" ? "multi-user.target" : "default.target"}`,
    "",
  ].join("\n");
};

export const backupTimerFile = () =>
  [
    "[Unit]",
    "Description=Nightly agent backup, run by devbox",
    "",
    "[Timer]",
    "OnCalendar=*-*-* 03:30 Asia/Bangkok",
    "RandomizedDelaySec=20m",
    "Persistent=true",
    "",
    "[Install]",
    "WantedBy=timers.target",
    "",
  ].join("\n");

/**
 * What `devbox up` records of this run. A machine without T3 Code records no public address and no
 * tunnel, so T3 Code added back later is private until somebody names them again.
 */
export const machineJson = (config: MachineConfig) => {
  const { publicUrl, tunnel } = config.apps.ids.includes("t3")
    ? config
    : { publicUrl: Option.none<string>(), tunnel: false };

  return `${JSON.stringify(
    {
      name: config.name,
      url: Option.getOrUndefined(publicUrl),
      host: config.host === ALL_INTERFACES ? undefined : config.host,
      port: config.port,
      data: config.data,
      baseDir: config.baseDir,
      t3: path.join(config.data, ".local", "bin", "t3"),
      up: upArgs({ ...config, publicUrl, tunnel }),
    },
    null,
    2
  )}\n`;
};

const homeLinks = (config: MachineConfig, ctx: Context, facts: Facts) =>
  [
    { name: KEPT_IN_DATA.agents, isSaved: true, isNewer: true },
    { name: KEPT_IN_DATA.gh, isSaved: facts.ghLoginSaved, isNewer: false },
    { name: KEPT_IN_DATA.git, isSaved: facts.gitConfigSaved, isNewer: false },
  ].flatMap(({ name, isSaved, isNewer }) => {
    const at = path.join(ctx.home, name);
    const target = facts.dataIsHome ? at : path.join(config.data, name);
    const now = Option.flatten(Option.fromUndefinedOr(facts.links.get(at)));
    const before = path.join(facts.dataWas, name);

    const wasThere = Option.contains(now, before) || (before === at && isNewer);

    const leaves = facts.dataWas !== config.data && wasThere;
    const isPlaced = facts.dataIsHome || Option.contains(now, target);

    return leaves || (isSaved && !isPlaced)
      ? [Change.Link({ leaves, target, path: at })]
      : [];
  });

const sameValues = (a: readonly string[], b: readonly string[]) =>
  a.length === b.length && a.every((value, i) => value === b[i]);

const UPDATED = "devbox was updated";

const presentIn = (facts: Facts, file: string) =>
  Option.isSome(facts.files.get(file) ?? Option.none());

const leftIn = (
  ctx: Context,
  facts: Facts,
  units: readonly string[],
  scope: Scope,
  now: string
) =>
  units.flatMap((unit) => {
    const file = unitPath(scope, ctx, unit);

    return presentIn(facts, file)
      ? [Change.LeaveScope({ now, scope, unit, path: file })]
      : [];
  });

const leftBehind = (config: MachineConfig, ctx: Context, facts: Facts) => {
  const withoutAgent = DEVBOX_UNITS.filter((unit) => unit !== WORKSPACE_UNIT);

  if (!Supervisor.$is("Systemd")(facts.supervisor)) {
    return config.supervisor === "detached"
      ? SCOPES.flatMap((scope) =>
          leftIn(
            ctx,
            facts,
            withoutAgent,
            scope,
            "devbox runs T3 Code as a detached process"
          )
        )
      : [];
  }

  const { scope } = facts.supervisor;

  return leftIn(
    ctx,
    facts,
    Option.isSome(facts.workspace) ? DEVBOX_UNITS : withoutAgent,
    otherScope(scope),
    `devbox runs its units as ${scope} units`
  );
};

const leaveT3Service = (ctx: Context, facts: Facts) => {
  const dropIn = dropInPath(ctx);

  if (presentIn(facts, unitPath("user", ctx, T3_UNIT))) {
    return T3Runner.$is("Devbox")(facts.runner)
      ? [Change.UninstallT3Service({ dropIn })]
      : [];
  }

  return !T3Runner.$is("T3Service")(facts.runner) && presentIn(facts, dropIn)
    ? [Change.RemoveDropIn({ path: dropIn })]
    : [];
};

const leaveOldPlaces = (config: MachineConfig, ctx: Context, facts: Facts) => {
  const left = leftBehind(config, ctx, facts);

  const stuck = !facts.sudo && left.some(({ scope }) => scope === "system");

  const skips: Skip[] = stuck
    ? [
        {
          what: `removing ${left.map(({ path: file }) => file).join(", ")}`,
          why: `${left[0]?.now ?? ""} now, and removing these takes passwordless sudo. Run \`sudo rm ${left.map(({ path: file }) => shellQuote(file)).join(" ")} && sudo systemctl daemon-reload\`, or devbox up again with passwordless sudo`,
        },
      ]
    : [];

  const leaving = [...(stuck ? [] : left), ...leaveT3Service(ctx, facts)];

  return { leaving, skips };
};

const runsAs = (runner: T3Runner) =>
  T3Runner.$match(runner, {
    Devbox: ({ supervisor }) =>
      Supervisor.$match(supervisor, {
        Systemd: ({ scope }) => `the ${scope} unit ${UNIT}`,
        Detached: () => "a detached process",
      }),
    T3Service: () => `the user unit ${T3_UNIT}`,
    Off: () => "no T3 Code",
  });

const ranAs = (change: Change) => {
  if (Change.$is("LeaveScope")(change) && change.unit === UNIT) {
    return [`the ${change.scope} unit ${UNIT}`];
  }

  if (Change.$is("UninstallT3Service")(change)) {
    return [`the user unit ${T3_UNIT}`];
  }

  return Change.$is("RemoveServe")(change) ? [`the user unit ${UNIT}`] : [];
};

const releaseOf = (config: MachineConfig, facts: Facts) => {
  const { installed, latest, waits } = facts.t3;

  if (Option.isSome(installed) && Option.isSome(latest) && waits) {
    return {
      install: [],
      skips: [
        {
          what: `T3 Code ${latest.value}`,
          why: `installing it restarts T3 Code, which has agent sessions open, so ${installed.value} stays. \`devbox update\` or --restart installs it`,
        },
      ],
    };
  }

  if (Option.isSome(latest)) {
    return {
      install: Option.contains(installed, latest.value)
        ? []
        : [Change.InstallT3({ from: installed, to: latest.value })],
      skips: [],
    };
  }

  return {
    install: [],
    skips: Option.match(installed, {
      onNone: () => [],
      onSome: (version) =>
        T3Runner.$is("Off")(facts.runner)
          ? []
          : [
              {
                what: `t3@${config.channel}`,
                why: `npm did not answer, keeping ${version}`,
              },
            ],
    }),
  };
};

const removalOf = (ctx: Context, facts: Facts, stop: readonly number[]) => {
  const present = (file: string) => presentIn(facts, file);

  const serve = Supervisor.$match(facts.supervisor, {
    Systemd: ({ scope }) =>
      Option.liftPredicate(
        { path: unitPath(scope, ctx), privileged: scope === "system" },
        ({ path: file }) => present(file)
      ),
    Detached: () => Option.none<{ path: string; privileged: boolean }>(),
  });

  const t3Service = Option.liftPredicate(dropInPath(ctx), () =>
    present(unitPath("user", ctx, T3_UNIT))
  );

  const version = facts.t3.installed;
  const removal = Change.RemoveT3({ stop, serve, t3Service, version });

  const left =
    Option.isSome(serve) || Option.isSome(t3Service) || Option.isSome(version);

  return left || stop.length > 0 ? [removal] : [];
};

const withoutT3 = (config: MachineConfig) => [
  ...Option.match(config.publicUrl, {
    onNone: () => [],
    onSome: (url) => [
      {
        what: `serving T3 Code on ${url}`,
        why: "T3 Code is not one of --apps here. Name --public-url again when you add it back",
      },
    ],
  }),
  ...(config.tunnel
    ? [
        {
          what: "tunnel",
          why: "T3 Code is not one of --apps here, so it has nothing to reach. Name --tunnel again when you add it back",
        },
      ]
    : []),
];

const agentLeft = (ctx: Context, facts: Facts) =>
  SCOPES.flatMap((scope) => {
    const file = unitPath(scope, ctx, WORKSPACE_UNIT);

    return presentIn(facts, file)
      ? [
          {
            what: file,
            why: `devboxd does not carry this user here, so devbox up leaves ${WORKSPACE_UNIT} as it is. \`devbox workspace release\`, run as the user it runs as, removes it`,
          },
        ]
      : [];
  });

export const plan = (config: MachineConfig, ctx: Context, facts: Facts) => {
  const changes: Change[] = [];
  const skips: Skip[] = [];

  const current = (file: string) =>
    Option.flatten(Option.fromUndefinedOr(facts.files.get(file)));

  const write = (
    file: string,
    content: string,
    privileged: boolean,
    mode: Option.Option<number> = Option.none()
  ) => {
    if (Option.contains(current(file), content)) {
      return false;
    }

    if (privileged && !facts.sudo) {
      skips.push({ what: file, why: "no passwordless sudo" });

      return false;
    }

    changes.push(Change.Write({ path: file, content, privileged, mode }));

    return true;
  };

  const revisionFor = (file: string) =>
    Option.orElse(facts.revision, () =>
      Option.flatMap(current(file), revisionIn)
    );

  const writeDevboxUnit = (
    file: string,
    render: (revision: Option.Option<string>) => string,
    privileged: boolean
  ) => {
    const before = current(file);

    if (!write(file, render(revisionFor(file)), privileged)) {
      return Option.none<string>();
    }

    return Option.some(
      Option.exists(before, (text) => render(revisionIn(text)) === text)
        ? UPDATED
        : "the unit changed"
    );
  };

  for (const { key, values } of gitEntries(ctx.settings)) {
    if (!sameValues(facts.git.get(key) ?? [], values)) {
      changes.push(Change.Git({ key, values }));
    }
  }

  const appEnv = boardEnv(facts.board);

  const machineInfo = machineInfoPath(ctx.etc);
  write(
    machineInfo,
    withPrettyHostname(
      Option.getOrElse(current(machineInfo), () => ""),
      config.name
    ),
    true
  );
  write(
    profilePath(ctx.etc),
    profileScript(
      [
        ...ctx.settings,
        ...Object.entries(appEnv).map(([name, value]) =>
          Setting.Env({ name, value })
        ),
      ],
      ctx.user
    ),
    true
  );

  const moved = ({ from }: { readonly from: string }) =>
    facts.listsMoved && from === "saved";

  if (remembered(config.agents) || moved(config.agents)) {
    write(pathsOf(config.data).agents, agentsJson(config.agents.ids), false);
  }

  if (rememberedApps(config.apps) || moved(config.apps)) {
    write(pathsOf(config.data).apps, appsJson(config.apps.ids), false);
  }

  if (rememberedTools(config.tools) || moved(config.tools)) {
    write(pathsOf(config.data).tools, toolsJson(config.tools.ids), false);
  }

  if (rememberedSkills(config.skills) || moved(config.skills)) {
    write(pathsOf(config.data).skills, skillsJson(config.skills), false);
  }

  const recordOnce = (hasLeft: boolean) => {
    if (hasLeft === (facts.baseDirMoved || facts.listsMoved)) {
      write(machineFile(ctx.home), machineJson(config), false);
    }
  };

  recordOnce(false);
  changes.push(...homeLinks(config, ctx, facts));

  const runsT3 = !T3Runner.$is("Off")(facts.runner);
  const t3Settings = t3SettingsPath(config.baseDir);

  if (runsT3) {
    LinkedEnvironments.$match(enableLinkedEnvironments(current(t3Settings)), {
      On: () => false,
      Enable: ({ content }) =>
        write(t3Settings, content, false, Option.some(0o600)),
      NotAnObject: () =>
        skips.push({
          what: t3Settings,
          why: "not a JSON object, so linked environments stays as it is; turn it on in Settings → Labs",
        }),
    });
  }

  let startsAlone = false;

  const unitChanged = T3Runner.$match(facts.runner, {
    Devbox: ({ supervisor }) =>
      Supervisor.$match(supervisor, {
        Systemd: ({ scope }) => {
          const file = unitPath(scope, ctx);

          const wrote = write(
            file,
            unitFile(scope, config, ctx, appEnv),
            scope === "system"
          );

          startsAlone =
            wrote &&
            Option.contains(
              current(file),
              unitFile(scope, config, ctx, appEnv, ctx.self)
            );

          return wrote && !startsAlone;
        },
        Detached: () => false,
      }),
    T3Service: ({ sandbox }) => {
      const old = unitPath("user", ctx);

      if (Option.isSome(current(old))) {
        changes.push(Change.RemoveServe({ path: old }));
      }

      return (
        write(dropInPath(ctx), dropInFile(config, sandbox, appEnv), false) ||
        facts.baseDirMoved
      );
    },
    Off: () => false,
  });

  const release = releaseOf(config, facts);
  const t3Changed = release.install.length > 0;
  changes.push(...release.install);
  skips.push(...release.skips);

  const toInstall = config.agents.ids.filter(
    (id) => facts.agents.present.get(id) !== true
  );

  for (const id of toInstall) {
    changes.push(Change.InstallAgent({ id }));
  }

  if (Option.contains(facts.linger, false)) {
    changes.push(Change.Linger());
  }

  BackupFact.$match(facts.backup, {
    Off: ({ why }) => skips.push({ what: "backups", why }),
    On: ({ missing, apt, timer }) =>
      Supervisor.$match(facts.supervisor, {
        Detached: () =>
          skips.push({
            what: "backup timer",
            why: "no systemd here, schedule `devbox backup run` with cron",
          }),
        Systemd: ({ scope }) => {
          if (missing.length > 0 && !(apt && facts.sudo)) {
            return skips.push({
              what: "backup timer",
              why: `${missing.join(" and ")} missing, and apt with passwordless sudo is needed to install them`,
            });
          }

          if (missing.length > 0) {
            changes.push(Change.InstallTools({ packages: missing }));
          }

          const service = write(
            unitPath(scope, ctx, BACKUP_SERVICE),
            backupServiceFile(scope, config, ctx),
            scope === "system"
          );

          const timerFile = write(
            unitPath(scope, ctx, BACKUP_TIMER),
            backupTimerFile(),
            scope === "system"
          );

          if (service || timerFile || !timer.enabled || !timer.active) {
            changes.push(Change.EnableTimer());
          }
        },
      }),
  });

  const { leaving, skips: kept } = leaveOldPlaces(config, ctx, facts);

  skips.push(...kept);

  const movedFrom = [
    ...[...changes, ...leaving].flatMap(ranAs),
    ...(facts.strays.length > 0 ? ["a detached process"] : []),
  ].at(0);

  const why = ServeState.$match(facts.serve, {
    Running: () => {
      if (unitChanged) {
        return "the unit changed";
      }

      if (t3Changed) {
        return "T3 Code was updated";
      }

      if (facts.restartOwed) {
        return "a run that stopped halfway left it to restart";
      }

      if (facts.strays.length > 0) {
        return "a detached T3 Code ran beside it";
      }

      return toInstall.length > 0 ? "an agent CLI was installed" : undefined;
    },
    Stale: () => "its flags changed",
    Stopped: () =>
      movedFrom === undefined
        ? "it was not running"
        : `it moved from ${movedFrom} to ${runsAs(facts.runner)}, which ends every agent session once`,
  });

  const stop = [
    ...facts.strays,
    ...ServeState.$match(facts.serve, {
      Running: ({ pids }) => pids,
      Stale: ({ pids }) => pids,
      Stopped: () => [],
    }),
  ];

  const startOrReload = () => {
    if (why !== undefined) {
      changes.push(Change.Start({ why, stop }));
    } else if (startsAlone) {
      changes.push(Change.Reload({ unit: UNIT }));
    }
  };

  changes.push(...leaving);

  if (runsT3) {
    startOrReload();
  } else {
    skips.push(...withoutT3(config));
    changes.push(...removalOf(ctx, facts, stop));
  }

  recordOnce(true);

  Supervisor.$match(facts.supervisor, {
    Detached: () => {
      if (config.hub) {
        skips.push({
          what: "hub",
          why: "no systemd here, run `devbox hub` yourself",
        });
      }
    },
    Systemd: ({ scope }) => {
      const unitAt = unitPath(scope, ctx, HUB_UNIT);

      if (!config.hub) {
        if (Option.isSome(current(unitAt))) {
          changes.push(
            Change.RemoveHub({ path: unitAt, privileged: scope === "system" })
          );
        }

        return;
      }

      const rewrote = writeDevboxUnit(
        unitAt,
        (revision) => hubUnitFile(scope, config, ctx, revision),
        scope === "system"
      );

      if (facts.hub.running && Option.contains(rewrote, UPDATED)) {
        changes.push(Change.Restart({ unit: HUB_UNIT, why: UPDATED }));
      } else if (Option.isSome(rewrote) || !facts.hub.running) {
        changes.push(
          Change.EnableHub({ address: `${hubHost(config)}:${HUB_PORT}` })
        );
      }

      if (!facts.hub.built) {
        Option.match(facts.hub.checkout, {
          onNone: () =>
            skips.push({
              what: "hub page",
              why: "this devbox is not a checkout, so build apps/hub in one and pass --ui",
            }),
          onSome: (checkout) => changes.push(Change.BuildHub({ checkout })),
        });
      }
    },
  });

  Option.match(facts.workspace, {
    onNone: () => {
      skips.push(...agentLeft(ctx, facts));
    },
    onSome: ({ running }) => {
      Supervisor.$match(facts.supervisor, {
        Detached: () => {
          skips.push({
            what: WORKSPACE_UNIT,
            why: "devboxd carries this machine, and no systemd manager answers here to run its workspace agent",
          });
        },
        Systemd: ({ scope }) => {
          const unitAt = unitPath(scope, ctx, WORKSPACE_UNIT);

          const render = (revision: Option.Option<string>) =>
            workspaceUnitFile(scope, {
              user: ctx.user,
              self: ctx.self,
              data: config.data,
              t3: pathsOf(config.data).t3,
              t3Host: probeHost(config.host),
              t3Port: config.port,
              revision,
            });

          const rewrote = writeDevboxUnit(unitAt, render, scope === "system");

          if (running && Option.contains(rewrote, UPDATED)) {
            changes.push(
              Change.Restart({ unit: WORKSPACE_UNIT, why: UPDATED })
            );
          } else if (Option.isSome(rewrote) || !running) {
            changes.push(Change.EnableWorkspace());
          }

          write(
            workspaceStartedFile(ctx.home),
            render(revisionFor(unitAt)),
            false
          );
        },
      });
    },
  });

  Supervisor.$match(facts.supervisor, {
    Detached: () => {
      if (config.spoke) {
        skips.push({
          what: "spoke",
          why: "no systemd here, run `devbox spoke` yourself",
        });
      }
    },
    Systemd: ({ scope }) => {
      const unitAt = unitPath(scope, ctx, SPOKE_UNIT);

      if (!config.spoke) {
        if (Option.isSome(current(unitAt))) {
          changes.push(
            Change.RemoveSpoke({ path: unitAt, privileged: scope === "system" })
          );
        }

        return;
      }

      const rewrote = writeDevboxUnit(
        unitAt,
        (revision) => spokeUnitFile(scope, config, ctx, revision),
        scope === "system"
      );

      if (facts.spoke.running && Option.contains(rewrote, UPDATED)) {
        changes.push(Change.Restart({ unit: SPOKE_UNIT, why: UPDATED }));
      } else if (Option.isSome(rewrote) || !facts.spoke.running) {
        changes.push(
          Change.EnableSpoke({ address: `${hubHost(config)}:${SPOKE_PORT}` })
        );
      }
    },
  });

  Supervisor.$match(facts.supervisor, {
    Detached: () => {
      if (config.tunnel && runsT3) {
        skips.push({
          what: "tunnel",
          why: "no systemd here, run `cloudflared tunnel run --token-file ~/.config/cloudflared/token` yourself",
        });
      }
    },
    Systemd: ({ scope }) => {
      const unitAt = unitPath(scope, ctx, TUNNEL_UNIT);

      if (!config.tunnel || !runsT3) {
        if (Option.isSome(current(unitAt))) {
          changes.push(
            Change.RemoveTunnel({
              path: unitAt,
              privileged: scope === "system",
              why: runsT3
                ? "--tunnel is off"
                : "T3 Code is not one of --apps here",
            })
          );
        }

        return;
      }

      if (!facts.tunnel.cloudflared) {
        changes.push(
          Change.InstallCloudflared({ path: cloudflaredPath(ctx.home) })
        );
      }

      const wrote = write(
        unitAt,
        tunnelUnitFile(scope, ctx),
        scope === "system"
      );

      if (wrote || !facts.tunnel.cloudflared || !facts.tunnel.running) {
        changes.push(Change.EnableTunnel());
      }
    },
  });

  return { changes, skips } satisfies Plan;
};

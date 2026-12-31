import { randomUUID } from "node:crypto";
import path from "node:path";

import { Config, Effect, FileSystem, Option, Result, Schema } from "effect";
import { Flag } from "effect/cli";

import { AGENTS } from "./agent-list.ts";
import { agentsFile, parseAgentsFlag } from "./agents.ts";
import type { AgentChoice, AgentIds } from "./agents.ts";
import { APP_IDS } from "./app-list.ts";
import { appsFile, parseAppsFlag, t3Here, t3PackageFile } from "./apps.ts";
import type { AppChoice, AppIds } from "./apps.ts";
import { UsageError } from "./errors.ts";
import { absolutePath } from "./paths.ts";
import type { AbsolutePath } from "./paths.ts";
import { PublicKey, ROOT_OPS, WORKSPACE_ENTRY } from "./signed.ts";
import { parseSkillsFlag } from "./skill-refs.ts";
import type { SkillRefs } from "./skill-refs.ts";
import { skillsFile } from "./skills.ts";
import type { SkillChoice } from "./skills.ts";
import { TOOL_IDS } from "./tool-list.ts";
import { parseToolsFlag, toolsFile } from "./tools.ts";
import type { ToolChoice, ToolIds } from "./tools.ts";

export const Name = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/u, {
      message: "use letters, digits, '.', '_' and '-'",
    })
  )
);

export const PublicUrl = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^https?:\/\/[^/\s?#]+\/?$/u, {
      message: "expected an origin such as https://box.example.com",
    })
  )
);

export const originFlag = (name: string, description: string) =>
  Flag.String(name).pipe(
    Flag.withDescription(description),
    Flag.withSchema(PublicUrl),
    Flag.map((url) => url.replace(/\/$/u, "")),
    Flag.optional
  );

/** A hub's origin: https, or plain http on this machine's loopback alone. */
export const HubUrl = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(
      /^(?:https:\/\/[^/\s?#@:]+(?::\d+)?|http:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?)\/?$/u,
      { message: "expected an https origin such as https://hub.example.com" }
    )
  )
);

export const hubUrlFlag = (description: string) =>
  Flag.String("hub-url").pipe(
    Flag.withDescription(description),
    Flag.withSchema(HubUrl),
    Flag.map((url) => url.replace(/\/$/u, "")),
    Flag.optional
  );

export const BindHost = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[A-Za-z0-9._:-]+$/u, {
      message: "expected an IP address or host name such as 100.64.0.7",
    })
  )
);

/**
 * Listening on every interface is what T3 did before --host existed, so a box without the flag
 * keeps the same unit file.
 */
export const ALL_INTERFACES = "0.0.0.0";

/**
 * One address in place of every interface: the one to knock on to see whether T3 answers, and the
 * one that what is not for the network listens on.
 */
export const probeHost = (bind: string) =>
  bind === ALL_INTERFACES || bind === "::" ? "127.0.0.1" : bind;

export const PortText = Schema.NumberFromString.pipe(
  Schema.decodeTo(
    Schema.Int.pipe(
      Schema.check(Schema.isBetween({ minimum: 1, maximum: 65_535 }))
    )
  )
);

export const portFlag = (name: string, description: string) =>
  Flag.String(name).pipe(
    Flag.withMetavar("port"),
    Flag.withDescription(description),
    Flag.filterMap(
      Schema.decodeUnknownOption(PortText),
      () => "Expected a port, a whole number from 1 to 65535"
    )
  );

const Channel = Schema.String.pipe(
  Schema.check(
    Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9.+-]*$/u, {
      message: "expected an npm tag",
    })
  )
);

export const SUPERVISORS = ["auto", "system", "user", "detached"] as const;

export type Supervisor = (typeof SUPERVISORS)[number];

export const serveFlags = {
  data: Flag.String("data").pipe(
    Flag.withDescription("directory that survives a rebuild (default $HOME)"),
    Flag.optional
  ),
  port: portFlag("port", "port T3 Code answers on (default 3773)").pipe(
    Flag.withDefault(3773)
  ),
  baseDir: Flag.String("base-dir").pipe(
    Flag.withDescription("T3 Code data directory (default <data>/.t3)"),
    Flag.optional
  ),
  workspace: Flag.String("workspace").pipe(
    Flag.withDescription(
      "working directory for agent sessions (default <data>)"
    ),
    Flag.optional
  ),
  host: Flag.String("host").pipe(
    Flag.withDescription(
      "address T3 Code listens on, for example a Tailscale IP, or the proxy does with --public-url (default 0.0.0.0, every interface)"
    ),
    Flag.withSchema(BindHost),
    Flag.optional
  ),
  publicUrl: originFlag(
    "public-url",
    "public origin an edge proxy serves this machine on"
  ),
  setup: Flag.Boolean("setup").pipe(
    Flag.withDescription(
      "after T3 starts, install browser libraries, the chosen tools and the chosen agent skills (default on, --no-setup skips)"
    ),
    Flag.withDefault(true)
  ),
};

const parsedFlag = <A>(
  name: string,
  description: string,
  parse: (text: string) => Result.Result<A, string>
) =>
  Flag.String(name).pipe(
    Flag.withDescription(description),
    Flag.filterMap(
      (text) => Result.getSuccess(parse(text)),
      (text) =>
        Result.match(parse(text), {
          onSuccess: () => "",
          onFailure: (why) => why,
        })
    ),
    Flag.optional
  );

const addressOrNone = (
  name: string,
  description: string,
  schema: typeof PublicUrl
) =>
  parsedFlag(name, description, (text) =>
    text === "none"
      ? Result.succeed(Option.none<string>())
      : Schema.decodeUnknownResult(schema)(text).pipe(
          Result.map((url) => Option.some(url.replace(/\/$/u, ""))),
          Result.mapError(({ message }) => message)
        )
  );

const OPS = [...ROOT_OPS, WORKSPACE_ENTRY];

const parseOpsFlag = (text: string) => {
  const names = [...new Set(text.split(",").map((name) => name.trim()))];
  const unknown = names.find((name) => !OPS.includes(name));

  return text === "none" || unknown === undefined
    ? Result.succeed(names.join(","))
    : Result.fail(
        `devboxd does no ${JSON.stringify(unknown)}. Name any of ${OPS.join(", ")}, or none alone`
      );
};

/**
 * The flags of `devbox up`. One the command line leaves out has no value here, so that a run can
 * tell it from one that names the default, and keep what the last run set.
 */
export const upFlags = {
  ...serveFlags,
  port: portFlag("port", "port T3 Code answers on (default 3773)").pipe(
    Flag.optional
  ),
  publicUrl: addressOrNone(
    "public-url",
    "public origin an edge proxy serves this machine on, or none, which removes the tunnel too",
    PublicUrl
  ),
  setup: Flag.Boolean("setup").pipe(
    Flag.withDescription(
      "after T3 starts, install browser libraries, the chosen tools and the chosen agent skills (default on, --no-setup skips)"
    ),
    Flag.optional
  ),
  name: Flag.String("name").pipe(
    Flag.withDescription(
      "environment name T3 Code shows (default the hostname)"
    ),
    Flag.withSchema(Name),
    Flag.optional
  ),
  channel: Flag.String("channel").pipe(
    Flag.withDescription("T3 Code release channel on npm (default nightly)"),
    Flag.withSchema(Channel),
    Flag.optional
  ),
  hub: Flag.Boolean("hub").pipe(
    Flag.withDescription(
      "also keep `devbox hub` running, on --host when that is one address and on 127.0.0.1 otherwise (--no-hub removes it)"
    ),
    Flag.optional
  ),
  spoke: Flag.Boolean("spoke").pipe(
    Flag.withDescription(
      "also keep `devbox spoke` running, which tells the hub this machine's load, memory and disk (--no-spoke removes it)"
    ),
    Flag.optional
  ),
  root: Flag.Boolean("root").pipe(
    Flag.withDescription(
      "with --hub-url on Linux, install devboxd as root in place of the spoke, so the hub sees and runs the whole machine. T3 Code and the agents stay this user's (default ask on a terminal, --no-root keeps the spoke)"
    ),
    Flag.optional
  ),
  ops: parsedFlag(
    "ops",
    `with devboxd, what the hub may ask it to do here: none, or a comma list of ${OPS.join(", ")} (default ${WORKSPACE_ENTRY}, which is what it may ask of a spoke)`,
    parseOpsFlag
  ),
  tunnel: Flag.Boolean("tunnel").pipe(
    Flag.withDescription(
      "also keep a Cloudflare Tunnel running with the token in ~/.config/cloudflared/token, which the hub saves when it publishes this machine (--no-tunnel removes it)"
    ),
    Flag.optional
  ),
  rex: Flag.Boolean("rex").pipe(
    Flag.withDescription(
      "the same as --apps rex on a machine that has saved no apps yet, kept for the machines set up with it"
    ),
    Flag.optional
  ),
  hubUrl: addressOrNone(
    "hub-url",
    "with --spoke, the hub on Cloudflare this machine reports to over one socket, or none",
    HubUrl
  ),
  join: Flag.String("join").pipe(
    Flag.withDescription(
      "with --hub-url, a one-time code from the hub's page, traded once for this machine's join token (default $DEVBOX_JOIN, which keeps it off the process list)"
    ),
    Flag.withFallbackConfig(Config.String("DEVBOX_JOIN")),
    Flag.optional
  ),
  trust: Flag.String("trust").pipe(
    Flag.withDescription(
      "with --spoke, a hub key (`devbox hub key` prints it) whose hub may update T3 Code here (repeatable). It adds to the keys trusted before, and `devbox leave --trust=<key>` takes one away"
    ),
    Flag.withSchema(PublicKey),
    Flag.atLeast(0)
  ),
  supervisor: Flag.Literals("supervisor", SUPERVISORS).pipe(
    Flag.withDescription(
      "what keeps T3 running: a systemd system or user unit, a detached process, or auto to pick one (default auto)"
    ),
    Flag.optional
  ),
  remove: Flag.String("remove").pipe(
    Flag.withDescription(
      "agents, apps, tools and skills to take off this machine, as a comma list such as herdr,go. The rest of each saved list stays"
    ),
    Flag.optional
  ),
  restart: Flag.Boolean("restart").pipe(
    Flag.withDescription(
      "restart T3 Code without asking when this run has to, which ends the agent sessions open in it. A run a hub starts does so unless it has --no-restart"
    ),
    Flag.optional
  ),
  agents: parsedFlag(
    "agents",
    `agent CLIs to install: pick, none, or a comma list of ${AGENTS.map(({ id }) => id).join(", ")}. Saved in <data>, so later runs ask nothing (default none, or what you pick the first time on a terminal)`,
    parseAgentsFlag
  ),
  apps: parsedFlag(
    "apps",
    `apps to run: pick, none, or a comma list of ${APP_IDS.join(", ")}. Saved in <data>, so later runs keep it (default none)`,
    parseAppsFlag
  ),
  tools: parsedFlag(
    "tools",
    `languages and tools mise installs: pick, none, or a comma list of ${TOOL_IDS.join(", ")} and any other name mise's registry has, such as ripgrep. Saved in <data>, so later runs ask nothing (default none)`,
    parseToolsFlag
  ),
  skills: parsedFlag(
    "skills",
    "agent skills on GitHub to install for the chosen agents: pick, none, or a comma list of owner/repo for every skill in a repo and owner/repo@skill for one, which `npx skills find <word>` searches for. The ids it took before, such as tstack, still mean what they did. Saved in <data>, so later runs ask nothing (default none)",
    parseSkillsFlag
  ),
};

export interface ServeConfig {
  readonly data: AbsolutePath;
  readonly port: number;
  readonly baseDir: AbsolutePath;
  readonly workspace: AbsolutePath;
  readonly host: string;
  readonly publicUrl: Option.Option<string>;
  readonly setup: boolean;
}

export type MachineConfig = ServeConfig & {
  readonly name: string;
  readonly channel: string;
  readonly supervisor: Supervisor;
  readonly agents: AgentChoice;
  readonly hub: boolean;
  readonly spoke: boolean;
  /** Hub keys the spoke takes updates from. */
  readonly trust: readonly string[];
  /** The hub the spoke reports to over its socket. */
  readonly hubUrl: Option.Option<string>;
  /** Keep `cloudflared-t3.service` running. */
  readonly tunnel: boolean;
  /** What runs here, T3 Code among them. Rex Server joins the tailnet as `<name>-rex`. */
  readonly apps: AppChoice;
  /** What mise installs after T3 starts, beside starship and gh. */
  readonly tools: ToolChoice;
  /** What `npx skills` adds for the chosen agents after T3 starts. */
  readonly skills: SkillChoice;
};

interface ServeFlags {
  readonly data: Option.Option<string>;
  readonly port: number;
  readonly baseDir: Option.Option<string>;
  readonly workspace: Option.Option<string>;
  readonly host: Option.Option<string>;
  readonly publicUrl: Option.Option<string>;
  readonly setup: boolean;
}

/** What `devbox up` is asked for, once each flag left out has the value it stands for. */
export type UpFlags = ServeFlags & {
  readonly name: Option.Option<string>;
  readonly channel: string;
  readonly supervisor: Supervisor;
  readonly agents: Option.Option<"pick" | AgentIds>;
  readonly hub: boolean;
  readonly spoke: boolean;
  readonly trust: readonly string[];
  readonly hubUrl: Option.Option<string>;
  readonly join: Option.Option<string>;
  readonly tunnel: boolean;
  readonly apps: Option.Option<"pick" | AppIds>;
  readonly tools: Option.Option<"pick" | ToolIds>;
  readonly skills: Option.Option<"pick" | SkillRefs>;
  readonly rex: boolean;
};

export const serveConfig = (flags: ServeFlags, home: AbsolutePath) =>
  Effect.sync(() => {
    const data = Option.match(flags.data, {
      onNone: () => home,
      onSome: (d) => absolutePath(d),
    });

    const under = (value: Option.Option<string>, fallback: string) =>
      absolutePath(Option.getOrElse(value, () => path.join(data, fallback)));

    return {
      data,
      port: flags.port,
      baseDir: under(flags.baseDir, ".t3"),
      workspace: under(flags.workspace, "."),
      host: Option.getOrElse(flags.host, () => ALL_INTERFACES),
      publicUrl: flags.publicUrl,
      setup: flags.setup,
    } satisfies ServeConfig;
  });

export const machineConfig = (
  flags: UpFlags,
  home: AbsolutePath,
  hostname: string,
  agents: AgentChoice,
  apps: AppChoice,
  tools: ToolChoice,
  skills: SkillChoice
) =>
  Effect.gen(function* () {
    if (flags.trust.length > 0 && !flags.spoke) {
      return yield* new UsageError({
        message: "--trust needs --spoke",
        hint: "the spoke is what takes updates from a hub",
      });
    }

    if (Option.isSome(flags.hubUrl) && !flags.spoke) {
      return yield* new UsageError({
        message: "--hub-url needs --spoke",
        hint: "the spoke is what reports to the hub",
      });
    }

    if (Option.isSome(flags.join) && Option.isNone(flags.hubUrl)) {
      return yield* new UsageError({
        message: "--join needs --hub-url",
        hint: "the code is traded at the hub that made it",
      });
    }

    const config = yield* serveConfig(flags, home);

    return {
      ...config,
      name: Option.getOrElse(flags.name, () => hostname),
      channel: flags.channel,
      supervisor: flags.supervisor,
      agents,
      hub: flags.hub,
      spoke: flags.spoke,
      trust: [...new Set(flags.trust)],
      hubUrl: flags.hubUrl,
      tunnel: flags.tunnel,
      apps,
      tools,
      skills,
    } satisfies MachineConfig;
  });

/**
 * `config` without the spoke and the hub it answers, as `devbox up` keeps a machine devboxd carries:
 * there devboxd answers the hub, and only a spoke would take `--trust` and `--hub-url`.
 */
export const withoutSpoke = (config: MachineConfig) =>
  ({
    ...config,
    spoke: false,
    trust: [],
    hubUrl: Option.none(),
  }) satisfies MachineConfig;

export const serveArgs = (config: ServeConfig) => [
  "serve",
  "--data",
  config.data,
  "--port",
  String(config.port),
  "--base-dir",
  config.baseDir,
  "--workspace",
  config.workspace,
  ...(config.host === ALL_INTERFACES ? [] : ["--host", config.host]),
  ...Option.match(config.publicUrl, {
    onNone: () => [],
    onSome: (url) => ["--public-url", url],
  }),
  ...(config.setup ? [] : ["--no-setup"]),
];

/**
 * The flags of `devbox up` that make this config again, for the spoke to run when the hub asks for
 * an update. Paths are absolute, so it does not matter where it runs from. The agents, apps, tools
 * and skills are left out: a later run reads the ones saved in <data>. So is --join, whose code is
 * spent.
 */
export const upArgs = (config: MachineConfig) => [
  ...serveArgs(config).slice(1),
  "--name",
  config.name,
  "--channel",
  config.channel,
  "--supervisor",
  config.supervisor,
  ...(config.hub ? ["--hub"] : []),
  ...(config.spoke ? ["--spoke"] : []),
  ...config.trust.map((key) => `--trust=${key}`),
  ...Option.match(config.hubUrl, {
    onNone: () => [],
    onSome: (url) => ["--hub-url", url],
  }),
  ...(config.tunnel ? ["--tunnel"] : []),
];

export const pathsOf = (data: string) => ({
  prefix: path.join(data, ".local"),
  t3: path.join(data, ".local", "bin", "t3"),
  t3Package: t3PackageFile(data),
  mise: path.join(data, ".local", "bin", "mise"),
  npmShim: path.join(data, ".local", "share", "mise", "shims", "npm"),
  bunHome: path.join(data, ".bun"),
  logs: path.join(data, ".devbox-logs"),
  agents: agentsFile(data),
  apps: appsFile(data),
  tools: toolsFile(data),
  skills: skillsFile(data),
});

export const machineFile = (home: string) =>
  path.join(home, ".config", "devbox", "machine.json");

export const MachineFile = Schema.Struct({
  name: Schema.String,
  url: Schema.optional(Schema.String),
  host: Schema.optional(Schema.String),
  port: Schema.Number,
  data: Schema.String,
  baseDir: Schema.String,
  t3: Schema.String,
});

export type MachineFile = typeof MachineFile.Type;

const SetUp = Schema.fromJsonString(
  Schema.Struct({
    data: Schema.String,
    up: Schema.optional(Schema.Array(Schema.String)),
  })
);

/** The data directory and the flags of this machine's last `devbox up`, when it recorded them. */
export const lastSetUp = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(machineFile(home))
      .pipe(Effect.option);

    return Option.flatMap(text, (t) =>
      Option.flatMap(Schema.decodeUnknownOption(SetUp)(t), ({ data, up }) =>
        up === undefined ? Option.none() : Option.some({ data, up })
      )
    );
  });

const T3SetUp = Schema.fromJsonString(
  Schema.Struct({ data: Schema.String, baseDir: Schema.String })
);

/**
 * What to run T3's command line with, so that it works on the T3 Code devbox installed here and
 * not on one in T3's own default place. Empty when devbox installed none.
 */
export const t3EnvHere = (home: string) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;

    const text = yield* fs
      .readFileString(machineFile(home))
      .pipe(Effect.option);

    const setUp = Option.getOrNull(
      Option.flatMap(text, Schema.decodeUnknownOption(T3SetUp))
    );

    const env: Readonly<Record<string, string>> =
      setUp === null || (yield* t3Here(setUp.data)) === "none"
        ? {}
        : { T3CODE_HOME: setUp.baseDir };

    return env;
  });

const Recorded = Schema.fromJsonString(
  Schema.Record(Schema.String, Schema.Unknown)
);

/**
 * Records `up` as the flags of this machine's last `devbox up` and leaves the rest of machine.json
 * as it was, all at once or not at all. Fails when there is no machine.json to change.
 */
export const recordUp = (home: string, up: readonly string[]) =>
  Effect.gen(function* () {
    const fs = yield* FileSystem.FileSystem;
    const file = machineFile(home);

    const recorded = yield* fs
      .readFileString(file)
      .pipe(Effect.flatMap(Schema.decodeUnknownEffect(Recorded)));

    const temp = `${file}.${randomUUID()}`;

    yield* fs
      .writeFileString(
        temp,
        `${JSON.stringify({ ...recorded, up }, null, 2)}\n`,
        { flag: "wx", mode: (yield* fs.stat(file)).mode % 0o1000 }
      )
      .pipe(
        Effect.andThen(fs.rename(temp, file)),
        Effect.tapError(() =>
          fs.remove(temp, { force: true }).pipe(Effect.ignore)
        )
      );
  });

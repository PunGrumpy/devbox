import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { AGENTS } from "@devbox/machine/agent-list.ts";
import { BOARD_PORT } from "@devbox/machine/board.ts";
import {
  isWithin,
  recordingExit,
  runtimeDirOf,
  talkTo,
} from "@devbox/machine/host.ts";
import type { DiskBytes, Host, Proc, Ran } from "@devbox/machine/host.ts";
import type {
  Answer,
  Ended,
  Http,
  Listener,
  Request,
} from "@devbox/machine/http.ts";
import { OLD_SKILL_IDS } from "@devbox/machine/old-skill-ids.ts";
import type { Vitals } from "@devbox/machine/vitals.ts";
import { Effect, Option, Predicate, Schema } from "effect";
import { constUndefined } from "effect/Function";

import { readJson } from "./json.ts";
import { playRex } from "./rex.ts";
import type { FakeRex as FakeRexApi } from "./rex.ts";

export interface Posted {
  readonly url: string;
  readonly body: string;
  readonly contentType: string;
  readonly headers?: Readonly<Record<string, string>>;
}

/** A socket the code under test dialed. A test plays the hub through it. */
export interface FakeSocket {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  /** Every frame sent on it, in order. */
  readonly sent: string[];
  /** Whether the code under test closed it. */
  closed: boolean;
  /**
   * Whether it answers no ping, as when the network lost it without a word. By default it answers
   * each at once, as Cloudflare does for every hub.
   */
  silent: boolean;
  /** Answers a ping it left, as a hub that was slow does. */
  readonly pong: () => void;
  onSent: (text: string) => void;
  readonly open: () => void;
  readonly frame: (text: string) => void;
  readonly end: (end: Ended) => void;
}

export interface FakeRexServer {
  tailscale: "disabled" | "needs_login" | "running";
  hostname: string;
}

export interface FakeRex {
  installed: "package" | "user" | null;
  server: FakeRexServer | null;
  enrolled: boolean;
  starts: number;
}

export const REX_LOGIN = "https://login.tailscale.com/a/made-up-link";

/** A 200 with this body, or this status and body. */
type PostReply = string | Answer;

/**
 * A unit's state. `restarts` is how often systemd has restarted it on its own, which `systemctl
 * show` reports as `NRestarts`, 0 when not given. `failed` is whether it failed the last time it
 * ran, which its `ActiveState` says while it is not active. `type` is its unit file's `Type=`,
 * which `systemctl show` reports, `simple` when not given, as systemd's default is. `sub` is its
 * `SubState`, when not given `running` while active, `failed` once failed, and `dead` otherwise. A
 * unit the fake does not hold is shown as systemd shows one it does not know: `inactive`, `dead`,
 * and an empty `Type=`.
 */
export interface UnitState {
  active: boolean;
  enabled: boolean;
  restarts?: number;
  failed?: boolean;
  type?: string;
  sub?: string;
}

export interface FakeMachine {
  /** The fake machine's own `/`, which `host.rootDir` names: a test writes `<base>/proc` there. */
  base: string;
  home: string;
  etc: string;
  sudo: boolean;
  systemd: boolean;
  /** Whether the user's systemd manager runs. A process reaches it only with XDG_RUNTIME_DIR. */
  userBus: boolean;
  /** The environment the process under test inherits, as `process.env` is for the real Host. */
  env: Record<string, string>;
  /** Whether `/run/user/1000`, where the user's manager answers, exists. */
  runUserDir: boolean;
  linger: boolean;
  latest: string | undefined;
  git: Map<string, string[]>;
  /** How the process under test was started, `SELF` unless a test models a compiled devbox. */
  self: readonly string[];
  /**
   * The short commit `git rev-parse --short HEAD` prints in the checkout `SELF` runs from, or null
   * where git cannot read it.
   */
  head: string | null;
  /** The units systemd knows, keyed `<scope>:<unit>`. */
  units: Map<string, UnitState>;
  /**
   * The processes in a unit's control group besides its main one, keyed `<scope>:<unit>`, such as a
   * `devbox up` the spoke started. As systemd does, stopping or restarting the unit ends them,
   * unless its unit file says `KillMode=process`.
   */
  cgroups: Map<string, number[]>;
  processes: Proc[];
  /**
   * The programs in the system's own directories, such as `/usr/bin`. `which` finds one of these
   * while a directory outside the fake machine is on its PATH, and finds any other program by its
   * file in a directory of the fake machine's that is on PATH, as mise's shims are once
   * `env.PATH` names them. With `outside`, a PATH entry at or under that directory does not count.
   */
  binaries: Set<string>;
  calls: (readonly string[])[];
  probes: { readonly address: string; readonly port: number }[];
  /** URL to the body it answers with 200. Any other URL does not answer. */
  pages: Map<string, string>;
  fetches: string[];
  posts: Posted[];
  /** Whether a webhook answers. */
  webhookUp: boolean;
  /**
   * How a POST is answered, when not the way a webhook is: false is no answer, true a 200 with an
   * empty body, a string the body of a 200, and an Answer that status and body.
   */
  answerPost: (posted: Posted) => PostReply | boolean | undefined;
  /** Answers `http.request`, by default with nothing, as if no server answered. */
  answer: (url: string, request: Request) => Answer | undefined;
  /** How long each `http.request` waits before it is answered. Its caller gives it up a moment late. */
  answerMs: number;
  /** Every `http.request`, in order. */
  requests: ({ readonly url: string } & Request)[];
  /** Every socket dialed, in order. */
  sockets: FakeSocket[];
  /** Plays the hub when a socket is dialed. By default nothing answers, and nothing ends. */
  onDial: (socket: FakeSocket) => void;
  rexServers: Map<string, FakeRexApi>;
  platform: string;
  /** `process.arch` on the fake machine. */
  arch: string;
  rex: FakeRex;
  vitals: Vitals;
  /** The bytes of each filesystem `statfs` can read, by where it is mounted. */
  disks: Map<string, DiskBytes>;
  /** The mounts whose `statfs` never returns, as a network share that hangs. */
  hungDisks: Set<string>;
  /** The uid of the process under test, 0 for root. */
  uid: number;
  /**
   * Each file given to another user with `lchown`, to whom, and the permission bits it had when it
   * was given. A file that is not there is not given.
   */
  owners: Map<
    string,
    { readonly uid: number; readonly gid: number; readonly mode: number }
  >;
  /** The directories vitals were asked for. */
  vitalsAsked: string[];
  runs: {
    argv: readonly string[];
    env: Readonly<Record<string, string>> | undefined;
    timeoutMs: number | undefined;
  }[];
  stdin: Map<string, string>;
  /** Agent and app binaries whose installer exits non-zero. */
  brokenInstallers: Set<string>;
  /**
   * What `mise use` has added, such as `node@lts`. `mise` itself is there once a test writes
   * `<data>/.local/bin/mise`. Like the real one, it puts each version in a directory under
   * `$MISE_DATA_DIR/installs`, and names each tool under `[tools]` in the file `--path` gives, or
   * for `--global` in the global file that declares it. `--global` refuses names that would land
   * in two global files, as mise 2026.12 does once a user keeps one in `conf.d`. `mise unuse`
   * takes the name out of the files it is given and, as the real one prunes a version no config
   * uses, deletes its directory once no global file names it.
   */
  mise: Set<string>;
  /** What `mise registry --json` prints: the tools mise knows, each name of one in a row of its own. */
  miseRegistry: string;
  /**
   * The skills `npx skills` put on the agents, by name. As the real one does, it copies each one into
   * `$CLAUDE_CONFIG_DIR/skills` for Claude Code and into `~/.agents/skills` for every other agent,
   * over whatever stands there, and leaves out a name the repo does not hold as long as it holds
   * another that was named. `remove` takes the copies away. With `--project` it writes to the folder
   * it runs in, and nowhere else.
   */
  skills: Set<string>;
  /** The repo each skill came from, as `npx skills` records it in its lock: `owner/name`. */
  skillLock: Map<string, string>;
  /**
   * The skills each repo on GitHub holds, by `owner/name` in lower case. A repo not listed holds
   * the one skill named after it, as agent-browser's and Board's do.
   */
  repos: Map<string, readonly string[]>;
  /** Orca's published sums do not match its tarball. */
  orcaTampered: boolean;
  /** What `node --version` prints, or null for a machine with no node. */
  node: string | null;
  /** The version `npm view @vercel/board version` answers, or null when npm does not answer. */
  boardLatest: string | null;
  /** Whether `vb serve` stays up once systemctl starts it. */
  boardStays: boolean;
  /** Whether Orca's server stays up once systemctl starts it. */
  orcaStays: boolean;
  /**
   * The version Capy's `latest` file names and its installer installs, or null when neither
   * answers. The fake installer, as the real one, links `~/.capy/bin/capy` to a version under
   * `~/.capy/dock-install`. The real one appends a line to the shell profile unless it is told
   * `--no-modify-path`, and that profile is a link into devbox's checkout, so the fake refuses to
   * run without it. The fake `capy dock service install`, as Capy's, refuses a machine with no
   * `~/.capy/dock/credential.json`, which is one that is not paired, and one whose user manager
   * does not answer. Otherwise it writes `capy-dock.service`, enables it and starts it, and
   * `service uninstall` stops the unit and deletes its file.
   */
  capyLatest: string | null;
  /** Another program answers on Board's port, so `vb serve` exits as soon as it starts. */
  boardPortHeld: boolean;
  respond: (
    argv: readonly string[],
    env?: Readonly<Record<string, string>>
  ) => Ran | undefined;
  /** What `respond` is, for a command that takes a while, such as one that runs another in here. */
  respondLater: (
    argv: readonly string[],
    env?: Readonly<Record<string, string>>
  ) => Effect.Effect<Ran> | undefined;
  /** The id of the process under test. A test lists it in `processes` to model it as running. */
  pid: number;
  nextPid: number;
  /** Every command started detached, in order, with what it adds to its environment, where it logs and where it records its exit. */
  detached: {
    readonly pid: number;
    readonly argv: readonly string[];
    readonly env: Readonly<Record<string, string>>;
    readonly log: string;
    readonly exit: string | undefined;
    /** What it read as its input, from the file it was given, or undefined with none. */
    readonly input: string | undefined;
  }[];
  host: Host["Service"];
  http: Http["Service"];
}

const upTo = (text: string, limit: number) =>
  Buffer.from(text).subarray(0, limit).toString();

/** What a command that worked, and wrote `stdout`, answers. */
export const ok = (stdout = "") =>
  ({ stdout, code: 0, stderr: "" }) satisfies Ran;

const fail = (code = 1, stderr = "") =>
  ({ code, stderr, stdout: "" }) satisfies Ran;

const installerScript = (bin: string) => `#!/bin/bash\n# installs ${bin}\n`;

const isDanglingLink = (file: string) =>
  !existsSync(file) &&
  lstatSync(file, { throwIfNoEntry: false })?.isSymbolicLink() === true;

const writeBin = (dir: string, bin: string) => {
  const file = path.join(dir, bin);
  mkdirSync(dir, { recursive: true });

  if (isDanglingLink(file)) {
    rmSync(file);
  }

  writeFileSync(file, "");
};

export const SELF = [
  "/opt/bun",
  "/opt/devbox/packages/cli/src/cli.ts",
] as const;

/** `SELF` as a unit's `ExecStart=` starts it, with no `.env` and no `bunfig.toml` of the home. */
export const UNIT_SELF =
  "/opt/bun --no-env-file --config=/dev/null /opt/devbox/packages/cli/src/cli.ts";

/** The checkout `SELF` runs from. */
export const CHECKOUT = "/opt/devbox";

type Machine = Omit<FakeMachine, "host" | "http">;

type Tool = (
  m: Machine,
  args: readonly string[],
  stdin: string | undefined,
  env: Readonly<Record<string, string>>,
  command: string,
  cwd: string | undefined
) => Ran | undefined;

const REX_SCRIPT = "#!/bin/sh\n# installs Rex from pkgs.superlogical.com\n";

const HERDR_SCRIPT = "#!/bin/sh\n# installs herdr from herdr.dev\n";

const CAPY = "https://downloads.capy.ai/stable/dock/";

const CAPY_SCRIPT = "#!/bin/sh\n# installs capy dock from downloads.capy.ai\n";

const ORCA = "https://github.com/stablyai/orca/releases/latest/download/";

const orcaTarball = (arch: string) => `fake orca-server for linux-${arch}\n`;

const sha256 = (text: string) =>
  createHash("sha256").update(text).digest("hex");

const orcaDownload = (m: Machine, file: string, asset: string) => {
  const arch = /^orca-server-linux-(?<arch>x64|arm64)\.tar\.gz$/u.exec(asset)
    ?.groups?.arch;

  if (asset === "orca-server-sha256sums.txt") {
    writeFileSync(
      file,
      ["x64", "arm64"]
        .map(
          (a) =>
            `${m.orcaTampered ? sha256("tampered") : sha256(orcaTarball(a))}  orca-server-linux-${a}.tar.gz\n`
        )
        .join("")
    );

    return ok();
  }

  if (arch === undefined) {
    return fail(22, `fake host: no ${ORCA}${asset}`);
  }

  writeFileSync(file, orcaTarball(arch));

  return ok();
};

const curl: Tool = (m, args) => {
  const url = args.at(-1);
  const output = args.indexOf("-o");

  if (url !== undefined && url.startsWith(ORCA) && output !== -1) {
    return orcaDownload(m, args[output + 1] ?? "", url.slice(ORCA.length));
  }

  if (url === "https://pkgs.superlogical.com/rex/install.sh") {
    return ok(REX_SCRIPT);
  }

  if (url === "https://herdr.dev/install.sh") {
    return ok(HERDR_SCRIPT);
  }

  if (url === `${CAPY}install.sh`) {
    return ok(CAPY_SCRIPT);
  }

  if (url === `${CAPY}latest`) {
    return m.capyLatest === null
      ? fail(22, "curl: (22) The requested URL returned error: 503")
      : ok(`${m.capyLatest}\n`);
  }

  const agent = AGENTS.find(
    (a) => a.install._tag === "Script" && a.install.url === url
  );

  return agent
    ? ok(installerScript(agent.bin))
    : fail(22, `fake host: no ${url}`);
};

const tee: Tool = (_, args, stdin) => {
  const [file] = args;

  if (file === undefined) {
    return fail(1, "fake host: tee needs a file");
  }

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, stdin ?? "");

  return ok(stdin);
};

const rm: Tool = (_, args) => {
  const force = args.includes("-f");

  for (const file of args.filter((arg) => !arg.startsWith("-"))) {
    if (!existsSync(file) && !force) {
      return fail(1, `rm: cannot remove '${file}': No such file or directory`);
    }

    rmSync(file, { force: true });
  }

  return ok();
};

const ps: Tool = (m, args) => {
  const pid = Number(args[args.indexOf("-p") + 1]);

  if (args.join(" ") !== `-o unit=,uunit= -p ${pid}`) {
    return;
  }

  if (!m.processes.some((p) => p.pid === pid)) {
    return fail(1, "");
  }

  const key = [...m.cgroups].find(([, pids]) => pids.includes(pid))?.[0];
  const [scope, unit] = key?.split(":") ?? [];

  if (scope === "system") {
    return ok(`${unit} -\n`);
  }

  return ok(`user@1000.service ${unit ?? "-"}\n`);
};

const bash: Tool = (m, _, stdin, env) => {
  const installs = /# installs (?<bin>\S+)/u.exec(stdin ?? "")?.groups?.bin;

  if (installs === undefined || env.HOME === undefined) {
    return fail(1, "fake host: bash");
  }

  if (m.brokenInstallers.has(installs)) {
    return fail(1, `${installs}: install failed`);
  }

  writeBin(path.join(env.HOME, ".local", "bin"), installs);

  return installs === "devin" ? fail(1, "Error: Login canceled") : ok();
};

const ITS_OWN_HASH = new Set([
  "hash-object",
  "init",
  "update-index",
  "write-tree",
]);

const git: Tool = (m, args, stdin, env, _command, cwd) => {
  if (args.join(" ") === `-C ${CHECKOUT} rev-parse --short HEAD`) {
    return m.head === null
      ? fail(128, "fatal: not a git repository")
      : ok(`${m.head}\n`);
  }

  const [sub = "", , op, key, value] = args;

  if (ITS_OWN_HASH.has(sub) && env.GIT_DIR !== undefined) {
    const ran = Bun.spawnSync(["git", ...args], {
      cwd,
      env: { ...env, PATH: process.env.PATH },
      stdin: Buffer.from(stdin ?? ""),
    });

    return {
      code: ran.exitCode,
      stderr: ran.stderr.toString(),
      stdout: ran.stdout.toString(),
    };
  }

  if (sub !== "config" || key === undefined) {
    return;
  }

  const values = m.git.get(key) ?? [];

  if (op === "--get-all") {
    return values.length === 0
      ? fail(1)
      : ok(values.map((v) => `${v}\n`).join(""));
  }

  if (op === "--unset-all") {
    return m.git.delete(key) ? ok() : fail(5);
  }

  if (op === "--add" && value !== undefined) {
    m.git.set(key, [...values, value]);

    return ok();
  }
};

const npmInstall = (m: Machine, args: readonly string[]) => {
  const prefix = args[args.indexOf("--prefix") + 1];
  const target = args.at(-1);

  if (prefix === undefined || target === undefined) {
    return fail(1, "fake host: npm install needs a prefix and a package");
  }

  const board = /^@vercel\/board@(?<version>.+)$/u.exec(target)?.groups
    ?.version;

  if (board !== undefined) {
    if (m.brokenInstallers.has("board")) {
      return fail(1, "board: install failed");
    }

    writeBin(path.join(prefix, "bin"), "vb");
    writeBin(path.join(prefix, "bin"), "board");

    const pkg = path.join(
      prefix,
      "lib/node_modules/@vercel/board/package.json"
    );

    mkdirSync(path.dirname(pkg), { recursive: true });
    writeFileSync(
      pkg,
      JSON.stringify({ name: "@vercel/board", version: board })
    );

    return ok();
  }

  if (target === "agent-browser@latest") {
    if (m.brokenInstallers.has("agent-browser")) {
      return fail(1, "agent-browser: install failed");
    }

    writeBin(path.join(prefix, "bin"), "agent-browser");

    return ok();
  }

  const agent = AGENTS.find(
    (a) => a.install._tag === "Npm" && target === `${a.install.pkg}@latest`
  );

  if (agent) {
    if (m.brokenInstallers.has(agent.bin)) {
      return fail(1, `${agent.bin}: install failed`);
    }

    writeBin(path.join(prefix, "bin"), agent.bin);

    return ok();
  }

  const version = target.replace(/^t3@/u, "");
  const pkg = path.join(prefix, "lib", "node_modules", "t3", "package.json");
  mkdirSync(path.dirname(pkg), { recursive: true });
  writeFileSync(pkg, JSON.stringify({ name: "t3", version }));

  return ok();
};

const binsOf = (pkg: string) => {
  if (pkg === "@vercel/board") {
    return ["vb", "board"];
  }

  const agent = AGENTS.find(
    (a) => a.install._tag === "Npm" && a.install.pkg === pkg
  );

  return [agent?.bin ?? pkg];
};

const npmRemove = (args: readonly string[]) => {
  const prefix = args[args.indexOf("--prefix") + 1];
  const pkg = args.at(-1);

  if (prefix === undefined || pkg === undefined) {
    return fail(1, "fake host: npm rm needs a prefix and a package");
  }

  rmSync(path.join(prefix, "lib", "node_modules", pkg), {
    force: true,
    recursive: true,
  });

  for (const bin of binsOf(pkg)) {
    rmSync(path.join(prefix, "bin", bin), { force: true });
  }

  return ok();
};

const npm: Tool = (m, args) => {
  if (args[0] === "view") {
    const latest =
      (args[1] === "@vercel/board" ? m.boardLatest : m.latest) ?? null;

    return latest === null ? fail(1) : ok(`${latest}\n`);
  }

  if (args[0] === "install") {
    return npmInstall(m, args);
  }

  if (args[0] === "rm" || args[0] === "uninstall") {
    return npmRemove(args);
  }
};

const NO_BUS =
  "Failed to connect to user scope bus via local transport: No such file or directory";

const exitsAtStart = (m: Machine, unit: string | undefined) => {
  if (unit === "devbox-board.service") {
    return !m.boardStays || m.boardPortHeld;
  }

  return unit === "orca-serve.service" && !m.orcaStays;
};

const unitFileOf = (m: Machine, scope: "system" | "user", unit: string) =>
  scope === "system"
    ? path.join(m.etc, "systemd", "system", unit)
    : path.join(m.home, ".config", "systemd", "user", unit);

const stopGroup = (m: Machine, scope: "system" | "user", unit: string) => {
  const file = unitFileOf(m, scope, unit);
  const key = `${scope}:${unit}`;

  if (
    existsSync(file) &&
    readFileSync(file, "utf-8").split("\n").includes("KillMode=process")
  ) {
    return;
  }

  const group = new Set(m.cgroups.get(key));
  m.processes = m.processes.filter((p) => !group.has(p.pid));
  m.cgroups.delete(key);
};

const disable = (
  m: Machine,
  scope: "system" | "user",
  args: readonly string[]
) => {
  for (const name of args.filter((arg) => !arg.startsWith("-"))) {
    m.units.set(`${scope}:${name}`, { active: false, enabled: false });

    if (scope === "user" && (name === "rex.socket" || name === "rex.service")) {
      m.rex.server = null;
    }
  }

  return ok();
};

const enabledIn = (m: Machine, scope: "system" | "user") =>
  [...m.units]
    .flatMap(([key, { enabled }]) =>
      enabled && key.startsWith(`${scope}:`)
        ? [`${key.slice(scope.length + 1)} enabled enabled\n`]
        : []
    )
    .join("");

const activeStateOf = (state: UnitState | undefined) => {
  if (state?.active === true) {
    return "active";
  }

  return state?.failed === true ? "failed" : "inactive";
};

const unitVerb = (
  m: Machine,
  scope: "system" | "user",
  verb: string | undefined,
  unit: string | undefined
) => {
  const key = `${scope}:${unit}`;
  const state = m.units.get(key) ?? { active: false, enabled: false };

  if (verb === "list-unit-files") {
    return ok(enabledIn(m, scope));
  }

  if (verb === "is-active") {
    return ok(`${activeStateOf(state)}\n`);
  }

  if (verb === "is-enabled") {
    return ok(state.enabled ? "enabled\n" : "disabled\n");
  }

  if (verb === "daemon-reload") {
    return ok();
  }

  if (verb === "enable") {
    m.units.set(key, { ...state, enabled: true });

    return ok();
  }

  if (verb === "try-restart" && !state.active) {
    return ok();
  }

  if ((verb === "restart" || verb === "try-restart") && unit !== undefined) {
    stopGroup(m, scope, unit);
  }

  if (verb === "start" || verb === "restart" || verb === "try-restart") {
    m.units.set(key, { ...state, active: !exitsAtStart(m, unit) });

    return ok();
  }
};

const SUB_STATE = new Map([
  ["active", "running"],
  ["failed", "failed"],
]);

const SHOWN: readonly (readonly [
  string,
  (m: Machine, scope: "system" | "user", unit: string) => string,
])[] = [
  ["Id", (_, __, unit) => unit],
  [
    "LoadState",
    (m, scope, unit) =>
      existsSync(unitFileOf(m, scope, unit)) ||
      m.units.get(`${scope}:${unit}`)?.active === true
        ? "loaded"
        : "not-found",
  ],
  [
    "ActiveState",
    (m, scope, unit) => activeStateOf(m.units.get(`${scope}:${unit}`)),
  ],
  [
    "NRestarts",
    (m, scope, unit) => String(m.units.get(`${scope}:${unit}`)?.restarts ?? 0),
  ],
  [
    "SubState",
    (m, scope, unit) => {
      const state = m.units.get(`${scope}:${unit}`);

      return state?.sub ?? SUB_STATE.get(activeStateOf(state)) ?? "dead";
    },
  ],
  [
    "Type",
    (m, scope, unit) => {
      const state = m.units.get(`${scope}:${unit}`);

      return state === undefined ? "" : (state.type ?? "simple");
    },
  ],
];

const show = (
  m: Machine,
  scope: "system" | "user",
  args: readonly string[]
) => {
  const units = args.filter((arg) => !arg.startsWith("-"));

  const asked = new Set(
    args
      .filter((arg) => arg.startsWith("--property="))
      .flatMap((arg) => arg.slice("--property=".length).split(","))
  );

  return ok(
    units
      .map((unit) =>
        [
          ...SHOWN.flatMap(([name, read]) =>
            asked.has(name) ? [`${name}=${read(m, scope, unit)}`] : []
          ),
          "",
        ].join("\n")
      )
      .join("\n")
  );
};

const systemctl: Tool = (m, args, _, env) => {
  const user = args[0] === "--user";
  const scope = user ? "user" : "system";
  const [verb, ...named] = user ? args.slice(1) : args;
  const [unit] = named[0] === "--" ? named.slice(1) : named;

  if (user && (!m.userBus || env.XDG_RUNTIME_DIR === undefined)) {
    return fail(1, NO_BUS);
  }

  if (verb === "show-environment") {
    return ok("PATH=/usr/bin\n");
  }

  if (verb === "cat") {
    return rexCat(m);
  }

  if (verb === "disable") {
    return disable(m, scope, user ? args.slice(2) : args.slice(1));
  }

  if (verb === "show") {
    return show(m, scope, user ? args.slice(2) : args.slice(1));
  }

  return unitVerb(m, scope, verb, unit);
};

/**
 * The unit the fake `t3 service install --base-dir <dir>` writes, as T3 does: it pins the CLI's
 * version and sets `T3CODE_HOME`. The fake changes nothing when that unit is in place and running.
 * Otherwise it writes the unit, enables it and restarts it, and on a first install it writes
 * `T3CODE_LAN=false` to `<dir>/service.env` unless that file already chooses a network. The fake
 * `t3 service uninstall`, as T3's, disables and stops the unit and deletes this file when it is
 * there, and leaves the unit's drop-ins and `service.env` alone. When the unit serves another base
 * dir it leaves the unit in place, says so, and still exits 0.
 */
export const t3ServiceUnit = (baseDir: string, version: string) =>
  [
    "[Unit]",
    "Description=T3 Code server",
    "",
    "[Service]",
    "WorkingDirectory=%h",
    `Environment=T3CODE_HOME=${baseDir}`,
    `ExecStart=${baseDir}/runtime/versions/${version}/bin/t3 __service-launcher`,
    "Restart=always",
    "",
    "[Install]",
    "WantedBy=default.target",
    "",
  ].join("\n");

const T3Package = Schema.Struct({ version: Schema.String });

const t3Uninstall = (m: Machine, baseDir: string) => {
  const unit = unitFileOf(m, "user", "t3code.service");

  if (!existsSync(unit)) {
    return ok("T3 Code service is not installed.\n");
  }

  const serves = /^Environment=T3CODE_HOME=(?<home>.*)$/mu.exec(
    readFileSync(unit, "utf-8")
  )?.groups?.home;

  if (serves !== undefined && serves !== baseDir) {
    return ok(`The T3 Code service serves ${serves}, so it was not removed.\n`);
  }

  stopGroup(m, "user", "t3code.service");
  m.units.set("user:t3code.service", { active: false, enabled: false });
  rmSync(unit);

  return ok("Removed the T3 Code service.\n");
};

const t3: Tool = (m, args, _, __, command) => {
  const baseDir = args[args.indexOf("--base-dir") + 1];

  if (args[0] !== "service" || baseDir === undefined) {
    return;
  }

  if (args[1] === "uninstall") {
    return t3Uninstall(m, baseDir);
  }

  if (args[1] !== "install") {
    return;
  }

  const pkg = path.join(
    path.dirname(command),
    "..",
    "lib",
    "node_modules",
    "t3",
    "package.json"
  );

  if (!existsSync(pkg)) {
    return fail(127, `fake host: no ${command}`);
  }

  const { version } = readJson(T3Package, readFileSync(pkg, "utf-8"));

  const unit = path.join(m.home, ".config/systemd/user/t3code.service");
  const content = t3ServiceUnit(baseDir, version);
  const state = m.units.get("user:t3code.service");

  if (
    existsSync(unit) &&
    readFileSync(unit, "utf-8") === content &&
    state?.active === true &&
    state.enabled
  ) {
    return ok(`T3 Code service is already installed with t3@${version}\n`);
  }

  const serviceEnv = path.join(baseDir, "service.env");

  if (!existsSync(unit) && !existsSync(serviceEnv)) {
    mkdirSync(baseDir, { recursive: true });
    writeFileSync(serviceEnv, "T3CODE_LAN=false\n");
  }

  mkdirSync(path.dirname(unit), { recursive: true });
  writeFileSync(unit, content);
  m.units.set("user:t3code.service", { active: true, enabled: true });

  return ok(`Service installed · t3@${version}\n`);
};

const rexUnit = (bin: string) =>
  [
    "[Unit]",
    "Description=Rex Personal Server",
    "[Service]",
    "Type=notify",
    "# To change the server's options, clear ExecStart and set it again:",
    "#   ExecStart=/usr/bin/rex server run --log-format text --block-dir %h/rex-blocks",
    "Environment=GODEBUG=",
    `ExecStart=${bin} server run --log-format text`,
    "Restart=on-failure",
    "",
  ].join("\n");

const rexUserUnit = (m: Machine) =>
  path.join(m.home, ".config/systemd/user/rex.service");

const rexBaseUnit = (m: Machine) => {
  if (m.rex.installed === "package") {
    return [
      {
        file: "/usr/lib/systemd/user/rex.service",
        text: rexUnit("/usr/bin/rex"),
      },
    ];
  }

  if (existsSync(rexUserUnit(m))) {
    return [
      { file: rexUserUnit(m), text: readFileSync(rexUserUnit(m), "utf-8") },
    ];
  }

  return [];
};

const rexUnitFiles = (m: Machine) => {
  const unit = rexBaseUnit(m);
  const dir = `${rexUserUnit(m)}.d`;

  const dropIns = existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.endsWith(".conf"))
        .toSorted()
        .map((name) => ({
          file: path.join(dir, name),
          text: readFileSync(path.join(dir, name), "utf-8"),
        }))
    : [];

  return unit.length === 0 ? [] : [...unit, ...dropIns];
};

const rexCat = (m: Machine) => {
  const files = rexUnitFiles(m);

  return files.length === 0
    ? fail(1, "No files found for rex.service.")
    : ok(files.map(({ file, text }) => `# ${file}\n${text}\n`).join("\n"));
};

const rexCommand = (m: Machine) =>
  (
    rexUnitFiles(m)
      .flatMap(({ text }) => text.split("\n"))
      .findLast((line) => line.startsWith("ExecStart=")) ?? ""
  )
    .slice("ExecStart=".length)
    .split(" ");

const tailscaleAtStart = (m: Machine, argv: readonly string[]) => {
  if (!argv.includes("--tailscale")) {
    return "disabled";
  }

  return m.rex.enrolled ? "running" : "needs_login";
};

const rexServer = (m: Machine) => {
  if (
    m.rex.server === null &&
    m.units.get("user:rex.socket")?.active === true
  ) {
    const argv = rexCommand(m);
    const named = argv.indexOf("--tailscale-hostname");

    m.rex.starts += 1;
    m.rex.server = {
      tailscale: tailscaleAtStart(m, argv),
      hostname: named === -1 ? "rex" : (argv[named + 1] ?? ""),
    };
    m.units.set("user:rex.service", { active: true, enabled: false });
  }

  return m.rex.server;
};

interface RexTailscaleStatus {
  state: FakeRexServer["tailscale"];
  allow_tailnet_members: boolean;
  auth_url?: string;
  dns_name?: string;
  https?: { state: string; url: string };
}

const rexStatus = (server: FakeRexServer) => {
  const tailscale: RexTailscaleStatus = {
    state: server.tailscale,
    allow_tailnet_members: false,
  };

  if (server.tailscale === "needs_login") {
    tailscale.auth_url = REX_LOGIN;
  }

  if (server.tailscale === "running") {
    tailscale.dns_name = `${server.hostname}.tail1234.ts.net`;
    tailscale.https = {
      state: "available",
      url: `https://${server.hostname}.tail1234.ts.net`,
    };
  }

  return JSON.stringify({
    pid: 4242,
    exit_empty: false,
    session_count: 1,
    tailscale,
  });
};

const rexServerInstall = (m: Machine, bin: string) => {
  if (m.rex.installed === "user") {
    mkdirSync(path.dirname(rexUserUnit(m)), { recursive: true });
    writeFileSync(rexUserUnit(m), rexUnit(bin));
  }

  m.units.set("user:rex.socket", { active: true, enabled: true });
  m.linger = true;

  return ok(`systemctl --user enable --now rex.socket\n`);
};

const rex: Tool = (m, args, stdin, _, command) => {
  const [noun, verb, ...rest] = args;

  if (noun !== "server") {
    return;
  }

  if (verb === "install") {
    return rexServerInstall(m, command);
  }

  const server = rexServer(m);

  if (verb === "status") {
    return server === null
      ? fail(1, "Error: rex server is not running\n")
      : ok(`${rexStatus(server)}\n`);
  }

  if (verb === "tailscale" && rest[0] === "on" && server !== null) {
    const key = rest[rest.indexOf("--auth-key-file") + 1];
    const hostname = rest[rest.indexOf("--hostname") + 1];

    if (server.tailscale !== "disabled") {
      return ok();
    }

    if (
      rest.includes("--auth-key-file") &&
      key !== undefined &&
      (key === "-" ? stdin !== undefined : existsSync(key))
    ) {
      m.rex.enrolled = true;
    }

    server.tailscale = m.rex.enrolled ? "running" : "needs_login";
    server.hostname = hostname ?? server.hostname;

    return ok();
  }
};

const capyInstaller = (m: Machine, args: readonly string[]) => {
  if (m.brokenInstallers.has("capy") || m.capyLatest === null) {
    return fail(1, "capy dock install: download failed");
  }

  if (!args.includes("--no-modify-path")) {
    return fail(1, "fake host: capy's installer would edit the shell profile");
  }

  const installed = path.join(m.home, ".capy", "dock-install", m.capyLatest);
  writeBin(path.join(installed, "bin"), "capy");
  writeBin(path.join(m.home, ".capy", "bin"), "capy");
  writeFileSync(path.join(m.home, ".capy", "bin", "capy"), m.capyLatest);

  return ok(`Installed capy dock ${m.capyLatest}\n`);
};

const sh: Tool = (m, args, stdin, env) => {
  if (stdin === CAPY_SCRIPT) {
    return capyInstaller(m, args);
  }

  if (stdin === HERDR_SCRIPT) {
    if (m.brokenInstallers.has("herdr")) {
      return fail(1, "herdr: install failed");
    }

    writeBin(path.join(m.home, ".local", "bin"), "herdr");

    return ok();
  }

  if (stdin !== REX_SCRIPT || !args.includes("--user")) {
    return fail(1, "fake host: sh");
  }

  const bin = path.join(m.home, ".local", "bin", "rex");
  writeBin(path.dirname(bin), "rex");
  m.rex.installed = "user";

  return m.userBus && env.XDG_RUNTIME_DIR !== undefined
    ? rexServerInstall(m, bin)
    : ok();
};

const loginctl: Tool = (m, args) => {
  if (args[0] === "show-user") {
    return ok(`Linger=${m.linger ? "yes" : "no"}\n`);
  }

  if (args[0] === "enable-linger") {
    m.linger = true;

    return ok();
  }
};

const tar: Tool = (_, args) => {
  const archive = args[args.indexOf("-xzf") + 1] ?? "";
  const dir = args[args.indexOf("-C") + 1] ?? "";

  if (
    !args.includes("--strip-components=1") ||
    !existsSync(archive) ||
    !readFileSync(archive, "utf-8").startsWith("fake orca-server")
  ) {
    return fail(2, "fake host: tar");
  }

  writeBin(path.join(dir, "bin"), "orca-ide");

  return ok();
};

const orcaIde: Tool = (m, args, _, __, command) => {
  if (args.join(" ") === `serve service install --command ${command}`) {
    m.units.set("user:orca-serve.service", { active: true, enabled: true });

    return ok("Installed orca-serve.service.\n");
  }

  if (args.join(" ") === "serve service uninstall") {
    m.units.set("user:orca-serve.service", { active: false, enabled: false });

    return ok("Uninstalled orca-serve.service.\n");
  }
};

const capyTool: Tool = (m, args, _, env, command) => {
  const unit = path.join(m.home, ".config/systemd/user/capy-dock.service");
  const key = "user:capy-dock.service";

  if (args.join(" ") === "dock version") {
    return ok(`${readFileSync(command, "utf-8")}\n`);
  }

  if (args.join(" ") === "dock service install") {
    if (!existsSync(path.join(m.home, ".capy/dock/credential.json"))) {
      return fail(
        1,
        "agent has no paired dock. Run capy dock in a terminal once to pair this machine, then install the service."
      );
    }

    if (!m.userBus || env.XDG_RUNTIME_DIR === undefined) {
      return fail(1, "The systemd user manager for agent is not running");
    }

    mkdirSync(path.dirname(unit), { recursive: true });
    writeFileSync(unit, `[Service]\nExecStart=${command} dock\n`);
    m.units.set(key, { active: true, enabled: true });

    return ok("The dock runs as a service and restarts if it stops\n");
  }

  if (args.join(" ") === "dock service uninstall") {
    rmSync(unit, { force: true });
    m.units.set(key, { active: false, enabled: false });

    return ok("Stopped the dock\n");
  }
};

const herdrTool: Tool = (_, args) =>
  args[0] === "--version" ? ok("herdr 0.4.1\n") : undefined;

export const FAKE_CHROME = "chrome-158.0.8127.91";

const agentBrowser: Tool = (m, args, __, env) => {
  if (args[0] === "--version") {
    return ok("agent-browser 0.45.0\n");
  }

  if (args[0] === "install" && m.arch === "arm64") {
    return fail(1, "✗ Chrome for Testing does not provide Linux ARM64 builds.");
  }

  if (args[0] === "install" && env.HOME !== undefined) {
    writeBin(
      path.join(
        env.HOME,
        ".agent-browser/browsers",
        FAKE_CHROME,
        "chrome-linux64"
      ),
      "chrome"
    );

    return ok(`Chrome ${FAKE_CHROME} installed successfully\n`);
  }
};

const miseConfigDir = (home: string, env: Readonly<Record<string, string>>) =>
  env.MISE_CONFIG_DIR ??
  path.join(env.XDG_CONFIG_HOME ?? path.join(home, ".config"), "mise");

const miseGlobalFiles = (dir: string) => {
  const confD = path.join(dir, "conf.d");

  const extra = existsSync(confD)
    ? readdirSync(confD)
        .filter((name) => name.endsWith(".toml"))
        .toSorted()
        .map((name) => path.join(confD, name))
    : [];

  return [path.join(dir, "config.toml"), ...extra];
};

const miseNamed = (file: string) =>
  existsSync(file)
    ? readFileSync(file, "utf-8")
        .split("\n")
        .flatMap((line) => {
          const found = /^"?(?<name>[\w.-]+)"? = "(?<version>[^"]*)"/u.exec(
            line
          );

          return found?.groups === undefined
            ? []
            : [[found.groups.name ?? "", found.groups.version ?? ""] as const];
        })
    : [];

const writeNamed = (
  file: string,
  named: Iterable<readonly [string, string]>
) => {
  const lines = [...named].map(
    ([name, version]) =>
      `${name.includes(".") ? JSON.stringify(name) : name} = "${version}"\n`
  );

  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, `[tools]\n${lines.join("")}`);
};

const installsDir = (name: string) => name.replaceAll(".", "-");

const specName = (spec: string) => spec.split("@")[0] ?? spec;

const globalTarget = (dir: string, names: readonly string[]) => {
  const files = miseGlobalFiles(dir);
  const own = path.join(dir, "config.toml");

  const targets = new Set(
    names.map(
      (name) =>
        files.find((file) => miseNamed(file).some(([tool]) => tool === name)) ??
        own
    )
  );

  return targets.size === 1
    ? { file: [...targets][0] ?? own }
    : {
        refused: `mise ERROR requested entries are declared in multiple global config files (${[...targets].join(", ")}); use --path to choose one\n`,
      };
};

const miseInstall = (
  m: Machine,
  specs: readonly string[],
  file: string,
  env: Readonly<Record<string, string>>
) => {
  if (m.brokenInstallers.has("mise")) {
    return fail();
  }

  const named = new Map<string, string>(miseNamed(file));

  for (const spec of specs) {
    m.mise.add(spec);
    const [name = spec, version = "latest"] = spec.split("@");
    named.set(name, version);

    if (env.MISE_DATA_DIR !== undefined) {
      const installed = path.join(
        env.MISE_DATA_DIR,
        "installs",
        installsDir(name),
        "1.0.0"
      );

      if (!existsSync(installed)) {
        rmSync(installed, { force: true });
      }

      mkdirSync(installed, { recursive: true });
    }
  }

  writeNamed(file, named);

  return ok();
};

const miseUnuse = (
  m: Machine,
  name: string,
  files: readonly string[],
  dir: string,
  env: Readonly<Record<string, string>>
) => {
  for (const file of files.filter((one) =>
    miseNamed(one).some(([tool]) => tool === name)
  )) {
    writeNamed(
      file,
      miseNamed(file).filter(([tool]) => tool !== name)
    );
  }

  if (
    miseGlobalFiles(dir).some((file) =>
      miseNamed(file).some(([tool]) => tool === name)
    )
  ) {
    return ok();
  }

  for (const spec of m.mise) {
    if (specName(spec) === name) {
      m.mise.delete(spec);
    }
  }

  if (env.MISE_DATA_DIR !== undefined) {
    rmSync(path.join(env.MISE_DATA_DIR, "installs", installsDir(name)), {
      force: true,
      recursive: true,
    });
  }

  return ok();
};

const registryRow = (
  short: string,
  backend: string,
  aliases: readonly string[] = []
) => ({ short, aliases, backends: [backend], description: short });

const RIPGREP = "aqua:BurntSushi/ripgrep";
const NEOVIM = ["vfox:jdx/vfox-neovim", "aqua:neovim/neovim"];

/** Some of what mise 2026.12 carries: one tool with a second name, one that only a plugin installs, and one that a plugin installs first. */
export const MISE_REGISTRY = [
  registryRow("ag", "vfox:jdx/vfox-ag"),
  registryRow("jq", "aqua:jqlang/jq"),
  registryRow("llama.cpp", "github:ggml-org/llama.cpp"),
  { ...registryRow("neovim", ""), backends: NEOVIM },
  registryRow("node", "core:node"),
  registryRow("postgres", "conda:postgresql"),
  registryRow("prettier", "npm:prettier"),
  registryRow("rg", RIPGREP, ["rg"]),
  registryRow("ripgrep", RIPGREP, ["rg"]),
];

const mise: Tool = (m, args, _, env) => {
  if (args.join(" ") === "registry --json") {
    return ok(m.miseRegistry);
  }

  const dir = miseConfigDir(env.HOME ?? m.home, env);
  const [verb, scope, ...rest] = args;
  const pathGiven = scope === "--path" ? rest[0] : undefined;
  const words = scope === "--path" ? rest.slice(1) : rest;

  if (verb === "unuse" && words[0] !== undefined) {
    if (scope === "--global") {
      return miseUnuse(m, words[0], miseGlobalFiles(dir), dir, env);
    }

    if (pathGiven !== undefined) {
      return miseUnuse(m, words[0], [pathGiven], dir, env);
    }
  }

  if (verb === "use" && words[0] === "--yes") {
    const specs = words.slice(1);

    if (pathGiven !== undefined) {
      return miseInstall(m, specs, pathGiven, env);
    }

    if (scope === "--global") {
      const target = globalTarget(dir, specs.map(specName));

      return "refused" in target
        ? fail(1, target.refused)
        : miseInstall(m, specs, target.file, env);
    }
  }
};

const claudeSkills = (m: Machine, env: Readonly<Record<string, string>>) =>
  path.join(env.CLAUDE_CONFIG_DIR ?? path.join(m.home, ".claude"), "skills");

const sharedSkills = (m: Machine) => path.join(m.home, ".agents", "skills");

const LockFile = Schema.fromJsonString(
  Schema.Struct({ skills: Schema.Record(Schema.String, Schema.Json) })
);

const lockFile = (m: Machine) =>
  path.join(m.home, ".agents", ".skill-lock.json");

const isLockWhole = (m: Machine) =>
  !existsSync(lockFile(m)) ||
  Option.isSome(
    Schema.decodeUnknownOption(LockFile)(readFileSync(lockFile(m), "utf-8"))
  );

const withLock = (
  m: Machine,
  change: (skills: Map<string, typeof Schema.Json.Type>) => void
) => {
  const file = lockFile(m);

  const skills = new Map(
    existsSync(file)
      ? Object.entries(
          Schema.decodeUnknownSync(LockFile)(readFileSync(file, "utf-8")).skills
        )
      : []
  );

  change(skills);
  mkdirSync(path.dirname(file), { recursive: true });

  writeFileSync(
    file,
    JSON.stringify({ version: 3, skills: Object.fromEntries(skills) })
  );
};

/** What a skill holds that a repo on GitHub has. */
export const skillText = (repo: string, skill: string) =>
  `---\nname: ${skill}\ndescription: From ${repo}.\n---\n`;

/** The hash that the lock of `npx skills` keeps of a skill whose one file says `text`, where GitHub gave it none. */
export const lockedText = (text: string) =>
  createHash("sha256")
    .update(`SKILL.md\0${Buffer.byteLength(text)}\0${text}`)
    .digest("hex");

const putSkill = (dir: string, repo: string, skill: string) => {
  const folder = path.join(dir, skill);
  rmSync(folder, { force: true, recursive: true });
  mkdirSync(folder, { recursive: true });
  writeFileSync(path.join(folder, "SKILL.md"), skillText(repo, skill));
};

const valuesOf = (rest: readonly string[], flag: string) => {
  const after = rest.slice(rest.indexOf(flag) + 1);
  const end = after.findIndex((arg) => arg.startsWith("--"));

  return rest.includes(flag)
    ? after.slice(0, end === -1 ? after.length : end)
    : null;
};

const skillsAdd = (
  m: Machine,
  rest: readonly string[],
  env: Readonly<Record<string, string>>,
  cwd: string | undefined
) => {
  const source = (rest[0] ?? "")
    .replace(/^https:\/\/github\.com\//u, "")
    .replace(/\.git$/u, "");

  const held = m.repos.get(source.toLowerCase()) ?? [
    source.split("/").at(-1) ?? "",
  ];

  const asked = valuesOf(rest, "--skill");

  const named =
    asked === null ? held : asked.filter((skill) => held.includes(skill));

  if (named.length === 0) {
    return fail(
      1,
      `fake npx skills: ${source} has no skill ${(asked ?? []).join(", ")}`
    );
  }

  if (rest.includes("--project")) {
    if (cwd === undefined) {
      return fail(1, "fake npx skills: a project needs a folder");
    }

    for (const skill of named) {
      putSkill(path.join(cwd, ".agents", "skills"), source, skill);
    }

    writeFileSync(
      path.join(cwd, "skills-lock.json"),
      JSON.stringify({
        version: 1,
        skills: Object.fromEntries(
          named.map((skill) => [skill, { source, sourceType: "github" }])
        ),
      })
    );

    return ok();
  }

  if (!isLockWhole(m)) {
    return fail(1, "fake npx skills: SKILLS_INVALID_GLOBAL_LOCK");
  }

  const agents = valuesOf(rest, "--agent") ?? [];

  const dirs = [
    ...(agents.includes("claude-code") ? [claudeSkills(m, env)] : []),
    ...(agents.some((agent) => agent !== "claude-code")
      ? [sharedSkills(m)]
      : []),
  ];

  for (const skill of named) {
    m.skills.add(skill);
    m.skillLock.set(skill, source);

    for (const dir of dirs) {
      putSkill(dir, source, skill);
    }
  }

  withLock(m, (skills) => {
    for (const skill of named) {
      skills.set(skill, {
        source,
        skillFolderHash: lockedText(skillText(source, skill)),
        sourceType: "github",
      });
    }
  });

  return ok();
};

const skillsRemove = (
  m: Machine,
  rest: readonly string[],
  env: Readonly<Record<string, string>>
) => {
  if (!isLockWhole(m)) {
    return fail(1, "fake npx skills: SKILLS_INVALID_GLOBAL_LOCK");
  }

  for (const word of rest.filter((arg) => !arg.startsWith("-"))) {
    const gone = word.includes("/")
      ? [...m.skillLock].flatMap(([skill, from]) =>
          from === word ? [skill] : []
        )
      : [word];

    for (const skill of gone) {
      m.skills.delete(skill);
      m.skillLock.delete(skill);

      for (const dir of [claudeSkills(m, env), sharedSkills(m)]) {
        rmSync(path.join(dir, skill), { force: true, recursive: true });
      }
    }

    if (gone.length > 0) {
      withLock(m, (skills) => {
        for (const skill of gone) {
          skills.delete(skill);
        }
      });
    }
  }

  return ok();
};

const npxForgets = (m: Machine, [box = "", ...names]: readonly string[]) => {
  const lock = realpathSync(path.join(box, "state", "skills"));

  if (lock !== realpathSync(path.join(m.home, ".agents"))) {
    return fail(1, "fake npx skills: no such lock");
  }

  withLock(m, (skills) => {
    for (const name of names) {
      skills.delete(name);
      m.skillLock.delete(name);
      m.skills.delete(name);
    }
  });

  return ok();
};

const npx: Tool = (m, args, _stdin, env, _command, cwd) => {
  if (args.includes("devbox-forget")) {
    return npxForgets(m, args.slice(args.indexOf("devbox-forget") + 1));
  }

  if (args[1] !== "skills") {
    return;
  }

  const rest = args.slice(3);

  if (args[2] === "add") {
    return skillsAdd(m, rest, env, cwd);
  }

  if (args[2] === "remove") {
    return skillsRemove(m, rest, env);
  }
};

const node: Tool = (m, args) => {
  if (args[0] !== "--version") {
    return;
  }

  return m.node === null ? fail(127, "fake host: no node") : ok(`${m.node}\n`);
};

const getent: Tool = (m, args) => {
  const [database, name] = args;

  if (database !== "passwd" || name === undefined) {
    return;
  }

  const passwd = existsSync(path.join(m.etc, "passwd"))
    ? readFileSync(path.join(m.etc, "passwd"), "utf-8")
    : "";

  const entry = passwd.split("\n").find((line) => line.split(":")[0] === name);

  return entry === undefined ? fail(2) : ok(`${entry}\n`);
};

const TOOLS = new Map<string, Tool>([
  ["getent", getent],
  ["node", node],
  ["herdr", herdrTool],
  ["capy", capyTool],
  ["agent-browser", agentBrowser],
  ["npx", npx],
  ["mise", mise],
  ["tar", tar],
  ["orca-ide", orcaIde],
  ["true", () => ok()],
  ["curl", curl],
  ["bash", bash],
  ["tee", tee],
  ["rm", rm],
  ["ps", ps],
  ["git", git],
  ["npm", npm],
  ["systemctl", systemctl],
  ["loginctl", loginctl],
  ["t3", t3],
  ["rex", rex],
  ["sh", sh],
]);

const fakeSocket = (
  url: string,
  headers: Readonly<Record<string, string>>,
  listener: Listener
) => {
  let ended = false;

  const socket: FakeSocket = {
    url,
    headers,
    sent: [],
    closed: false,
    silent: false,
    onSent: constUndefined,
    open: listener.opened,
    frame: listener.frame,
    pong: () => {
      listener.ponged?.();
    },
    end: (end) => {
      if (!ended) {
        ended = true;
        listener.ended(end);
      }
    },
  };

  return socket;
};

/**
 * Ends the newest command started detached, as the real wrapper does: what it printed goes to its
 * log, then its exit code and the time to its exit record, then its process goes.
 */
export const endRun = (
  m: FakeMachine,
  code: number,
  printed = "",
  endedAt = "2026-12-02T10:20:00Z"
) => {
  const run = m.detached.at(-1);

  if (run?.exit === undefined) {
    throw new Error("fake host: no detached run records its exit");
  }

  appendFileSync(run.log, printed);
  writeFileSync(run.exit, `${JSON.stringify({ code, endedAt })}\n`);
  m.processes = m.processes.filter((p) => p.pid !== run.pid);
};

export const makeMachine = (overrides: Partial<FakeMachine> = {}) => {
  const base = realpathSync(
    mkdtempSync(path.join(tmpdir(), "devbox-machine-"))
  );

  const home = path.join(base, "home");
  const etc = path.join(base, "etc");
  mkdirSync(path.join(etc, "profile.d"), { recursive: true });
  mkdirSync(home, { recursive: true });

  const machine: Machine = {
    base,
    home,
    etc,
    sudo: false,
    systemd: false,
    userBus: false,
    env: { XDG_RUNTIME_DIR: "/run/user/1000" },
    runUserDir: true,
    linger: false,
    latest: "0.2.0",
    git: new Map(),
    self: SELF,
    head: "1a2b3c4",
    units: new Map(),
    cgroups: new Map(),
    processes: [],
    binaries: new Set(["npm"]),
    calls: [],
    probes: [],
    pages: new Map(),
    fetches: [],
    posts: [],
    webhookUp: true,
    answerPost: constUndefined,
    answer: constUndefined,
    answerMs: 0,
    requests: [],
    sockets: [],
    onDial: constUndefined,
    rexServers: new Map(),
    platform: "linux",
    arch: "x64",
    rex: {
      installed: null,
      server: null,
      enrolled: false,
      starts: 0,
    },
    vitals: {
      load: 0.25,
      cores: 4,
      cpu: 12.5,
      memory: { used: 2_000_000_000, total: 8_000_000_000 },
      disk: { used: 30_000_000_000, total: 100_000_000_000 },
      network: { received: 120_000, sent: 8000 },
      bootedAt: "2026-11-28T06:00:00.000Z",
    },
    disks: new Map(),
    hungDisks: new Set(),
    uid: 1000,
    owners: new Map(),
    vitalsAsked: [],
    runs: [],
    stdin: new Map(),
    brokenInstallers: new Set(),
    mise: new Set(),
    miseRegistry: JSON.stringify(MISE_REGISTRY),
    skills: new Set(),
    skillLock: new Map(),
    repos: new Map(
      OLD_SKILL_IDS.map(({ repo, skills }) => [repo.toLowerCase(), skills])
    ),
    orcaTampered: false,
    node: "v24.11.1",
    boardLatest: "0.57.0",
    boardStays: true,
    orcaStays: true,
    capyLatest: "0.11.0",
    boardPortHeld: false,
    respond: constUndefined,
    respondLater: constUndefined,
    pid: 3999,
    nextPid: 4000,
    detached: [],
    ...overrides,
  };

  const run: (
    argv: readonly string[],
    stdin?: string,
    env?: Readonly<Record<string, string>>,
    cwd?: string
  ) => Ran = (argv, stdin, own, cwd) => {
    const env = { ...machine.env, ...own };
    const custom = machine.respond(argv, env);

    if (custom) {
      return custom;
    }

    const [cmd, ...rest] = argv;
    const sudo = cmd === "sudo" && rest[0] === "-n";
    const bin = (sudo ? rest[1] : cmd)?.split("/").at(-1);
    const args = sudo ? rest.slice(2) : rest;

    if (sudo && !machine.sudo) {
      return fail(1, "sudo: a password is required");
    }

    if (bin === "setsid") {
      return run(args, stdin, env, cwd);
    }

    return (
      TOOLS.get(bin ?? "")?.(
        machine,
        args,
        stdin,
        env,
        (sudo ? rest[1] : cmd) ?? "",
        cwd
      ) ?? fail(127, `fake host: no ${argv.join(" ")}`)
    );
  };

  const host: Host["Service"] = {
    etc,
    rootDir: base,
    hostname: "box-1.example.internal",
    user: "agent",
    get uid() {
      return machine.uid;
    },
    pid: machine.pid,
    get path() {
      return machine.env.PATH ?? "/usr/bin:/bin";
    },
    get self() {
      return machine.self;
    },
    systemd: machine.systemd,
    runtimeDir: Effect.sync(() =>
      runtimeDirOf(
        machine.env.XDG_RUNTIME_DIR,
        1000,
        (dir) => machine.runUserDir && dir === "/run/user/1000"
      )
    ),
    platform: machine.platform,
    arch: machine.arch,
    run: (argv, options = {}) =>
      Effect.suspend(() => {
        machine.calls.push(argv);
        machine.runs.push({
          argv,
          env: options.env,
          timeoutMs: options.timeoutMs,
        });

        if (options.stdin !== undefined) {
          machine.stdin.set(argv.join(" "), options.stdin);
        }

        const later = machine.respondLater(argv, options.env);

        if (later !== undefined) {
          return later;
        }

        const ran = run(argv, options.stdin, options.env, options.cwd);

        return Effect.succeed(
          options.limitBytes === undefined
            ? ran
            : {
                code: ran.code,
                stdout: upTo(ran.stdout, options.limitBytes),
                stderr: upTo(ran.stderr, options.limitBytes),
              }
        );
      }),
    which: (name, options) =>
      Effect.sync(() =>
        host.path
          .split(":")
          .filter(
            (dir) =>
              dir !== "" &&
              (options?.outside === undefined ||
                !isWithin(options.outside, dir))
          )
          .some((dir) =>
            isWithin(machine.base, dir)
              ? existsSync(path.join(dir, name))
              : machine.binaries.has(name)
          )
      ),
    processes: Effect.sync(() => [...machine.processes]),
    spawnDetached: (argv, { env, log, exit, stdin }) =>
      Effect.sync(() => {
        machine.calls.push(["<detached>", ...argv]);
        machine.nextPid += 1;
        const pid = machine.nextPid;

        const input =
          stdin === undefined ? undefined : readFileSync(stdin, "utf-8");

        machine.detached.push({ pid, argv, env, log, exit, input });
        machine.processes.push({
          pid,
          argv: exit === undefined ? argv : recordingExit(argv, exit),
        });

        return pid;
      }),
    talkTo: (argv, options) =>
      Effect.suspend(() => {
        machine.calls.push(["<talk>", ...argv]);

        return talkTo(argv, options);
      }),
    stop: (pid) =>
      Effect.sync(() => {
        machine.calls.push(["<stop>", String(pid)]);
        machine.processes = machine.processes.filter((p) => p.pid !== pid);
      }),
    answers: (port, address) =>
      Effect.sync(() => {
        machine.probes.push({ address, port });

        if (port === BOARD_PORT) {
          return (
            machine.boardPortHeld ||
            ["user", "system"].some(
              (scope) =>
                machine.units.get(`${scope}:devbox-board.service`)?.active ===
                true
            )
          );
        }

        return (
          machine.processes.some((p) => p.argv.includes("serve")) ||
          [...machine.units.values()].some((u) => u.active)
        );
      }),
    vitals: (dir) =>
      Effect.sync(() => {
        machine.vitalsAsked.push(dir);

        return machine.vitals;
      }),
    diskOf: (mount) =>
      machine.hungDisks.has(mount)
        ? Effect.never
        : Effect.sync(() => Option.fromUndefinedOr(machine.disks.get(mount))),
    lchown: (file, uid, gid) =>
      Effect.sync(() => {
        machine.calls.push(["<lchown>", file, String(uid), String(gid)]);

        if (!existsSync(file)) {
          return false;
        }

        machine.owners.set(file, {
          uid,
          gid,
          mode: lstatSync(file).mode & 0o777,
        });

        return true;
      }),
    readLine: Effect.sync(() => {
      machine.calls.push(["<enter>"]);

      return "";
    }),
  };

  const http: Http["Service"] = {
    fetchText: (url) =>
      Effect.sync(() => {
        machine.fetches.push(url);

        return Option.map(
          Option.fromUndefinedOr(machine.pages.get(url)),
          (body) => ({ body, ms: 12 })
        );
      }),
    post: (url, message) =>
      Effect.sync(() => {
        const posted = { url, ...message };
        machine.posts.push(posted);
        const answered = machine.answerPost(posted) ?? machine.webhookUp;

        if (answered === false) {
          return Option.none();
        }

        if (answered === true) {
          return Option.some({ status: 200, body: "" });
        }

        return Option.some(
          Predicate.isString(answered)
            ? { status: 200, body: answered }
            : answered
        );
      }),
    request: (url, request, timeoutMs) =>
      Effect.gen(function* () {
        const { answerMs } = machine;
        machine.requests.push({ url, ...request });

        if (answerMs > 0) {
          yield* Effect.sleep(Math.min(answerMs, timeoutMs + 10));
        }

        return answerMs > timeoutMs
          ? Option.none()
          : Option.fromUndefinedOr(machine.answer(url, request));
      }),
    dial: (url, { headers = {}, protocol }, listener) =>
      Effect.sync(() => {
        const socket = fakeSocket(url, headers, listener);
        machine.sockets.push(socket);
        const server = machine.rexServers.get(url);

        if (server !== undefined) {
          playRex(server, socket, protocol);
        } else if (url.endsWith("/api/control")) {
          socket.end({ kind: "unreachable" });
        } else {
          machine.onDial(socket);
        }

        return {
          send: (text) => {
            socket.sent.push(text);
            socket.onSent(text);
          },
          ping: () => {
            if (!socket.silent) {
              socket.pong();
            }
          },
          close: () => {
            socket.closed = true;
          },
        };
      }),
  };

  const m: FakeMachine = Object.assign(machine, { host, http });

  return m;
};

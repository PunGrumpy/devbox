import { existsSync } from "node:fs";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { Daemon, WorkspaceStatus } from "@devbox/machine/vitals.ts";
import { Schema } from "effect";

import { readJson } from "./json.ts";
import { check, DEVBOXD, joinCode, postJson, ROOT } from "./local-worker.ts";
import { ran, stdoutOf, sudo, sudoSays } from "./root.ts";

interface Person {
  readonly user: string;
  readonly home: string;
  readonly name: string;
}

const personOf = (user: string, name: string) =>
  ({ user, name, home: `/home/${user}` }) satisfies Person;

const SMOKE_USER = "devbox-smoke-ws";
const NAME = "smoke-ws";
const WS = personOf(SMOKE_USER, NAME);
const HOME = WS.home;
const SYS = personOf("devbox-smoke-sys", "smoke-sys");
const SUDOERS = `/etc/sudoers.d/${SYS.user}`;
const AGENT_UNIT = "devbox-workspace.service";
const SPOKE_UNIT = "devbox-spoke.service";

const SYSTEM_UNITS = [AGENT_UNIT, SPOKE_UNIT].map(
  (unit) => `/etc/systemd/system/${unit}`
);

const RUNTIME = "/run/devboxd";
const SOCKET = `${RUNTIME}/workspace.sock`;
const WORKSPACE_FILE = "/etc/devbox/workspace";
const SETTINGS = "/etc/devbox/daemon.json";
const JOIN_FILE = "/var/lib/devbox/hub-join";
const ACTION_LOG = "/var/log/devbox/actions.log";
const UNIT = "devboxd.service";
const ONE_ENTRY_WITHIN_MS = 120_000;
const BACK_WITHIN_MS = 30_000;
const RUN_ENDS_WITHIN_MS = 300_000;
const MANAGER_WITHIN_MS = 30_000;

const UP_FLAGS = [
  "--apps",
  "none",
  "--agents",
  "none",
  "--tools",
  "none",
  "--skills",
  "none",
  "--no-setup",
] as const;

const linesOf = async (argv: readonly string[]) => {
  const said = await stdoutOf(argv);

  return said.split("\n").filter((line) => line !== "");
};

const until: <T>(
  look: () => Promise<T>,
  done: (value: T) => boolean,
  deadline: number,
  everyMs?: number
) => Promise<T> = async (look, done, deadline, everyMs = 1000) => {
  const value = await look();

  if (done(value) || performance.now() > deadline) {
    return value;
  }

  await Bun.sleep(everyMs);

  return await until(look, done, deadline, everyMs);
};

const within = (ms: number) => performance.now() + ms;

const unitAs = (uid: string, ...more: readonly string[]) => [
  "systemd-run",
  `--uid=${uid}`,
  "--wait",
  "--pipe",
  "--quiet",
  "--collect",
  `--setenv=XDG_RUNTIME_DIR=/run/user/${uid}`,
  ...more,
  "--",
];

const asUser = async (uid: string, argv: readonly string[]) =>
  await ran(["sudo", "-n", ...unitAs(uid), ...argv]);

const Machines = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
      state: Schema.String,
      daemon: Schema.optional(Daemon),
      host: Schema.optional(Schema.Struct({ root: Schema.Boolean })),
      workspace: Schema.optional(WorkspaceStatus),
      half: Schema.optional(
        Schema.Struct({ receivedAt: Schema.NullOr(Schema.String) })
      ),
      chosen: Schema.NullOr(Schema.Unknown),
    })
  ),
});

type Machine = (typeof Machines.Type)["machines"][number];

const entriesOf = async (base: string, cookie: string, name = NAME) => {
  const answered = await fetch(`${base}/api/machines`, { headers: { cookie } });

  return readJson(Machines, await answered.text()).machines.filter(
    (m) => m.name === name
  );
};

const isWhole = (entries: readonly Machine[], user = SMOKE_USER) => {
  const [m] = entries;

  if (entries.length !== 1 || m === undefined) {
    return false;
  }

  const workspace = m.workspace ?? { user: "", missing: "none" };

  return [
    m.host?.root === true,
    m.daemon !== undefined,
    workspace.user === user,
    workspace.missing === null,
    (m.half?.receivedAt ?? null) !== null,
    m.chosen !== null,
  ].every(Boolean);
};

interface Smoke {
  readonly base: string;
  readonly cookie: string;
  readonly uid: string;
}

const isSpokes = (entries: readonly Machine[]) => {
  const [m] = entries;

  return [
    entries.length === 1,
    m?.state === "online",
    m?.host === undefined,
    m?.daemon === undefined,
    m?.workspace === undefined,
  ].every(Boolean);
};

const enrollFlags = (
  base: string,
  key: string,
  ops: readonly string[] | null,
  user = SMOKE_USER
) => [
  "--hub",
  base,
  `--trust=${key}`,
  "--workspace",
  user,
  ...(ops === null ? [] : [`--ops=${ops.join(",")}`]),
];

const managerAnswers = async (uid: string) => {
  const { stdout } = await asUser(uid, [
    "systemctl",
    "--user",
    "is-active",
    "default.target",
  ]);

  return stdout.trim();
};

const addUser = async (scratch: string, { user }: Person) => {
  const emptySkel = path.join(scratch, `skel-${user}`);
  await mkdir(emptySkel);

  const made = await sudo(
    "useradd",
    "-m",
    "--skel",
    emptySkel,
    "-s",
    "/bin/sh",
    user
  );

  check(made.code === 0, `useradd -m makes ${user}`, made.stderr);

  return await stdoutOf(["id", "-u", user]);
};

const makeUser = async (scratch: string) => {
  const uid = await addUser(scratch, WS);
  const linger = await sudo("loginctl", "enable-linger", SMOKE_USER);

  const active = await until(
    async () => await managerAnswers(uid),
    (said) => said === "active",
    within(MANAGER_WITHIN_MS)
  );

  check(
    linger.code === 0 && active === "active",
    `6. with lingering on, systemd-run --uid=${uid} from a system unit reaches ${SMOKE_USER}'s manager: systemctl --user is-active default.target says active`,
    `${linger.stderr} ${active}`
  );

  return uid;
};

const userFile = async (user: string, from: string, to: string, mode: string) =>
  await sudo("install", "-m", mode, "-o", user, "-g", user, from, to);

const installForUser = async (scratch: string, { user, home }: Person) => {
  const dirs = await sudo(
    "-u",
    user,
    "mkdir",
    "-p",
    `${home}/.local/bin`,
    `${home}/.bun/bin`
  );

  const copied = await sudo("cp", "-a", ROOT, `${home}/.devbox`);

  const owned = await sudo("chown", "-R", `${user}:${user}`, `${home}/.devbox`);

  const bun = await userFile(
    user,
    process.execPath,
    `${home}/.bun/bin/bun`,
    "0755"
  );

  const wrapper = path.join(scratch, `devbox-${user}`);

  await writeFile(
    wrapper,
    `#!/bin/sh\nexec '${home}/.bun/bin/bun' '${home}/.devbox/packages/cli/src/cli.ts' "$@"\n`
  );

  const wrote = await userFile(
    user,
    wrapper,
    `${home}/.local/bin/devbox`,
    "0755"
  );

  const steps = [dirs, copied, owned, bun, wrote];

  check(
    steps.every(({ code }) => code === 0),
    `this checkout, bun and devbox's wrapper are in ${user}'s home, owned by that user`,
    steps.map(({ stderr }) => stderr).join(" ")
  );
};

const enroll = async (
  { base }: Smoke,
  key: string,
  code: string,
  ops: readonly string[],
  user = SMOKE_USER
) =>
  await ran(
    [
      "sudo",
      "-n",
      "--preserve-env=DEVBOX_JOIN",
      "sh",
      path.join(ROOT, "daemon.sh"),
      "--binary",
      DEVBOXD,
      ...enrollFlags(base, key, ops, user),
    ],
    { env: { ...process.env, DEVBOX_JOIN: code } }
  );

const theirDevbox = (...args: readonly string[]) => [
  "/bin/sh",
  "-c",
  'exec "$HOME/.local/bin/devbox" "$@"',
  "devbox",
  ...args,
];

const upAsUser = async (uid: string) =>
  await asUser(uid, theirDevbox("up", ...UP_FLAGS));

const checkFiles = async () => {
  const said = [
    await sudoSays("stat", "-c", "%U:%G %a", RUNTIME),
    await sudoSays("stat", "-c", "%U %a", SOCKET),
    await sudoSays("stat", "-c", "%U:%G %a", WORKSPACE_FILE),
    await sudoSays("cat", WORKSPACE_FILE),
    await sudoSays("stat", "-c", "%a", SETTINGS),
  ];

  const want = [
    "root:root 755",
    `${SMOKE_USER} 600`,
    "root:root 644",
    SMOKE_USER,
    "600",
  ];

  check(
    JSON.stringify(said) === JSON.stringify(want),
    `1. ${RUNTIME} is root:root 755, ${SOCKET} is ${SMOKE_USER}'s and 600, ${WORKSPACE_FILE} is root:root 644 and names ${SMOKE_USER}, and ${SETTINGS} is 600`,
    `expected ${JSON.stringify(want)}, got ${JSON.stringify(said)}`
  );
};

const CONNECT = `const s = await Bun.connect({ unix: ${JSON.stringify(SOCKET)}, socket: { data() {} } }); s.end();`;

const checkNoOneElse = async (scratch: string) => {
  const bun = path.join(scratch, "bun");
  await copyFile(process.execPath, bun);
  await chmod(bun, 0o755);
  await chmod(scratch, 0o755);

  const nobody = await sudo("-u", "nobody", bun, "-e", CONNECT);
  const runner = await ran([process.execPath, "-e", CONNECT]);

  for (const [who, tried] of [
    ["nobody", nobody],
    ["the runner's own user", runner],
  ] as const) {
    check(
      tried.code !== 0 && `${tried.stdout}${tried.stderr}`.includes("EACCES"),
      `2. ${who} cannot connect to ${SOCKET}: EACCES`,
      `expected a non-zero exit with EACCES, got ${tried.code} ${tried.stderr.slice(0, 300)}`
    );
  }
};

const pidsOf = async (uid: string, pattern: string) =>
  await linesOf(["pgrep", "-u", uid, "-f", pattern]);

const checkAgentIsUser = async (
  uid: string,
  user = SMOKE_USER,
  step = "3."
) => {
  const theirs = await pidsOf(uid, "cli.ts workspace");
  const roots = await pidsOf("0", "cli.ts workspace");

  check(
    theirs.length === 1 && roots.length === 0,
    `${step} one process runs cli.ts workspace as ${user}, and none as root`,
    `expected 1 and 0, got ${theirs.length} and ${roots.length}`
  );

  return theirs[0] ?? "";
};

const checkOneEntry = async ({ base, cookie }: Smoke, startedAt: number) => {
  const entries = await until(
    async () => await entriesOf(base, cookie),
    isWhole,
    startedAt + ONE_ENTRY_WITHIN_MS
  );

  check(
    isWhole(entries),
    `4. within ${ONE_ENTRY_WITHIN_MS / 1000} s, /api/machines has one ${NAME}, root's host, devboxd's version, ${SMOKE_USER}'s workspace with nothing missing, a half the hub received, and what the half chose`,
    JSON.stringify(entries).slice(0, 600)
  );
  console.log(
    `    ${NAME} showed whole ${((performance.now() - startedAt) / 1000).toFixed(1)} s after daemon.sh started`
  );
};

const Started = Schema.Struct({ run: Schema.String });

const Logged = Schema.Struct({
  status: Schema.String,
  endedAt: Schema.NullOr(Schema.String),
});

const logRead = async ({ base, cookie }: Smoke, run: string) =>
  await fetch(`${base}/api/machines/${NAME}/log?run=${run}&from=0`, {
    headers: { cookie },
  });

const apply = async ({ base, cookie }: Smoke) =>
  await postJson(
    base,
    `/api/machines/${NAME}/apply`,
    { agents: [], apps: [], tools: [] },
    cookie
  );

const runEnded = async (smoke: Smoke, run: string) =>
  await until(
    async () => {
      const read = await logRead(smoke, run);

      return read.status === 200 ? readJson(Logged, await read.text()) : null;
    },
    (log) => log !== null && log.endedAt !== null,
    within(RUN_ENDS_WITHIN_MS),
    2000
  );

const uidsRunning = async (pattern: string) => {
  const running = await linesOf(["ps", "-eo", "uid=,args="]);

  return running
    .filter((line) => line.includes(pattern))
    .map((line) => line.trim().split(/\s+/u)[0] ?? "");
};

const checkApply = async (smoke: Smoke, scratch: string) => {
  const stamp = path.join(scratch, "stamp");
  await writeFile(stamp, "");
  await Bun.sleep(1100);

  const watching = until(
    async () => await uidsRunning("cli.ts up"),
    (uids) => uids.length > 0,
    within(10_000),
    5
  );

  const applied = await apply(smoke);
  const said = await applied.text();

  check(
    applied.status === 202,
    `5. POST /api/machines/${NAME}/apply naming no agents, apps or tools answers 202 with a run`,
    `${applied.status} ${said}`
  );

  const { run } = readJson(Started, said);

  const uids = await watching;

  check(
    uids.length > 0 && uids.every((uid) => uid === smoke.uid),
    `5. while it runs, cli.ts up runs as ${SMOKE_USER}'s uid ${smoke.uid}`,
    `got ${JSON.stringify(uids)}`
  );

  const ended = await runEnded(smoke, run);

  const foreign = await sudoSays(
    "find",
    HOME,
    "-newer",
    stamp,
    "!",
    "-user",
    SMOKE_USER
  );

  check(
    ended?.endedAt !== null && ended !== null && foreign === "",
    `5. once its log says it ended, nothing in ${HOME} newer than the apply belongs to anyone but ${SMOKE_USER}`,
    `${JSON.stringify(ended)} ${foreign.slice(0, 600)}`
  );

  return run;
};

const ADOPT_LINE = "workspace adopt";

const checkNoSecrets = async (
  { uid }: Smoke,
  agentPid: string,
  secrets: readonly string[],
  since: number
) => {
  const environ = await sudoSays("cat", `/proc/${agentPid}/environ`);

  const printed = await ran(
    [
      "sudo",
      "-n",
      "--preserve-env=DEVBOX_JOIN",
      ...unitAs(uid),
      "/usr/bin/env",
    ],
    {
      env: { ...process.env, DEVBOX_JOIN: "made-up-code-the-smoke-sets" },
    }
  );

  check(
    printed.code === 0 &&
      printed.stdout.includes(`USER=${SMOKE_USER}`) &&
      !environ.includes("DEVBOX_JOIN") &&
      !printed.stdout.includes("DEVBOX_JOIN"),
    "7. neither the agent's environment nor that of a unit run as daemon.sh runs enroll, with DEVBOX_JOIN kept through sudo, holds DEVBOX_JOIN",
    `${printed.code} ${printed.stderr.slice(0, 300)}`
  );

  const log = await sudoSays("cat", ACTION_LOG);

  const applied = log
    .split("\n")
    .filter((line) => line.includes('"op":"apply"'));

  check(
    applied.length >= 2 &&
      applied.every((line) => line.includes(`"as":"${SMOKE_USER}"`)) &&
      secrets.every((secret) => !log.includes(secret)),
    `7. ${ACTION_LOG} holds the apply's lines as ${SMOKE_USER}, and neither the join code nor a token`,
    applied.join("\n")
  );

  const journal = await sudoSays(
    "journalctl",
    "--no-pager",
    "-o",
    "cat",
    "-u",
    "run-*",
    `--since=@${since}`
  );

  const adopts = journal
    .split("\n")
    .filter((line) => line.includes(ADOPT_LINE));

  check(
    adopts.length > 0 && secrets.every((secret) => !journal.includes(secret)),
    `7. the journal of the run-* units since enroll, ${adopts.length} of its lines naming the ${ADOPT_LINE} they ran, holds no secret`,
    `expected a line naming ${ADOPT_LINE}, got ${journal.split("\n").length} lines`
  );
};

const checkBackAfterRestart = async ({ base, cookie }: Smoke) => {
  const [before] = await entriesOf(base, cookie);
  const restarted = await sudo("systemctl", "restart", UNIT);
  const startedAt = performance.now();

  const after = await until(
    async () => await entriesOf(base, cookie),
    ([m]) =>
      m?.workspace?.missing === null &&
      m.workspace.heardAt !== before?.workspace?.heardAt,
    within(BACK_WITHIN_MS)
  );

  check(
    restarted.code === 0 &&
      after[0]?.workspace?.missing === null &&
      after[0].workspace.heardAt !== before?.workspace?.heardAt,
    `8. after systemctl restart ${UNIT}, /api/machines says nothing is missing again within ${BACK_WITHIN_MS / 1000} s`,
    `${((performance.now() - startedAt) / 1000).toFixed(1)} s ${JSON.stringify(after[0]?.workspace)}`
  );
};

const enrollAgain = async (
  { base }: Smoke,
  key: string,
  ops: readonly string[] | null
) =>
  await ran([
    "sudo",
    "-n",
    "devboxd",
    "enroll",
    ...enrollFlags(base, key, ops),
  ]);

const checkOpsKept = async (smoke: Smoke, key: string) => {
  const again = await enrollAgain(smoke, key, null);
  const applied = await apply(smoke);
  const said = await applied.text();

  check(
    again.code === 0 &&
      again.stderr.includes("--ops workspace") &&
      applied.status === 202,
    "8. enroll again without --ops says it keeps workspace, and an apply still answers 202",
    `${again.code} ${again.stderr} ${applied.status} ${said}`
  );

  const ended = await runEnded(smoke, readJson(Started, said).run);

  check(
    ended !== null && ended.endedAt !== null,
    "8. and the run it started ends",
    JSON.stringify(ended)
  );
};

const checkGateClosed = async (smoke: Smoke, key: string, run: string) => {
  const again = await enrollAgain(smoke, key, []);

  check(
    again.code === 0 &&
      again.stderr.includes("allowed workspace, and no longer does"),
    "8. enroll again with an empty --ops says workspace is no longer allowed",
    `${again.code} ${again.stderr}`
  );

  const refused = await until(
    async () => await apply(smoke),
    ({ status }) => status === 403 || status === 202,
    within(BACK_WITHIN_MS)
  );

  const read = await until(
    async () => await logRead(smoke, run),
    (answered) => answered.status === 200,
    within(BACK_WITHIN_MS)
  );

  const said = [await refused.text(), await read.text()];

  check(
    refused.status === 403 && read.status === 200,
    "8. then an apply answers 403, and a read of the earlier run's log still answers",
    `${refused.status} ${read.status} ${said.join(" ").slice(0, 600)}`
  );
};

const NO_MANAGER = "this user's systemd manager does not answer";

const checkManagerGone = async (smoke: Smoke, key: string) => {
  const code = await joinCode(smoke.base, smoke.cookie, NAME);
  await sudo("loginctl", "disable-linger", SMOKE_USER);
  await sudo("systemctl", "stop", `user@${smoke.uid}.service`);

  const refused = await enroll(smoke, key, code, ["workspace"]);
  const refusal = `${refused.stdout}${refused.stderr}`;

  check(
    refused.code !== 0 &&
      refusal.includes(NO_MANAGER) &&
      !refusal.includes(code),
    `6. with lingering off and ${SMOKE_USER}'s manager stopped, enroll --workspace refuses since ${NO_MANAGER}, never saying the code`,
    `${refused.code} ${refused.stderr.replaceAll(code, "<code>").slice(0, 600)}`
  );

  await sudo("loginctl", "enable-linger", SMOKE_USER);
  await until(
    async () => await managerAnswers(smoke.uid),
    (said) => said === "active",
    within(MANAGER_WITHIN_MS)
  );

  const traded = await enroll(smoke, key, code, ["workspace"]);

  check(
    traded.code === 0,
    "6. and once the manager runs again, the code it was given still trades",
    traded.stderr.replaceAll(code, "<code>").slice(0, 600)
  );
};

const hubsCommand = async (
  { base, uid }: Smoke,
  key: string,
  code: string,
  ...more: readonly string[]
) =>
  await ran(
    [
      "sudo",
      "-n",
      "--preserve-env=DEVBOX_JOIN",
      ...unitAs(uid, "--setenv=DEVBOX_JOIN"),
      ...theirDevbox(
        "up",
        ...UP_FLAGS,
        "--spoke",
        `--trust=${key}`,
        "--hub-url",
        base,
        ...more
      ),
    ],
    { env: { ...process.env, DEVBOX_JOIN: code } }
  );

const spokeUp = async (
  smoke: Smoke,
  key: string,
  code: string,
  step: string
) => {
  const up = await hubsCommand(smoke, key, code, "--no-root");

  check(
    up.code === 0,
    `${step} devbox up --spoke --hub-url --trust --no-root, with a code in DEVBOX_JOIN, starts a spoke`,
    `${up.stdout}${up.stderr}`.replaceAll(code, "<join code>").slice(-1200)
  );
};

const checkSpokeShows = async (
  { base, cookie }: Smoke,
  name: string,
  step: string
) => {
  const entries = await until(
    async () => await entriesOf(base, cookie, name),
    isSpokes,
    within(ONE_ENTRY_WITHIN_MS)
  );

  check(
    isSpokes(entries),
    `${step} /api/machines has one ${name}, online, from a spoke: no host, no devboxd and no workspace`,
    JSON.stringify(entries).slice(0, 600)
  );
};

const undo = async ({ uid }: Smoke, step: string, { user }: Person = WS) => {
  const uninstalled = await sudo("devboxd", "uninstall");
  const released = await asUser(uid, theirDevbox("workspace", "release"));

  check(
    uninstalled.code === 0 && released.code === 0,
    `${step} sudo devboxd uninstall, then devbox workspace release as ${user}`,
    `${uninstalled.stderr} ${released.stderr}`
  );
};

const thereOf = async (...files: readonly string[]) =>
  await linesOf(["sudo", "-n", "find", ...files, "-maxdepth", "0"]);

const USER_UNITS = `${HOME}/.config/systemd/user`;
const SESSION_UNIT = "smoke-session.service";

const startSession = async (scratch: string, uid: string) => {
  const unit = path.join(scratch, SESSION_UNIT);
  const sleep = Bun.which("sleep") ?? "/bin/sleep";

  await writeFile(
    unit,
    `[Unit]\nDescription=Stands in for T3 Code in the devbox smoke\n\n[Service]\nExecStart=${sleep} infinity\n`
  );

  const wrote = await userFile(
    SMOKE_USER,
    unit,
    `${USER_UNITS}/${SESSION_UNIT}`,
    "0644"
  );

  const loaded = await asUser(uid, ["systemctl", "--user", "daemon-reload"]);

  const started = await asUser(uid, [
    "systemctl",
    "--user",
    "start",
    SESSION_UNIT,
  ]);

  check(
    [wrote, loaded, started].every(({ code }) => code === 0),
    `9. ${SESSION_UNIT}, a user unit that stands in for T3 Code's, starts`,
    `${wrote.stderr} ${loaded.stderr} ${started.stderr}`
  );
};

const otherUnits = async (uid: string) => {
  const { stdout } = await asUser(uid, [
    "systemctl",
    "--user",
    "list-units",
    "--type=service,socket,target,timer",
    "--state=active",
    "--plain",
    "--no-legend",
    "--no-pager",
  ]);

  return stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/u)[0] ?? "")
    .filter(
      (unit) => unit !== "" && unit !== SPOKE_UNIT && unit !== AGENT_UNIT
    );
};

const enteredAt = async (uid: string, units: readonly string[]) => {
  const { stdout } = await asUser(uid, [
    "systemctl",
    "--user",
    "show",
    "--property=Id,ActiveEnterTimestampMonotonic",
    ...units,
  ]);

  return stdout.trim();
};

const Recorded = Schema.Struct({ up: Schema.Array(Schema.String) });

const SPOKE_FLAG = /^--(?:spoke|hub-url|trust)(?:=|$)/u;

const checkTakeover = async (smoke: Smoke, key: string, code: string) => {
  const { base, cookie, uid } = smoke;
  const others = await otherUnits(uid);
  const before = await enteredAt(uid, others);
  const startedAt = performance.now();
  const taken = await enroll(smoke, key, code, ["workspace"]);
  const said = `${taken.stdout}${taken.stderr}`;

  check(
    taken.code === 0 && !said.includes(code),
    `9. daemon.sh --workspace ${SMOKE_USER} --ops workspace, with a second code for ${NAME}, takes the machine over from its spoke, never saying the code`,
    said.replaceAll(code, "<join code>").slice(-1200)
  );

  const entries = await until(
    async () => await entriesOf(base, cookie),
    isWhole,
    startedAt + ONE_ENTRY_WITHIN_MS
  );

  const seconds = (performance.now() - startedAt) / 1000;

  check(
    isWhole(entries) && seconds * 1000 <= ONE_ENTRY_WITHIN_MS,
    `9. within ${ONE_ENTRY_WITHIN_MS / 1000} s of that command, /api/machines has one ${NAME}, with root's host and ${SMOKE_USER}'s workspace`,
    JSON.stringify(entries).slice(0, 600)
  );
  console.log(
    `    ${NAME} moved from its spoke to devboxd ${seconds.toFixed(1)} s after daemon.sh started`
  );

  const { stdout: active } = await asUser(uid, [
    "systemctl",
    "--user",
    "is-active",
    SPOKE_UNIT,
  ]);

  const left = await thereOf(
    `${USER_UNITS}/${SPOKE_UNIT}`,
    `${HOME}/.config/devbox/hub-join`
  );

  check(
    active.trim() === "inactive" && left.length === 0,
    `9. ${SPOKE_UNIT} is inactive, and its unit file and join token are gone`,
    `${active.trim()} ${left.join(" ")}`
  );

  const { up } = readJson(
    Recorded,
    await sudoSays("cat", `${HOME}/.config/devbox/machine.json`)
  );

  check(
    !up.some((flag) => SPOKE_FLAG.test(flag)),
    "9. machine.json records none of --spoke, --hub-url and --trust",
    JSON.stringify(up)
  );

  const after = await enteredAt(uid, others);

  check(
    others.includes(SESSION_UNIT) && before !== "" && after === before,
    `9. each of ${SMOKE_USER}'s ${others.length} other active user units, ${SESSION_UNIT} among them, keeps its ActiveEnterTimestampMonotonic`,
    `expected ${before}, got ${after}`
  );
};

const checkTwice = async (smoke: Smoke, key: string, code: string) => {
  const times = async () => [
    await stdoutOf([
      "systemctl",
      "show",
      "--property=ActiveEnterTimestampMonotonic",
      "--value",
      UNIT,
    ]),
    await enteredAt(smoke.uid, [AGENT_UNIT]),
  ];

  const before = await times();
  const again = await enroll(smoke, key, code, ["workspace"]);
  const after = await times();

  check(
    again.code === 0 &&
      before[0] !== "0" &&
      JSON.stringify(after) === JSON.stringify(before),
    `10. the same command, code and all, leaves the ActiveEnterTimestampMonotonic of ${UNIT} and of ${AGENT_UNIT} where they were`,
    `${again.code} ${JSON.stringify([before, after])} ${again.stderr.replaceAll(code, "<join code>").slice(-600)}`
  );
};

const checkMoves = async (smoke: Smoke, key: string, scratch: string) => {
  const { base, cookie, uid } = smoke;
  await undo(smoke, "9. to start from a spoke:");
  await startSession(scratch, uid);
  await spokeUp(smoke, key, await joinCode(base, cookie, NAME), "9.");
  await checkSpokeShows(smoke, NAME, "9. before:");

  const second = await joinCode(base, cookie, NAME);
  await checkTakeover(smoke, key, second);
  await checkTwice(smoke, key, second);

  await undo(smoke, "11.");
  await spokeUp(smoke, key, await joinCode(base, cookie, NAME), "11.");
  await checkSpokeShows(smoke, NAME, "11.");
  const left = await thereOf(`${USER_UNITS}/${AGENT_UNIT}`);

  check(left.length === 0, `11. and there is no ${AGENT_UNIT}`, left.join(" "));
};

const letSudo = async (scratch: string) => {
  const file = path.join(scratch, "sudoers");
  await writeFile(file, `${SYS.user} ALL=(ALL) NOPASSWD:ALL\n`);
  const valid = await sudo("visudo", "-cf", file);

  const wrote =
    valid.code === 0
      ? await sudo(
          "install",
          "-m",
          "0440",
          "-o",
          "root",
          "-g",
          "root",
          file,
          SUDOERS
        )
      : valid;

  check(
    wrote.code === 0,
    `12. ${SYS.user} has passwordless sudo`,
    `${wrote.stdout}${wrote.stderr}`
  );
};

const checkSystemWhole = async (
  { base, cookie }: Smoke,
  startedAt: number,
  step: string
) => {
  const whole = (entries: readonly Machine[]) => isWhole(entries, SYS.user);

  const entries = await until(
    async () => await entriesOf(base, cookie, SYS.name),
    whole,
    startedAt + ONE_ENTRY_WITHIN_MS
  );

  check(
    whole(entries),
    `${step} /api/machines has one ${SYS.name}, with root's host and ${SYS.user}'s workspace`,
    JSON.stringify(entries).slice(0, 600)
  );
};

const checkOneCommand = async (smoke: Smoke, key: string) => {
  await undo(smoke, "13.", SYS);
  const code = await joinCode(smoke.base, smoke.cookie, SYS.name);
  const startedAt = performance.now();
  const up = await hubsCommand(smoke, key, code);
  const said = `${up.stdout}${up.stderr}`;

  check(
    up.code === 0 && !said.includes(code),
    `13. the command the hub's page writes, as ${SYS.user} with passwordless sudo and no terminal, ends well and never says the code`,
    said.replaceAll(code, "<join code>").slice(-1200)
  );

  await checkAgentIsUser(smoke.uid, SYS.user, "13.");
  await checkSystemWhole(smoke, startedAt, "13.");

  const kept = await sudo(
    "grep",
    "-rlF",
    "--exclude-dir=node_modules",
    "-e",
    code,
    SYS.home,
    "/etc/devbox",
    "/var/lib/devbox",
    "/var/log/devbox"
  );

  check(
    kept.stdout.trim() === "",
    `13. no file of ${SYS.user}'s or of devboxd's holds the code`,
    kept.stdout.slice(0, 600)
  );
};

const checkSystemUnits = async (
  { base, cookie }: Pick<Smoke, "base" | "cookie">,
  key: string,
  scratch: string
) => {
  const uid = await addUser(scratch, SYS);
  const smoke = { base, cookie, uid } satisfies Smoke;
  await letSudo(scratch);
  await installForUser(scratch, SYS);
  await spokeUp(smoke, key, await joinCode(base, cookie, SYS.name), "12.");
  await checkSpokeShows(smoke, SYS.name, "12. before:");

  const code = await joinCode(base, cookie, SYS.name);
  const startedAt = performance.now();
  const taken = await enroll(smoke, key, code, ["workspace"], SYS.user);

  check(
    taken.code === 0,
    `12. daemon.sh --workspace ${SYS.user} takes a machine with system units over from its spoke`,
    `${taken.stdout}${taken.stderr}`
      .replaceAll(code, "<join code>")
      .slice(-1200)
  );

  const there = await thereOf(...SYSTEM_UNITS);
  const unit = await sudoSays("cat", `/etc/systemd/system/${AGENT_UNIT}`);

  check(
    there.join(" ") === `/etc/systemd/system/${AGENT_UNIT}` &&
      unit.split("\n").includes(`User=${SYS.user}`),
    `12. the agent is /etc/systemd/system/${AGENT_UNIT} with User=${SYS.user}, and ${SPOKE_UNIT} is gone`,
    `${there.join(" ")} ${unit}`
  );
  await checkAgentIsUser(uid, SYS.user, "12.");
  await checkSystemWhole(smoke, startedAt, "12.");
  await checkOneCommand(smoke, key);
};

const UP_WRITES_AS_ROOT = [
  "/etc/machine-info",
  "/etc/profile.d/devbox.sh",
] as const;

const keepingRootFiles = async (
  scratch: string,
  drive: () => Promise<void>
) => {
  const kept = UP_WRITES_AS_ROOT.map((file) => ({
    file,
    copy: existsSync(file) ? path.join(scratch, path.basename(file)) : null,
  }));

  await Promise.all(
    kept.map(async ({ file, copy }) => {
      if (copy !== null) {
        const saved = await sudo("cp", "-a", file, copy);
        check(saved.code === 0, `12. keeps a copy of ${file}`, saved.stderr);
      }
    })
  );

  try {
    await drive();
  } finally {
    await Promise.all(
      kept.map(
        async ({ file, copy }) =>
          await (copy === null
            ? sudo("rm", "-f", file)
            : sudo("cp", "-a", copy, file))
      )
    );
  }
};

/**
 * Checks 1 to 13 under "Proven only in CI". It makes a user, puts this checkout in its home, enrolls
 * devboxd with `--workspace` and `--ops workspace`, runs `devbox up` as that user so its agent
 * starts, and checks the socket, the files, who runs what, the entry the hub shows, an apply, the
 * secrets, and a restart. It then moves that user's machine from a spoke to devboxd, twice, and back,
 * and moves a second user's, whose devbox runs system units. That user's machine then starts over
 * with the one command the hub's page writes. It leaves devboxd enrolled, for that second user. `cleanUpWorkspace` removes both users, pass or fail.
 */
export const driveWorkspace = async (
  base: string,
  cookie: string,
  key: string
) => {
  const scratch = await mkdtemp(path.join(tmpdir(), "devbox-smoke-ws-"));

  try {
    const uid = await makeUser(scratch);
    const smoke = { base, cookie, uid } satisfies Smoke;
    await installForUser(scratch, WS);

    const code = await joinCode(base, cookie, NAME);
    const since = Math.floor(Date.now() / 1000);
    const startedAt = performance.now();
    const enrolled = await enroll(smoke, key, code, ["workspace"]);
    const said = `${enrolled.stdout}${enrolled.stderr}`;

    check(
      enrolled.code === 0 && !said.includes(code),
      `daemon.sh --workspace ${SMOKE_USER} --ops workspace enrolls devboxd, never saying the code`,
      said.replaceAll(code, "<join code>").slice(0, 1200)
    );

    const up = await upAsUser(uid);

    check(
      up.code === 0,
      `devbox up ${UP_FLAGS.join(" ")}, as ${SMOKE_USER}, starts the workspace agent`,
      `${up.stdout}${up.stderr}`.slice(-1200)
    );

    await checkFiles();
    await checkNoOneElse(scratch);
    await checkOneEntry(smoke, startedAt);
    const agentPid = await checkAgentIsUser(uid);
    const run = await checkApply(smoke, scratch);
    const token = await sudoSays("cat", JOIN_FILE);
    await checkNoSecrets(smoke, agentPid, [code, token], since);
    await checkBackAfterRestart(smoke);
    await checkOpsKept(smoke, key);
    await checkGateClosed(smoke, key, run);
    await checkManagerGone(smoke, key);
    await checkMoves(smoke, key, scratch);
    await removeUser(WS);
    await keepingRootFiles(scratch, async () => {
      await checkSystemUnits(smoke, key, scratch);
    });
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};

const isUser = async ({ user }: Person) => {
  const { code } = await ran(["id", "-u", user]);

  return code === 0;
};

/** What is here already that the smoke would remove: its users, or a system unit devbox owns. */
export const alreadyHere = async () => {
  const users = await Promise.all(
    [WS, SYS].map(async (person) =>
      (await isUser(person)) ? [person.user] : []
    )
  );

  return [
    ...users.flat(),
    ...[...SYSTEM_UNITS, SUDOERS].filter((f) => existsSync(f)),
  ];
};

const removeUser = async (person: Person) => {
  if (!(await isUser(person))) {
    return;
  }

  const { user } = person;
  const uid = await stdoutOf(["id", "-u", user]);
  await sudo("loginctl", "disable-linger", user);
  await sudo("systemctl", "stop", `user@${uid}.service`);
  await sudo("pkill", "-KILL", "-u", user);
  const removed = await sudo("userdel", "-r", user);
  const why = removed.code === 0 ? "" : `: ${removed.stderr.trim()}`;
  console.log(`    removed ${user}${why}`);
};

/** Removes both smoke users, the sudo one of them was given, and its system units. */
export const cleanUpWorkspace = async () => {
  const units = SYSTEM_UNITS.filter((file) => existsSync(file));

  await Promise.all(
    units.map(async (file) => {
      await sudo("systemctl", "disable", "--now", path.basename(file));
      await sudo("rm", "-f", file);
    })
  );

  if (units.length > 0) {
    await sudo("systemctl", "daemon-reload");
  }

  await sudo("rm", "-f", SUDOERS);
  await removeUser(WS);
  await removeUser(SYS);
};

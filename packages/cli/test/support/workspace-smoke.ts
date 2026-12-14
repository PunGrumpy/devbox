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

/** The made-up user the workspace smoke makes, and removes when it ends. */
export const SMOKE_USER = "devbox-smoke-ws";

const HOME = `/home/${SMOKE_USER}`;
const NAME = "smoke-ws";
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

const ran = async (
  argv: readonly string[],
  env: Readonly<Record<string, string | undefined>> = process.env
) => {
  const child = Bun.spawn([...argv], {
    env,
    cwd: "/",
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

  const [stdout, stderr, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);

  return { code, stdout, stderr };
};

const sudo = async (...args: readonly string[]) =>
  await ran(["sudo", "-n", ...args]);

const stdoutOf = async (argv: readonly string[]) => {
  const { stdout } = await ran(argv);

  return stdout.trim();
};

const linesOf = async (argv: readonly string[]) => {
  const said = await stdoutOf(argv);

  return said.split("\n").filter((line) => line !== "");
};

const sudoSays = async (...args: readonly string[]) =>
  await stdoutOf(["sudo", "-n", ...args]);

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

const unitAs = (uid: string) => [
  "systemd-run",
  `--uid=${uid}`,
  "--wait",
  "--pipe",
  "--quiet",
  "--collect",
  `--setenv=XDG_RUNTIME_DIR=/run/user/${uid}`,
  "--",
];

const asUser = async (uid: string, argv: readonly string[]) =>
  await ran(["sudo", "-n", ...unitAs(uid), ...argv]);

const Machines = Schema.Struct({
  machines: Schema.Array(
    Schema.Struct({
      name: Schema.String,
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

const entriesOf = async (base: string, cookie: string) => {
  const answered = await fetch(`${base}/api/machines`, { headers: { cookie } });

  return readJson(Machines, await answered.text()).machines.filter(
    (m) => m.name === NAME
  );
};

const isWhole = (entries: readonly Machine[]) => {
  const [m] = entries;

  if (entries.length !== 1 || m === undefined) {
    return false;
  }

  const workspace = m.workspace ?? { user: "", missing: "none" };

  return [
    m.host?.root === true,
    m.daemon !== undefined,
    workspace.user === SMOKE_USER,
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

const enrollFlags = (base: string, key: string, ops: readonly string[]) => [
  "--hub",
  base,
  `--trust=${key}`,
  "--workspace",
  SMOKE_USER,
  ...(ops.length === 0 ? [] : ["--ops", ops.join(",")]),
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

const makeUser = async (scratch: string) => {
  const emptySkel = path.join(scratch, "skel");
  await mkdir(emptySkel);

  const made = await sudo(
    "useradd",
    "-m",
    "--skel",
    emptySkel,
    "-s",
    "/bin/sh",
    SMOKE_USER
  );

  check(made.code === 0, `useradd -m makes ${SMOKE_USER}`, made.stderr);

  const uid = await stdoutOf(["id", "-u", SMOKE_USER]);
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

const userFile = async (from: string, to: string, mode: string) =>
  await sudo(
    "install",
    "-m",
    mode,
    "-o",
    SMOKE_USER,
    "-g",
    SMOKE_USER,
    from,
    to
  );

const installForUser = async (scratch: string) => {
  const dirs = await sudo(
    "-u",
    SMOKE_USER,
    "mkdir",
    "-p",
    `${HOME}/.local/bin`,
    `${HOME}/.bun/bin`
  );

  const copied = await sudo("cp", "-a", ROOT, `${HOME}/.devbox`);

  const owned = await sudo(
    "chown",
    "-R",
    `${SMOKE_USER}:${SMOKE_USER}`,
    `${HOME}/.devbox`
  );

  const bun = await userFile(process.execPath, `${HOME}/.bun/bin/bun`, "0755");
  const wrapper = path.join(scratch, "devbox");

  await writeFile(
    wrapper,
    `#!/bin/sh\nexec '${HOME}/.bun/bin/bun' '${HOME}/.devbox/packages/cli/src/cli.ts' "$@"\n`
  );

  const wrote = await userFile(wrapper, `${HOME}/.local/bin/devbox`, "0755");
  const steps = [dirs, copied, owned, bun, wrote];

  check(
    steps.every(({ code }) => code === 0),
    `this checkout, bun and devbox's wrapper are in ${SMOKE_USER}'s home, owned by that user`,
    steps.map(({ stderr }) => stderr).join(" ")
  );
};

const enroll = async (
  { base }: Smoke,
  key: string,
  code: string,
  ops: readonly string[]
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
      ...enrollFlags(base, key, ops),
    ],
    { ...process.env, DEVBOX_JOIN: code }
  );

const upAsUser = async (uid: string) =>
  await asUser(uid, [
    "/bin/sh",
    "-c",
    'exec "$HOME/.local/bin/devbox" up "$@"',
    "devbox",
    ...UP_FLAGS,
  ]);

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

const checkAgentIsUser = async (uid: string) => {
  const theirs = await pidsOf(uid, "cli.ts workspace");
  const roots = await pidsOf("0", "cli.ts workspace");

  check(
    theirs.length === 1 && roots.length === 0,
    `3. one process runs cli.ts workspace as ${SMOKE_USER}, and none as root`,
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

const checkApply = async (smoke: Smoke, scratch: string) => {
  const stamp = path.join(scratch, "stamp");
  await writeFile(stamp, "");
  await Bun.sleep(1100);

  const applied = await apply(smoke);
  const said = await applied.text();

  check(
    applied.status === 202,
    `5. POST /api/machines/${NAME}/apply naming no agents, apps or tools answers 202 with a run`,
    `${applied.status} ${said}`
  );

  const { run } = readJson(Started, said);

  const up = await until(
    async () => await pidsOf(smoke.uid, "cli.ts up"),
    (pids) => pids.length > 0,
    within(10_000),
    100
  );

  const uids = await Promise.all(
    up.map(async (pid) => await stdoutOf(["ps", "-o", "uid=", "-p", pid]))
  );

  check(
    uids.length > 0 && uids.every((uid) => uid === smoke.uid),
    `5. while it runs, cli.ts up runs as ${SMOKE_USER}'s uid ${smoke.uid}`,
    `got ${JSON.stringify(uids)}`
  );

  const ended = await until(
    async () => {
      const read = await logRead(smoke, run);

      return read.status === 200 ? readJson(Logged, await read.text()) : null;
    },
    (log) => log !== null && log.endedAt !== null,
    within(RUN_ENDS_WITHIN_MS),
    2000
  );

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
    { ...process.env, DEVBOX_JOIN: "made-up-code-the-smoke-sets" }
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

const checkGateClosed = async (smoke: Smoke, key: string, run: string) => {
  const again = await ran([
    "sudo",
    "-n",
    "devboxd",
    "enroll",
    ...enrollFlags(smoke.base, key, []),
  ]);

  check(
    again.code === 0,
    "8. enroll again without workspace in --ops",
    again.stderr
  );

  const refused = await until(
    async () => await apply(smoke),
    (answered) => answered.status === 403,
    within(BACK_WITHIN_MS)
  );

  const read = await until(
    async () => await logRead(smoke, run),
    (answered) => answered.status === 200,
    within(BACK_WITHIN_MS)
  );

  check(
    refused.status === 403 && read.status === 200,
    "8. then an apply answers 403, and a read of the earlier run's log still answers",
    `${refused.status} ${read.status}`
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

/**
 * Checks 1 to 8 of D4c under "Proven only in CI": makes `SMOKE_USER`, puts this checkout in its
 * home, enrolls devboxd with `--workspace` and `--ops workspace`, runs `devbox up` as that user so
 * its agent starts, and checks the socket, the files, who runs what, the entry the hub shows, an
 * apply, the secrets, and a restart. `cleanUpWorkspace` removes the user, pass or fail.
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
    await installForUser(scratch);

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
    await checkGateClosed(smoke, key, run);
    await checkManagerGone(smoke, key);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
};

/** Whether `SMOKE_USER` is a user here already, which the smoke would remove. */
export const smokeUserThere = async () => {
  const { code } = await ran(["id", "-u", SMOKE_USER]);

  return code === 0;
};

/** Removes `SMOKE_USER`, its manager and its home, if it is there. */
export const cleanUpWorkspace = async () => {
  if (!(await smokeUserThere())) {
    return;
  }

  const uid = await stdoutOf(["id", "-u", SMOKE_USER]);
  await sudo("loginctl", "disable-linger", SMOKE_USER);
  await sudo("systemctl", "stop", `user@${uid}.service`);
  await sudo("pkill", "-KILL", "-u", SMOKE_USER);
  const removed = await sudo("userdel", "-r", SMOKE_USER);
  const why = removed.code === 0 ? "" : `: ${removed.stderr.trim()}`;
  console.log(`    removed ${SMOKE_USER}${why}`);
};
